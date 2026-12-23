import crypto from 'node:crypto';
import { ID, fail, notFound, norm } from './store.js';
import { LIMITS } from './limits.js';

// Playlist-Freigaben, live über Jellyfin. Jellyfin-Endpunkte (aus dem OpenAPI-Dokument des Servers):
//   GET    /Playlists/{id}/Users            Nutzer einer Playlist (nur Eigentümer und Bearbeiter), Antwort: [{UserId, CanEdit}]
//   POST   /Playlists/{id}                  Rechte setzen, Body {"Users": [...]} (ersetzt die ganze Liste)
//          Nicht POST /Playlists/{id}/Users/{userId}: Jellyfin 12.4 stürzt dabei ab (NullReferenceException in
//          AddUserToShares), solange das Konto die private Playlist noch nicht sehen kann.
//   DELETE /Playlists/{id}/Users/{userId}   Zugriff entziehen
// Der Eigentümer taucht in dieser Liste nicht auf, ein Bearbeiter schon: So erkennt der Dienst den Eigentümer.
//
// Zwei Wege setzen Lesezugriff auf dieselbe Rechteliste: die ausdrückliche Freigabe (shares.json: shares) und die
// angeheftete Playlist im Profil (shares.json: pins.granted, je Playlist die Freunde, denen der Dienst deshalb Zugriff
// gegeben hat). Beide gehen durch dieselbe Warteschlange je Playlist und schreiben immer die ganze Liste. Zugriff, der
// aus beiden Gründen besteht, bleibt, bis beide entfallen. Rechte, die jemand von Hand in Jellyfin gesetzt hat, fasst
// der Dienst nie an.

// Vermerke je Playlist (die ältesten fallen heraus) und Titel je Meldung (passt in MAX_BODY)
const MAX_ENTRIES = 10_000;
const MAX_REPORT = 200;

const bad = () => fail(400, 'Ungültige Anfrage.');

// jf.user(token, pfad, init) fragt mit dem Zugang des Kontos, jf.admin(pfad, init) mit dem API-Schlüssel des Dienstes
export function createShares({ store, jf, directory, friends, enforce, log = console, sweepEvery = 60_000 }) {
  const data = () => store.shares.shares;

  // Eigentümer? Liefert auch gleich die Nutzerliste der Playlist (kein zweiter Aufruf nötig)
  async function inspect(me, playlistId) {
    const res = await jf.user(me.token, `/Playlists/${playlistId}/Users`);
    if (res.status >= 500) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
    if (!res.ok) return { owner: false, users: [] };
    const list = await res.json();
    if (!Array.isArray(list)) return { owner: false, users: [] };
    return { owner: !list.some((user) => norm(user.UserId) === me.id), users: list.map((user) => norm(user.UserId)), list };
  }

  // Weil immer die ganze Liste geschrieben wird, kommt je Playlist nur eine Änderung nach der anderen dran, sonst
  // überschriebe die zweite Freigabe die erste. Gelesen wird deshalb erst, wenn man an der Reihe ist.
  const queues = new Map();
  function inTurn(key, task) {
    const run = (queues.get(key) || Promise.resolve()).then(task);
    const done = run.catch(() => {}).then(() => queues.get(key) === done && queues.delete(key));
    queues.set(key, done);
    return run;
  }

  // ── Angeheftete Playlists ──
  // pins.granted[playlistId] = { owner, friends: [Konto-Ids] }: Wem der Dienst wegen des Profils Lesezugriff gegeben hat.
  // pins.dirty: Konten, deren Rechte noch nachzuziehen sind (Zugang des Eigentümers fehlte oder Jellyfin hat abgelehnt).
  const pins = () => (store.shares.pins ||= { granted: {}, dirty: [] });
  const grantedTo = (playlistId, friendId) => Boolean(pins().granted[playlistId]?.friends.includes(friendId));
  function setDirty(ownerId, on) {
    const list = pins().dirty;
    if (on === list.includes(ownerId)) return;
    pins().dirty = on ? [...list, ownerId] : list.filter((id) => id !== ownerId);
    store.saveShares();
  }
  // Steht die Playlist gerade im Profil des Eigentümers und ist der Freund noch sein Freund, deckt das den Zugriff
  const pinCovers = (share) =>
    friends.profileOf(share.owner).pinnedPlaylistIds.includes(share.playlistId) && friends.isFriends(share.owner, share.friend) && grantedTo(share.playlistId, share.friend);

  // Gleicht die Rechte einer Playlist mit dem Profil ab (in der Reihe der Playlist, der Eigentümer ist me).
  // Wirft bei Fehlern von Jellyfin; der Stand in pins.granted ändert sich dann nicht.
  async function reconcile(me, playlistId) {
    const pinned = friends.profileOf(me.id).pinnedPlaylistIds.includes(playlistId);
    const wanted = pinned ? friends.friendIds(me.id) : [];
    const record = pins().granted[playlistId];
    const mine = new Set(record?.owner === me.id ? record.friends : []);
    if (!wanted.length && !mine.size) return;
    const { owner, list } = await inspect(me, playlistId);
    const write = (friendIds) => {
      const before = JSON.stringify(record || null);
      if (friendIds.length) pins().granted[playlistId] = { owner: me.id, friends: friendIds };
      else delete pins().granted[playlistId];
      if (JSON.stringify(pins().granted[playlistId] || null) !== before) store.saveShares();
    };
    // Nicht seine Playlist (oder gelöscht): nichts zu setzen, und was wir vermerkt hatten, gibt es nicht mehr
    if (!owner || !list) return write([]);
    const present = new Set(list.map((user) => norm(user.UserId)));
    const explicit = new Set(
      Object.values(data())
        .filter((share) => share.owner === me.id && share.playlistId === playlistId && !share.revokePending)
        .map((share) => share.friend)
    );
    const keep = [];
    const add = [];
    for (const id of wanted) {
      if (!present.has(id)) add.push(id);
      // Schon da: vom Dienst gesetzt oder ausdrücklich geteilt, dann gehört der Zugriff auch dem Profil. Von Hand
      // in Jellyfin gesetzte Rechte bleiben unberührt und unvermerkt.
      else if (mine.has(id) || explicit.has(id)) keep.push(id);
    }
    // Nicht mehr gewollt: weg, außer die Playlist ist ihnen ausdrücklich geteilt
    const drop = [...mine].filter((id) => !wanted.includes(id) && !explicit.has(id) && present.has(id));
    if (add.length || drop.length) {
      const res = await jf.user(me.token, `/Playlists/${playlistId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Users: [...list.filter((user) => !drop.includes(norm(user.UserId))), ...add.map((UserId) => ({ UserId, CanEdit: false }))] }),
      });
      // Jellyfin lässt nur den Eigentümer ändern: ein Admin, der die Playlist nur sehen kann, ist hier nicht gemeint
      if (res.status === 403 || res.status === 404) return write([]);
      if (!res.ok) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
    }
    write([...keep, ...add]);
  }

  // Alle angehefteten Playlists des Kontos (me braucht den Zugang) und alles, was der Dienst für es vermerkt hat.
  // Ein Fehler bei einer Playlist hält die anderen nicht auf; das Konto bleibt vorgemerkt und wird beim nächsten
  // Speichern des Profils oder bei seiner nächsten Anfrage erneut versucht.
  async function syncPins(me) {
    const noted = Object.entries(pins().granted).filter(([, entry]) => entry.owner === me.id).map(([id]) => id);
    let failed = false;
    for (const playlistId of new Set([...friends.profileOf(me.id).pinnedPlaylistIds, ...noted])) {
      try {
        await inTurn(playlistId, () => reconcile(me, playlistId));
      } catch (err) {
        failed = true;
        log.error(`Angeheftete Playlist ${playlistId} konnte in Jellyfin nicht abgeglichen werden: ${err.cause?.code || err.message}`);
      }
    }
    setDirty(me.id, failed);
  }

  // Neue Freundschaft: me öffnet seine Playlists sofort; die des anderen folgen, sobald dieser sich meldet
  async function pinsBefriended(me, other) {
    if (friends.profileOf(other).pinnedPlaylistIds.length) setDirty(other, true);
    await syncPins(me);
  }

  // Freundschaft beendet oder Block: me schließt seine Playlists sofort. Die des anderen für me schließt der Dienst
  // mit dem API-Schlüssel (kann Jellyfin ablehnen), sonst folgt es, sobald der andere sich meldet.
  async function pinsEnded(me, other) {
    for (const [playlistId, entry] of Object.entries(pins().granted)) {
      if (entry.owner !== other || !entry.friends.includes(me.id)) continue;
      await inTurn(playlistId, async () => {
        const current = pins().granted[playlistId];
        if (!current?.friends.includes(me.id)) return;
        if (!(await revoke({ playlistId, friend: me.id, owner: other }))) setDirty(other, true);
        else {
          current.friends = current.friends.filter((id) => id !== me.id);
          if (!current.friends.length) delete pins().granted[playlistId];
          store.saveShares();
        }
      }).catch(() => setDirty(other, true));
    }
    await syncPins(me);
  }

  // Zugriff für einen Freund setzen: Lesen, mit canEdit auch Mitbearbeiten (gemeinsame Playlist wie bei Spotify).
  // Vorhandene Rechte anderer Konten bleiben, wie sie sind.
  const grant = (me, playlistId, friendId, canEdit = false) =>
    inTurn(playlistId, async () => {
      const { owner, list } = await inspect(me, playlistId);
      if (!owner || !list) return false;
      const others = list.filter((user) => norm(user.UserId) !== friendId);
      const res = await jf.user(me.token, `/Playlists/${playlistId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Users: [...others, { UserId: friendId, CanEdit: Boolean(canEdit) }] }),
      });
      return res.ok;
    });

  async function playlistName(me, playlistId) {
    try {
      const res = await jf.user(me.token, `/Items?${new URLSearchParams({ ids: playlistId, userId: me.id })}`);
      if (res.ok) return String((await res.json()).Items?.[0]?.Name || '').slice(0, 150) || 'Playlist';
    } catch {
      // der Name ist nur Beiwerk
    }
    return 'Playlist';
  }

  // true, wenn der Zugriff danach weg ist (auch wenn es ihn schon nicht mehr gab)
  async function revoke(share, send = jf.admin) {
    // Steht die Playlist im Profil und ist der Freund noch Freund, bleibt der Zugriff; nur die Freigabe endet. Durfte er
    // mitbearbeiten, fällt er auf Lesen zurück (das Profil gibt nur Lesezugriff).
    if (share.owner && pinCovers(share)) return !share.canEdit || (await readOnly(share, send));
    // Das DELETE ist wiederholbar: Bei einem Netzwerkfehler (etwa eine abgelaufene Verbindung) einmal neu versuchen
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await send(`/Playlists/${share.playlistId}/Users/${share.friend}`, { method: 'DELETE' });
        return [200, 204, 404].includes(res.status);
      } catch (err) {
        if (attempt) log.error(`Entzug einer Freigabe fehlgeschlagen: ${err.cause?.code || err.message}`);
      }
    }
    return false;
  }

  // Bearbeitungsrecht eines Freundes zurücknehmen, Lesezugriff bleibt. true, wenn es danach weg ist.
  async function readOnly(share, send) {
    try {
      const res = await send(`/Playlists/${share.playlistId}/Users`);
      if (res.status === 404) return true;
      if (!res.ok) return false;
      const list = await res.json();
      if (!Array.isArray(list)) return false;
      const users = list.map((user) => (norm(user.UserId) === share.friend ? { UserId: user.UserId, CanEdit: false } : user));
      const put = await send(`/Playlists/${share.playlistId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Users: users }) });
      return put.ok;
    } catch (err) {
      log.error(`Bearbeitungsrecht konnte nicht zurückgenommen werden: ${err.cause?.code || err.message}`);
      return false;
    }
  }

  const userSend = (me) => (path, init) => jf.user(me.token, path, init);

  async function settle(list, send) {
    const done = await Promise.all(list.map((share) => revoke(share, send)));
    let changed = false;
    list.forEach((share, i) => {
      if (done[i] && data()[share.id] === share) {
        delete data()[share.id];
        changed = true;
      }
    });
    if (changed) store.saveShares();
  }

  // viewer: Freunde stehen mit ihrem Anzeigenamen da
  async function view(share, viewer) {
    const nameOf = await friends.namesFor(viewer.id);
    return {
      id: share.id,
      playlistId: share.playlistId,
      name: share.name,
      ownerId: share.owner,
      ownerName: nameOf(share.owner) || 'Unbekannt',
      friendId: share.friend,
      friendName: nameOf(share.friend) || 'Unbekannt',
      at: share.at,
      canEdit: Boolean(share.canEdit),
      ...(share.revokePending ? { revokePending: true } : {}),
    };
  }

  async function create(me, body) {
    const { playlistId, friendId } = body;
    if (typeof playlistId !== 'string' || !ID.test(playlistId) || typeof friendId !== 'string' || !ID.test(friendId)) throw bad();
    if (body.canEdit !== undefined && typeof body.canEdit !== 'boolean') throw bad();
    const canEdit = body.canEdit === true;
    await friends.requireFriend(me.id, friendId);
    let share = Object.values(data()).find((s) => s.owner === me.id && s.friend === friendId && s.playlistId === playlistId);
    // Schon geteilt: nur die Rolle anpassen, wenn sie ausdrücklich anders gewünscht ist
    if (share && !share.revokePending) {
      if (body.canEdit !== undefined && Boolean(share.canEdit) !== canEdit) return { share: (await role(me, share.id, { canEdit })).share, created: false };
      return { share: await view(share, me), created: false };
    }
    const { owner, users } = await inspect(me, playlistId);
    if (!owner) throw notFound();
    // Hat der Freund schon Rechte (von Hand in Jellyfin gesetzt), würde der Dienst sie herabstufen und beim Entzug entfernen
    // Hat der Dienst ihn wegen des angehefteten Profils gesetzt, ist er schon Lesezugriff und gehört ab jetzt auch der Freigabe
    const viaPin = users.includes(friendId) && grantedTo(playlistId, friendId);
    if (users.includes(friendId) && !share?.revokePending && !viaPin) {
      throw fail(409, 'Dieses Konto hat auf die Playlist schon Zugriff, zum Beispiel direkt in Jellyfin eingerichtet. Entziehe ihn dort zuerst, wenn du sie über MX Audio teilen willst.');
    }
    enforce(me.id, LIMITS.shares);
    const name = await playlistName(me, playlistId);
    if ((!viaPin || canEdit) && !(await grant(me, playlistId, friendId, canEdit))) throw fail(502, 'Jellyfin hat die Freigabe abgelehnt.');
    // Zweimal kurz hintereinander getippt: Die erste Anfrage kann die Freigabe inzwischen angelegt haben
    share ||= Object.values(data()).find((s) => s.owner === me.id && s.friend === friendId && s.playlistId === playlistId);
    share ||= { id: crypto.randomBytes(16).toString('hex'), playlistId, name, owner: me.id, friend: friendId, at: Date.now() };
    delete share.revokePending;
    share.canEdit = canEdit;
    // Endete die Freundschaft währenddessen, wird die Freigabe sofort wieder zurückgenommen
    if (!friends.isFriends(me.id, friendId)) {
      // Erst vermerken, dann entziehen: Scheitert der Entzug, wird er später wiederholt
      share.revokePending = true;
      data()[share.id] = share;
      store.saveShares();
      await settle([share], userSend(me));
      throw notFound();
    }
    data()[share.id] = share;
    store.saveShares();
    // Wurde die Playlist währenddessen abgeheftet, ist der Zugriff mit weg: dann trägt ihn jetzt die Freigabe
    if (viaPin && !grantedTo(playlistId, friendId)) await grant(me, playlistId, friendId, canEdit);
    return { share: await view(share, me), created: true };
  }

  // Rolle einer Freigabe ändern (nur der Eigentümer): canEdit true = mitwirkend, false = hört nur mit
  async function role(me, id, body) {
    const share = typeof id === 'string' && ID.test(id) ? data()[id] : null;
    if (!share || share.owner !== me.id || share.revokePending) throw notFound();
    if (typeof body?.canEdit !== 'boolean') throw bad();
    if (Boolean(share.canEdit) === body.canEdit) return { share: await view(share, me) };
    if (!(await grant(me, share.playlistId, share.friend, body.canEdit))) throw fail(502, 'Jellyfin hat die Änderung abgelehnt.');
    share.canEdit = body.canEdit;
    store.saveShares();
    return { share: await view(share, me) };
  }

  // ── Gemeinsame Playlists ──
  // Wer an einer Playlist beteiligt ist, wie bei Spotify „Geteilt mit“: Ersteller, Mitwirkende, Mithörende. Sehen darf
  // das der Eigentümer und jeder, dem sie über MX Audio geteilt ist. added: wie viele Titel jedes Konto über MX Audio
  // hinzugefügt hat (gemeldet von der App, siehe added()); was der Ersteller selbst hinzugefügt hat, rechnet die App
  // aus der Gesamtzahl.
  const addedOf = (playlistId) => (store.shares.added ||= {})[playlistId] || {};
  const sharesOf = (playlistId) => Object.values(data()).filter((share) => share.playlistId === playlistId && !share.revokePending);
  // Eigentümer und Freigaben einer Playlist, die das Konto sehen darf; sonst „Nicht gefunden“
  async function visible(me, playlistId) {
    if (typeof playlistId !== 'string' || !ID.test(playlistId)) throw notFound();
    const list = sharesOf(playlistId);
    let ownerId = list[0]?.owner || null;
    if (!list.length) {
      // Noch nie geteilt: Nur der Eigentümer bekommt eine (leere) Liste
      const { owner } = await inspect(me, playlistId).catch(() => ({ owner: false }));
      if (!owner) throw notFound();
      ownerId = me.id;
    }
    if (ownerId !== me.id && !list.some((share) => share.friend === me.id)) throw notFound();
    return { ownerId, list };
  }
  async function members(me, playlistId) {
    const { ownerId, list } = await visible(me, playlistId);
    const mine = ownerId === me.id;
    const all = await directory.all();
    const nameOf = await friends.namesFor(me.id, all);
    const added = addedOf(playlistId);
    return {
      playlistId,
      owner: { id: ownerId, name: nameOf(ownerId) || 'Unbekannt', me: mine },
      members: list
        .filter((share) => all.has(share.friend))
        .sort((a, b) => Number(Boolean(b.canEdit)) - Number(Boolean(a.canEdit)) || a.at - b.at)
        .map((share) => ({
          id: share.friend,
          name: nameOf(share.friend),
          canEdit: Boolean(share.canEdit),
          added: Number(added[share.friend]) || 0,
          me: share.friend === me.id,
          ...(mine ? { shareId: share.id } : {}),
        })),
    };
  }

  // Die App meldet, dass das Konto Titel zu einer geteilten Playlist hinzugefügt hat (nur Mitwirkende zählen; der
  // Ersteller ergibt sich aus dem Rest). count: 1 bis 500 je Meldung.
  function added(me, playlistId, body) {
    if (typeof playlistId !== 'string' || !ID.test(playlistId)) throw notFound();
    const count = body?.count;
    if (!Number.isInteger(count) || count < 1 || count > 500) throw bad();
    const share = sharesOf(playlistId).find((s) => s.friend === me.id && s.canEdit);
    if (!share) return { ok: true, counted: false };
    const map = ((store.shares.added ||= {})[playlistId] ||= {});
    map[me.id] = Math.min(100_000, (Number(map[me.id]) || 0) + count);
    store.saveShares();
    return { ok: true, counted: true };
  }

  // ── Wer hat was wann hinzugefügt ──
  // Der Server-Teil der App meldet jeden Titel, den er in eine Playlist legt (server/music.js). Nur Eigentümer und
  // Mitwirkende dürfen melden, lesen darf jeder, der die Playlist über MX Audio sieht.
  async function noteEntries(me, playlistId, body) {
    const ids = body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_REPORT || !ids.every((id) => typeof id === 'string' && ID.test(id))) throw bad();
    const { ownerId, list } = await visible(me, playlistId);
    if (ownerId !== me.id && !list.some((share) => share.friend === me.id && share.canEdit)) return { ok: true, counted: false };
    const map = (store.entries.lists[playlistId] ||= {});
    const at = Date.now();
    for (const id of ids) map[id] = [at, me.id];
    const all = Object.entries(map);
    if (all.length > MAX_ENTRIES) store.entries.lists[playlistId] = Object.fromEntries(all.sort((a, b) => b[1][0] - a[1][0]).slice(0, MAX_ENTRIES));
    store.saveEntries();
    return { ok: true, counted: true };
  }

  // solo: Außer dem Eigentümer hat niemand etwas beigetragen und darf es auch nicht. Nur dann gehören ihm auch die
  // Titel ohne Vermerk.
  async function entries(me, playlistId) {
    const { ownerId, list } = await visible(me, playlistId);
    const all = await directory.all();
    const nameOf = await friends.namesFor(me.id, all);
    const noted = store.entries.lists[playlistId] || {};
    const by = new Set([ownerId, ...Object.values(noted).map(([, id]) => id)]);
    return {
      owner: { id: ownerId, name: nameOf(ownerId) || 'Unbekannt' },
      solo: by.size === 1 && !list.some((share) => share.canEdit) && !Object.keys(addedOf(playlistId)).length,
      people: Object.fromEntries([...by].filter((id) => all.has(id)).map((id) => [id, nameOf(id)])),
      entries: noted,
    };
  }

  async function list(me) {
    const out = { outgoing: [], incoming: [] };
    for (const share of Object.values(data())) {
      if (share.owner === me.id) out.outgoing.push(await view(share, me));
      else if (share.friend === me.id && !share.revokePending) out.incoming.push(await view(share, me));
    }
    for (const group of Object.values(out)) group.sort((a, b) => b.at - a.at);
    return out;
  }

  // Nur der Eigentümer; zuerst mit seinem Zugang, schlägt das fehl, bleibt es als revokePending und wird wiederholt
  async function remove(me, id) {
    const share = ID.test(id) ? data()[id] : null;
    if (!share || share.owner !== me.id) throw notFound();
    if (await revoke(share, userSend(me))) {
      delete data()[id];
      store.saveShares();
      return { ok: true };
    }
    share.revokePending = true;
    store.saveShares();
    return { ok: true, revokePending: true };
  }

  // Freundschaft beendet oder Block: alle Freigaben zwischen den beiden zurück. Erst als ausstehend vermerken
  // (für den Freund sofort unsichtbar), dann entziehen. Jellyfin prüft die aufrufende Nutzer-Id: Eigene Playlists des
  // Aufrufers gehen sofort mit seinem Zugang, fremde mit dem API-Schlüssel (kann ablehnen) und sonst, sobald der
  // Eigentümer sich das nächste Mal meldet (sweepOwner).
  async function revokeBetween(a, b, caller) {
    const hit = Object.values(data()).filter((s) => (s.owner === a && s.friend === b) || (s.owner === b && s.friend === a));
    if (!hit.length) return;
    for (const share of hit) share.revokePending = true;
    store.saveShares();
    const own = hit.filter((s) => s.owner === caller.id);
    await Promise.all([settle(own, userSend(caller)), settle(hit.filter((s) => s.owner !== caller.id))]);
  }

  // Der Eigentümer meldet sich: seine ausstehenden Entzüge mit seinem Zugang nachholen. Höchstens einmal je Minute und
  // Konto; der Zugang wird nicht gespeichert und wartet niemand ab.
  const swept = new Map();
  function sweepOwner(me, now = Date.now()) {
    const pending = Object.values(data()).filter((s) => s.owner === me.id && s.revokePending);
    const dirty = pins().dirty.includes(me.id);
    if ((!pending.length && !dirty) || now - (swept.get(me.id) || 0) < sweepEvery) return Promise.resolve();
    swept.set(me.id, now);
    if (swept.size > 2000) swept.clear();
    return (async () => {
      // Erst die Entzüge, dann die angehefteten Playlists (die Entzüge berücksichtigen sie schon)
      if (pending.length) await settle(pending, userSend(me));
      if (dirty) await syncPins(me);
    })().catch(() => {});
  }

  let retrying = false;
  async function retryPending() {
    if (retrying) return;
    retrying = true;
    try {
      const pending = Object.values(data()).filter((s) => s.revokePending);
      if (pending.length) {
        await settle(pending);
        const left = Object.values(data()).filter((s) => s.revokePending).length;
        if (left) log.error(`${left} Freigabe(n) konnten in Jellyfin noch nicht entzogen werden, neuer Versuch folgt.`);
      }
    } finally {
      retrying = false;
    }
  }

  return { create, role, members, added, noteEntries, entries, list, remove, revokeBetween, retryPending, sweepOwner, syncPins, pinsBefriended, pinsEnded };
}
