import { ID, fail, notFound, pairKey, otherOf, norm } from './store.js';
import { LIMITS, MAX_FRIENDS, MAX_OPEN_REQUESTS, cleanText } from './limits.js';
import { commonListening } from './gemeinsam.js';
import { createNames } from './names.js';

// Konten, Profile und Beziehungen. Wer fragt, kommt immer aus whoIs() des Dienstes (me); Felder im Body
// zählen nie als Identität. Nicht erlaubter Zugriff ist immer ein einheitliches 404.

const BIO_MAX = 160;
const PINNED_MAX = 12;
const TOP_DAYS = 30;
const TOP_MAX = 10;
const SEARCH_MIN = 2;
const SEARCH_MAX = 8;
const DEFAULTS = Object.freeze({ displayName: '', bio: '', favoriteTrackId: null, showNow: true, showRecent: false, showTop: true, pinnedPlaylistIds: [] });
const bad = () => fail(400, 'Ungültige Anfrage.');

// Alle Jellyfin-Konten mit aktiv/deaktiviert, über den API-Schlüssel des Dienstes und kurz gemerkt
export function createDirectory(fetchAdmin, ttl = 30_000) {
  let cache = null;
  let loading = null;
  async function fetchAll() {
    const res = await fetchAdmin('/Users');
    if (!res.ok) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
    const map = new Map();
    for (const user of await res.json()) map.set(norm(user.Id), { id: norm(user.Id), name: String(user.Name || ''), active: !user.Policy?.IsDisabled });
    cache = { at: Date.now(), map };
    return map;
  }
  async function all() {
    if (cache && Date.now() - cache.at < ttl) return cache.map;
    loading ||= fetchAll().finally(() => (loading = null));
    try {
      return await loading;
    } catch (err) {
      if (cache) return cache.map; // lieber eine ältere Liste als ein Fehler
      throw err;
    }
  }
  // Die zuletzt geladene Liste, ohne zu warten (null vor dem ersten Laden); eine alte wird nebenbei erneuert
  function peek() {
    if (!cache || Date.now() - cache.at >= ttl) all().catch(() => {});
    return cache?.map || null;
  }
  return { all, peek, get: async (id) => (await all()).get(id) || null, invalidate: () => (cache = null) };
}

// hooks.onEnd(me, anderes Konto): läuft, wenn eine Beziehung endet (Thread löschen, Freigaben entziehen)
// hooks.onFriend(me, anderes Konto): läuft, wenn eine Freundschaft entsteht (angeheftete Playlists öffnen)
// hooks.onPins(me): läuft nach dem Speichern des Profils (angeheftete Playlists für Freunde öffnen oder schließen)
// Alle drei sind freiwillig und dürfen nie werfen. isHidden(id): das Konto teilt seine Hördaten nicht (Vergleich).
export function createFriends({ store, directory, hooks, enforce, lookupTrack, stats, isHidden = () => false }) {
  const { social } = store;
  const rel = (a, b) => social.relations[pairKey(a, b)] || null;
  const isFriends = (a, b) => rel(a, b)?.state === 'friends';
  const entries = (id) => Object.entries(social.relations).filter(([key]) => key.includes(id)).map(([key, r]) => [otherOf(key, id), r]);
  const friendIds = (id) => entries(id).filter(([, r]) => r.state === 'friends').map(([other]) => other);
  // Konten, mit denen es in einer der beiden Richtungen eine Blockierung gibt
  const blockedWith = (id) => entries(id).filter(([, r]) => r.state === 'blocked').map(([other]) => other);
  const byName = (a, b) => a.name.localeCompare(b.name);
  const profileOf = (id) => ({ ...DEFAULTS, ...social.profiles[id] });
  const names = createNames({ store, directory, isFriends });

  // Aktives Konto und bestätigter Freund, sonst 404
  async function requireFriend(meId, id) {
    if (typeof id !== 'string' || !ID.test(id) || !isFriends(meId, id)) throw notFound();
    if (!(await directory.get(id))?.active) throw notFound();
  }

  function makeFriends(a, b) {
    social.relations[pairKey(a, b)] = { state: 'friends', since: Date.now() };
    store.saveSocial();
  }
  // Nach einer neuen Freundschaft: Der Dienst-Haken öffnet die angehefteten Playlists (Fehler dort bremsen nichts)
  const befriended = (me, other) => hooks.onFriend?.(me, other);

  // ── eigenes Profil ──
  // name: wie Freunde es sehen, accountName: der Jellyfin-Name (daran erkennt die App, dass der Dienst Anzeigenamen kennt)
  const ownName = async (me) => (names.wish(me.id) && (await names.namesFor(me.id).catch(() => null))?.(me.id)) || me.name;
  const ownView = async (me) => ({ id: me.id, name: await ownName(me), accountName: me.name, ...profileOf(me.id) });

  async function updateMe(me, body) {
    // Den Lieblingstitel zuerst nachschlagen: Speichert inzwischen ein anderes Gerät, geht dessen Änderung sonst verloren
    // (zum Beispiel gerade ausgeschaltetes „Zuletzt gehört“). Danach läuft alles bis zum Speichern in einem Zug.
    const favorite = body.favoriteTrackId;
    if (favorite) {
      if (typeof favorite !== 'string' || !ID.test(favorite)) throw bad();
      // Mit dem eigenen Zugang geprüft: Der Titel muss es in der Bibliothek geben
      if (!(await lookupTrack(me, favorite))) throw fail(400, 'Dieser Titel wurde nicht gefunden.');
    }
    const accounts = 'displayName' in body ? await directory.all() : null;
    const next = profileOf(me.id);
    if (accounts) next.displayName = names.check(accounts, me, body.displayName);
    if ('bio' in body) {
      if (typeof body.bio !== 'string') throw bad();
      next.bio = cleanText(body.bio);
      if ([...next.bio].length > BIO_MAX) throw bad();
    }
    for (const key of ['showNow', 'showRecent', 'showTop']) {
      if (key in body) {
        if (typeof body[key] !== 'boolean') throw bad();
        next[key] = body[key];
      }
    }
    if ('pinnedPlaylistIds' in body) {
      const ids = body.pinnedPlaylistIds;
      if (!Array.isArray(ids) || ids.length > PINNED_MAX || ids.some((id) => typeof id !== 'string' || !ID.test(id))) throw bad();
      next.pinnedPlaylistIds = [...new Set(ids)];
    }
    if ('favoriteTrackId' in body) {
      if (!favorite && favorite !== null && favorite !== '') throw bad();
      next.favoriteTrackId = favorite || null;
    }
    social.profiles[me.id] = next;
    store.saveSocial();
    // Playlists im Profil für Freunde öffnen oder wieder schließen; scheitert Jellyfin, bleibt das Profil gespeichert
    if ('pinnedPlaylistIds' in body) await hooks.onPins?.(me);
    return ownView(me);
  }

  // ── Suche ──
  async function search(me, query) {
    const q = cleanText(query ?? '').slice(0, 64).toLocaleLowerCase();
    if ([...q].length < SEARCH_MIN) return [];
    const all = await directory.all();
    // Gesucht und gezeigt wird der Kontoname; Freunde findet man auch unter ihrem Anzeigenamen (displayName)
    const nameOf = await names.namesFor(me.id, all);
    const hits = (name) => name.toLocaleLowerCase().includes(q);
    const state = (id) => {
      const r = rel(me.id, id);
      if (!r) return 'none';
      if (r.state === 'friends') return 'friends';
      if (r.state === 'pending') return r.from === me.id ? 'outgoing' : 'incoming';
      return 'blocked';
    };
    return [...all.values()]
      .filter((user) => user.active && user.id !== me.id && (hits(user.name) || hits(nameOf(user.id))))
      .filter((user) => !(rel(me.id, user.id)?.state === 'blocked' && rel(me.id, user.id).by.includes(user.id)))
      .sort((a, b) => Number(b.name.toLocaleLowerCase().startsWith(q)) - Number(a.name.toLocaleLowerCase().startsWith(q)) || byName(a, b))
      .slice(0, SEARCH_MAX)
      .map((user) => ({ id: user.id, name: user.name, relation: state(user.id), ...(nameOf(user.id) !== user.name && { displayName: nameOf(user.id) }) }));
  }

  // ── Beziehungen ──
  async function list(me) {
    const all = await directory.all();
    const nameOf = await names.namesFor(me.id, all);
    const out = { friends: [], incoming: [], outgoing: [], blocked: [] };
    for (const [id, r] of entries(me.id)) {
      const user = all.get(id);
      const base = { id, name: nameOf(id) || 'Unbekannt' };
      if (r.state === 'friends') out.friends.push({ ...base, active: Boolean(user?.active), since: r.since });
      else if (r.state === 'pending') {
        if (r.from === me.id) out.outgoing.push({ ...base, at: r.at });
        else if (user?.active) out.incoming.push({ ...base, at: r.at });
      } else if (r.state === 'blocked' && r.by.includes(me.id)) out.blocked.push({ ...base, at: r.at });
    }
    for (const group of Object.values(out)) group.sort(byName);
    return out;
  }

  async function request(me, body) {
    const target = body?.userId;
    if (typeof target !== 'string' || !ID.test(target) || target === me.id) throw bad();
    if (!(await directory.get(target))?.active) throw notFound();
    const r = rel(me.id, target);
    if (r?.state === 'blocked') throw notFound();
    enforce(me.id, LIMITS.friendRequests);
    if (r?.state === 'friends') return { state: 'friends' };
    if (r?.state === 'pending' && r.from === me.id) return { state: 'outgoing' };
    if (friendIds(me.id).length >= MAX_FRIENDS) throw fail(409, 'Die Freundesliste ist voll.');
    if (r?.state === 'pending') {
      // Gegenanfrage: Beide wollen, also gilt es sofort
      if (friendIds(target).length >= MAX_FRIENDS) throw fail(409, 'Die Freundesliste dieses Kontos ist voll.');
      makeFriends(me.id, target);
      await befriended(me, target);
      return { state: 'friends' };
    }
    if (entries(me.id).filter(([, e]) => e.state === 'pending' && e.from === me.id).length >= MAX_OPEN_REQUESTS) {
      throw fail(409, 'Zu viele offene Anfragen.');
    }
    social.relations[pairKey(me.id, target)] = { state: 'pending', from: me.id, at: Date.now() };
    store.saveSocial();
    return { state: 'outgoing' };
  }

  // Nur der Empfänger einer offenen Anfrage darf sie annehmen oder ablehnen
  function incoming(me, fromId) {
    if (typeof fromId !== 'string' || !ID.test(fromId) || fromId === me.id) throw notFound();
    const r = rel(me.id, fromId);
    if (r?.state !== 'pending' || r.from !== fromId) throw notFound();
  }

  async function accept(me, fromId) {
    incoming(me, fromId);
    if (!(await directory.get(fromId))?.active) throw notFound();
    // Beim Nachschlagen kann die Anfrage zurückgezogen oder das Konto blockiert worden sein
    incoming(me, fromId);
    if (friendIds(me.id).length >= MAX_FRIENDS || friendIds(fromId).length >= MAX_FRIENDS) throw fail(409, 'Die Freundesliste ist voll.');
    makeFriends(me.id, fromId);
    await befriended(me, fromId);
    return { ok: true };
  }

  function decline(me, fromId) {
    incoming(me, fromId);
    delete social.relations[pairKey(me.id, fromId)];
    store.saveSocial();
    return { ok: true };
  }

  // Freundschaft beenden (jede Seite) oder die eigene offene Anfrage zurückziehen
  async function remove(me, otherId) {
    if (typeof otherId !== 'string' || !ID.test(otherId) || otherId === me.id) throw notFound();
    const r = rel(me.id, otherId);
    if (!(r?.state === 'friends' || (r?.state === 'pending' && r.from === me.id))) throw notFound();
    delete social.relations[pairKey(me.id, otherId)];
    store.saveSocial();
    await hooks.onEnd(me, otherId);
    return { ok: true };
  }

  async function block(me, otherId) {
    if (typeof otherId !== 'string' || !ID.test(otherId) || otherId === me.id) throw notFound();
    if (!(await directory.all()).has(otherId)) throw notFound();
    const r = rel(me.id, otherId);
    if (r?.state === 'blocked' && r.by.includes(me.id)) return { ok: true };
    const by = r?.state === 'blocked' ? [...r.by, me.id] : [me.id];
    social.relations[pairKey(me.id, otherId)] = { state: 'blocked', by, at: Date.now() };
    store.saveSocial();
    if (r?.state !== 'blocked') await hooks.onEnd(me, otherId);
    return { ok: true };
  }

  function unblock(me, otherId) {
    if (typeof otherId !== 'string' || !ID.test(otherId)) throw notFound();
    const r = rel(me.id, otherId);
    if (r?.state !== 'blocked' || !r.by.includes(me.id)) throw notFound();
    const by = r.by.filter((id) => id !== me.id);
    if (by.length) social.relations[pairKey(me.id, otherId)] = { ...r, by };
    else delete social.relations[pairKey(me.id, otherId)];
    store.saveSocial();
    return { ok: true };
  }

  // ── Profile anderer ──
  async function profile(me, id) {
    if (typeof id !== 'string' || !ID.test(id)) throw notFound();
    if (id !== me.id) await requireFriend(me.id, id);
    const name = id === me.id ? await ownName(me) : (await names.namesFor(me.id))(id);
    const p = profileOf(id);
    const out = { id, name, bio: p.bio, favoriteTrackId: p.favoriteTrackId, pinnedPlaylistIds: p.pinnedPlaylistIds, showNow: p.showNow, showRecent: p.showRecent, showTop: p.showTop };
    if (id !== me.id) out.since = rel(me.id, id).since;
    // Was gerade läuft, steht nur da, wenn das Konto es zeigt und seine Hördaten teilt (das eigene Profil sieht man ganz)
    // Höchstens 2 s: Die Abfragen an Playback Reporting laufen nacheinander (stats.js), und rechnet gerade eine große
    // Auswertung, soll der Kopf des Profils nicht darauf warten. Dann fehlt nur die Zeile „hört gerade“.
    if (p.showNow && (id === me.id || !isHidden(id)))
      out.now = await Promise.race([stats.nowOf(id).catch(() => null), new Promise((resolve) => setTimeout(resolve, 2000, null).unref?.())]);
    return out;
  }

  async function recent(me, id) {
    if (typeof id !== 'string' || !ID.test(id)) throw notFound();
    if (id !== me.id) await requireFriend(me.id, id);
    if ((!profileOf(id).showRecent || isHidden(id)) && id !== me.id) return { visible: false, items: [] };
    return { visible: true, items: await stats.recent(id) };
  }

  // Top-Künstler und Top-Songs der letzten 30 Tage (dieselbe Quelle wie die eigene Statistik). Für Freunde nur, wenn das
  // Konto sie zeigt (showTop) und seine Hördaten teilt; sonst { visible: false } wie beim Verlauf.
  async function top(me, id) {
    if (typeof id !== 'string' || !ID.test(id)) throw notFound();
    if (id !== me.id) {
      await requireFriend(me.id, id);
      if (!profileOf(id).showTop || isHidden(id)) return { visible: false, days: TOP_DAYS, artists: [], tracks: [] };
    }
    const data = await stats.own(id, String(TOP_DAYS));
    return {
      visible: true,
      days: TOP_DAYS,
      artists: data.topArtists.slice(0, TOP_MAX).map((artist) => ({ id: artist.id, name: artist.name, hasImage: Boolean(artist.hasImage), plays: artist.plays })),
      tracks: data.topTracks.slice(0, TOP_MAX).map(({ item, plays }) => ({
        id: item.Id,
        name: item.Name,
        artist: item.Artists?.[0] || item.AlbumArtist || '',
        albumId: item.AlbumId || null,
        hasImage: Boolean(item.AlbumPrimaryImageTag),
        plays,
      })),
    };
  }

  // „Was wir gemeinsam hören“ mit einem Freund: Künstler und Songs, die beide hören, und ein Tipp vom Freund. Nur für
  // bestätigte Freunde (sonst 404) und nur, wenn der Freund seine Top-Listen zeigt (showTop) und seine Hördaten teilt,
  // dieselbe Regel wie top(). Es kommen nur Zahlen der beiden Konten heraus, nie die anderer.
  async function common(me, id) {
    if (typeof id !== 'string' || !ID.test(id) || id === me.id) throw notFound();
    await requireFriend(me.id, id);
    if (!profileOf(id).showTop || isHidden(id)) return { visible: false, artists: [], tracks: [], tip: null };
    const data = await stats.pair(me.id, id);
    const out = commonListening(data.mine, data.theirs, data.item);
    const pictured = out.artists.length ? await data.hasImage(out.artists.map((artist) => artist.id)) : new Set();
    return { visible: true, ...out, artists: out.artists.map((artist) => ({ ...artist, hasImage: pictured.has(artist.id) })) };
  }

  return { requireFriend, isFriends, friendIds, blockedWith, ownView, updateMe, search, list, request, accept, decline, remove, block, unblock, profile, recent, top, common, profileOf, namesFor: names.namesFor, nameNow: names.nameNow };
}
