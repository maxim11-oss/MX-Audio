import express from 'express';
import { matchAll } from '../web/src/importLib.js';

// Spotify spiegeln: Lieblingssongs und alle Playlists aus dem verbundenen Spotify-Konto stehen als gleichnamige
// Playlists in Jellyfin, in Spotifys Reihenfolge, und bleiben aktuell. Was in der Bibliothek fehlt, bleibt in der
// App als „Nicht vorhanden“ an seinem Platz (store.data.imports wie beim Import von Hand) und wird bei Lidarr
// angefragt. Kommt ein Titel später dazu, rückt er beim nächsten Lauf an seine Stelle.
// Merkt sich in store.data.spotifyMirror:
//   on, lists: { [Spotify-Id oder 'liked']: { playlistId, name, snapshot, owner, gone } },   (owner: eigenes Konto, geprüft)
//   requested: { [Künstler|Titel]: Zeitpunkt }, last: { at, … Zahlen, error }
const EVERY = 3 * 60 * 60 * 1000;
const LIKED = 'liked';
const LIKED_NAME = 'Lieblingssongs';
// Je Lauf nur so viele Anfragen an Lidarr, der Rest folgt beim nächsten
const REQUESTS_PER_RUN = 30;
// Jellyfin nimmt die Ids in der Adresse entgegen; in Portionen bleibt sie kurz genug
const PORTION = 150;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sameName = (name) => String(name).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const requestKey = (item) => `${sameName(item.artist)}|${sameName(item.title)}`;

export function createSpotifyMirror({ store, spotify, music, requests, openExternal }) {
  const state = () => (store.data.spotifyMirror ??= { on: false, lists: {}, requested: {}, last: null });
  let running = null;
  let progress = null;

  // Alle Seiten einer Spotify-Liste; wartet, wenn Spotify um Pause bittet
  async function pages(url, token) {
    const out = [];
    while (url) {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429) {
        await wait(Math.min(Number(res.headers.get('retry-after')) || 5, 60) * 1000);
        continue;
      }
      if (!res.ok) throw Object.assign(new Error(`Spotify meldet Fehler ${res.status}.`), { status: res.status });
      const data = await res.json();
      out.push(...(data.items || []));
      url = data.next;
    }
    return out;
  }

  const toWanted = (entry) => {
    const t = entry?.track || entry?.item;
    if (!t?.name || t.type === 'episode') return null;
    return { title: t.name, artist: (t.artists || []).map((a) => a.name).join(', '), album: t.album?.name || '' };
  };

  // Titel einer Playlist; Spotify hat die Liste schon unter zwei Adressen ausgeliefert, die zweite ist der Ersatz
  async function playlistTracks(id, token) {
    try {
      return await pages(`https://api.spotify.com/v1/playlists/${id}/tracks?limit=100`, token);
    } catch (err) {
      if (err.status !== 403 && err.status !== 404) throw err;
      return pages(`https://api.spotify.com/v1/playlists/${id}/items?limit=100`, token);
    }
  }

  // Die Jellyfin-Playlist auf genau diese Titel bringen (Reihenfolge der Neuen hinten). Liefert, ob sich etwas geändert hat.
  async function apply(playlistId, ids) {
    const now = await music.playlists.items(playlistId);
    if (now.length === ids.length && now.every((item, i) => item.Id === ids[i])) return false;
    // Nie die ganze Playlist leeren und neu füllen: Bricht der Lauf dazwischen ab (App geschlossen, Jellyfin
    // antwortet nicht) oder öffnet jemand die Liste gerade, wäre sie leer. Stattdessen nur den Unterschied:
    // erst Fehlendes ergänzen, dann nur entfernen, was nicht mehr hineingehört (oder doppelt ist).
    // Die Reihenfolge bleibt, wie sie ist; "Fehlende suchen" hängt neue Titel hinten an, das ist gewollt.
    const wanted = new Set(ids);
    const have = new Set(now.map((item) => item.Id));
    const rest = ids.filter((id) => !have.has(id));
    for (let i = 0; i < rest.length; i += PORTION) await music.playlists.add(playlistId, rest.slice(i, i + PORTION));
    const seen = new Set();
    const extra = now
      .filter((item) => {
        const drop = !wanted.has(item.Id) || seen.has(item.Id);
        seen.add(item.Id);
        return drop && item.PlaylistItemId;
      })
      .map((item) => item.PlaylistItemId);
    for (let i = 0; i < extra.length; i += PORTION) await music.playlists.remove(playlistId, extra.slice(i, i + PORTION));
    return rest.length > 0 || extra.length > 0;
  }

  // Eigene Playlist, die nachweislich aus dieser Spotify-Liste entstand (die Wunschliste nennt deren Id)
  async function fromEarlierRun(key, existing) {
    for (const { Id } of existing) if (store.data.imports?.[Id]?.spotify === key && (await music.playlists.own(Id))) return Id;
    return null;
  }

  async function run({ dry = false } = {}) {
    const s = state();
    const token = await spotify.token();
    if (!token) throw new Error('Spotify ist nicht verbunden.');
    if (!music.playlists.ready()) throw new Error('Jellyfin ist nicht verbunden.');

    // Welche Listen: Lieblingssongs und jede Playlist in der Spotify-Bibliothek (eigene und gefolgte)
    progress = { step: 'Lese deine Spotify-Bibliothek …' };
    const lists = [{ key: LIKED, name: LIKED_NAME, snapshot: null }];
    for (const p of await pages('https://api.spotify.com/v1/me/playlists?limit=50', token)) {
      if (p?.id) lists.push({ key: p.id, name: p.name || 'Spotify-Playlist', snapshot: p.snapshot_id });
    }
    const library = await music.playlists.tracks(true);
    const existing = await music.playlists.all();
    const me = store.data.jellyfin.userId;
    const known = new Set(existing.map((p) => p.Id));

    const summary = { at: Date.now(), lists: 0, tracks: 0, found: 0, missing: 0, created: 0, changed: 0, requested: 0, skipped: [], dry };
    const missingAll = [];
    for (const [n, list] of lists.entries()) {
      progress = { step: `Gleiche ab: ${list.name}`, done: n, total: lists.length };
      const mine = s.lists[list.key] || {};
      // In der App gelöscht: nicht wieder anlegen
      if (mine.gone) continue;
      let wanted;
      try {
        const raw = list.key === LIKED ? await pages('https://api.spotify.com/v1/me/tracks?limit=50', token) : await playlistTracks(list.key, token);
        wanted = raw.map(toWanted).filter(Boolean);
      } catch (err) {
        // Spotify gibt eigene Mixe (Daily Mix, Discover Weekly) an fremde Apps nicht heraus
        summary.skipped.push(list.name);
        continue;
      }
      if (!wanted.length) continue;
      const matched = matchAll(wanted, library);
      const ids = [...new Set(matched.filter((m) => m.found).map((m) => m.found.id))];
      summary.lists++;
      summary.tracks += matched.length;
      summary.found += matched.filter((m) => m.found).length;
      const missing = matched.map((m, i) => ({ ...m, album: wanted[i].album })).filter((m) => !m.found);
      summary.missing += missing.length;
      missingAll.push(...missing);
      if (dry) continue;

      // Die Playlist: schon gespiegelt, sonst eine aus einem früheren Lauf, sonst neu. Nie eine, die nur so heißt: Der
      // Abgleich nähme alles heraus, was nicht bei Spotify steht.
      let playlistId = mine.playlistId;
      if (playlistId && !known.has(playlistId)) {
        // In der App gelöscht: merken und nicht wieder anlegen
        s.lists[list.key] = { ...mine, gone: true };
        continue;
      }
      // Nichts davon gefunden: weder anlegen noch eine gefüllte leeren
      if (!ids.length) continue;
      // Frühere Fassungen übernahmen nach dem Namen auch Playlists von Freunden: Die lässt der Lauf los
      if (playlistId && mine.owner !== me && !(await music.playlists.own(playlistId))) playlistId = null;
      if (!playlistId) playlistId = await fromEarlierRun(list.key, existing);
      if (!playlistId) {
        playlistId = await music.playlists.create(list.name, ids.slice(0, PORTION));
        if (!playlistId) continue;
        summary.created++;
        known.add(playlistId);
      }
      // Gleich merken: Scheitert das Füllen, legt der nächste Lauf keine zweite an
      s.lists[list.key] = { playlistId, name: list.name, snapshot: list.snapshot, owner: me };
      store.save();
      if (await apply(playlistId, ids)) summary.changed++;
      // Die ganze Wunschliste, damit die fehlenden Titel in der App an ihrem Platz stehen
      store.data.imports = {
        ...store.data.imports,
        [playlistId]: { at: Date.now(), spotify: list.key, items: matched.map((m, i) => ({ title: m.title, artist: m.artist, album: wanted[i].album, id: m.found?.id || null })) },
      };
      store.save();
    }

    // Fehlendes bei Lidarr anfragen, jeden Titel nur einmal
    if (!dry && missingAll.length && (await requests.ready().catch(() => false))) {
      const seen = new Set();
      for (const item of missingAll) {
        if (summary.requested >= REQUESTS_PER_RUN) break;
        const key = requestKey(item);
        if (seen.has(key) || s.requested[key]) continue;
        seen.add(key);
        progress = { step: `Frage bei Lidarr an: ${item.artist} – ${item.title}` };
        try {
          await requests.requestTrack(item);
          s.requested[key] = Date.now();
          summary.requested++;
        } catch {
          // Lidarr gerade nicht erreichbar: beim nächsten Lauf wieder
          break;
        }
      }
      summary.waiting = missingAll.filter((item) => !s.requested[requestKey(item)]).length;
    }

    if (!dry) {
      s.last = summary;
      store.save();
      // Spotifys Bilder als Cover der Playlists
      music.syncPlaylistCovers(spotify.token).catch(() => {});
    }
    return summary;
  }

  function start(options) {
    running ??= run(options)
      .catch((err) => {
        const s = state();
        s.last = { ...(s.last || {}), at: Date.now(), error: err.cause ? 'Spotify oder Jellyfin ist nicht erreichbar.' : err.message };
        store.save();
        throw err;
      })
      .finally(() => {
        running = null;
        progress = null;
      });
    return running;
  }

  const router = express.Router();
  const status = () => {
    const s = state();
    return { available: Boolean(openExternal) && Boolean(store.data.spotify?.refreshToken), on: s.on, running: Boolean(running), progress, last: s.last, lists: Object.values(s.lists).filter((l) => !l.gone).length };
  };
  router.get('/', (req, res) => res.json(status()));
  router.put('/', (req, res) => {
    if (typeof req.body?.on !== 'boolean') return res.status(400).json({ error: 'Ungültige Anfrage.' });
    state().on = req.body.on;
    store.save();
    if (req.body.on) start().catch(() => {});
    res.json(status());
  });
  router.post('/run', (req, res) => {
    if (!status().available) return res.status(409).json({ error: 'Verbinde zuerst Spotify (Einstellungen → Spotify).' });
    start().catch(() => {});
    res.json(status());
  });
  // Nur zählen, nichts anlegen und nichts anfragen
  router.get('/preview', async (req, res) => {
    try {
      res.json(await run({ dry: true }));
    } catch (err) {
      res.status(502).json({ error: err.cause ? 'Spotify oder Jellyfin ist nicht erreichbar.' : err.message });
    }
  });

  // Läuft nur am PC (dort ist Spotify verbunden): kurz nach dem Start, dann alle drei Stunden
  function schedule() {
    const tick = () => state().on && status().available && start().catch(() => {});
    setTimeout(tick, 90 * 1000).unref?.();
    setInterval(tick, EVERY).unref?.();
  }

  return { router, schedule };
}
