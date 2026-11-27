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

  // Lesezugriff, nie Bearbeiten; vorhandene Rechte anderer Konten bleiben, wie sie sind
  const grantRead = (me, playlistId, friendId) =>
    inTurn(playlistId, async () => {
      const { owner, list } = await inspect(me, playlistId);
      if (!owner || !list) return false;
      const others = list.filter((user) => norm(user.UserId) !== friendId);
      const res = await jf.user(me.token, `/Playlists/${playlistId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Users: [...others, { UserId: friendId, CanEdit: false }] }),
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

  async function view(share) {
    const all = await directory.all();
    return {
      id: share.id,
      playlistId: share.playlistId,
      name: share.name,
      ownerId: share.owner,
      ownerName: all.get(share.owner)?.name || 'Unbekannt',
      friendId: share.friend,
      friendName: all.get(share.friend)?.name || 'Unbekannt',
      at: share.at,
      canEdit: false,
      ...(share.revokePending ? { revokePending: true } : {}),
    };
  }

  async function create(me, body) {
    const { playlistId, friendId } = body;
    if (typeof playlistId !== 'string' || !ID.test(playlistId) || typeof friendId !== 'string' || !ID.test(friendId)) throw bad();
    await friends.requireFriend(me.id, friendId);
    let share = Object.values(data()).find((s) => s.owner === me.id && s.friend === friendId && s.playlistId === playlistId);
    if (share && !share.revokePending) return { share: await view(share), created: false };
    const { owner, users } = await inspect(me, playlistId);
    if (!owner) throw notFound();
    // Hat der Freund schon Rechte (von Hand in Jellyfin gesetzt), würde der Dienst sie herabstufen und beim Entzug entfernen
    if (users.includes(friendId) && !share?.revokePending) {
      throw fail(409, 'Dieses Konto hat auf die Playlist schon Zugriff, zum Beispiel direkt in Jellyfin eingerichtet. Entziehe ihn dort zuerst, wenn du sie über MX Audio teilen willst.');
    }
    enforce(me.id, LIMITS.shares);
    const name = await playlistName(me, playlistId);
    if (!(await grantRead(me, playlistId, friendId))) throw fail(502, 'Jellyfin hat die Freigabe abgelehnt.');
    share ||= { id: crypto.randomBytes(16).toString('hex'), playlistId, name, owner: me.id, friend: friendId, at: Date.now() };
    delete share.revokePending;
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
    return { share: await view(share), created: true };
  }

  async function list(me) {
    const out = { outgoing: [], incoming: [] };
    for (const share of Object.values(data())) {
      if (share.owner === me.id) out.outgoing.push(await view(share));
      else if (share.friend === me.id && !share.revokePending) out.incoming.push(await view(share));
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
    if (!pending.length || now - (swept.get(me.id) || 0) < sweepEvery) return Promise.resolve();
    swept.set(me.id, now);
    if (swept.size > 2000) swept.clear();
    return settle(pending, userSend(me)).catch(() => {});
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

  return { create, list, remove, revokeBetween, retryPending, sweepOwner };
}
