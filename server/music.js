import crypto from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import { Readable } from 'node:stream';
import express from 'express';
import { RANGES, createStats } from '../social/stats.js';
import { createSocial } from './social.js';
import { mountFriends } from './friends.js';
import { dropTranslations } from './lyricsClean.js';
import { pickTimed } from './lyricsPick.js';
import { sumVersions, versionGroups } from '../web/src/sameSong.js';

// Nur was der Player braucht, wird an Jellyfin durchgereicht
const ALLOWED = new RegExp(
  '^/(' +
    [
      'Items',
      'Items/Latest',
      'Items/[0-9a-f]{32}',
      'Items/[0-9a-f]{32}/Images/[A-Za-z]+',
      'Artists/AlbumArtists',
      'MusicGenres',
      'Artists/[0-9a-f]{32}/Similar',
      'UserItems/Resume',
      'Playlists/[0-9a-f]{32}/Items',
      'Items/[0-9a-f]{32}/InstantMix',
      'Audio/[0-9a-f]{32}/stream',
      // Kleinere Fassung zum Herunterladen fürs Handy (offline.js)
      'Audio/[0-9a-f]{32}/stream\\.mp3',
      'Audio/[0-9a-f]{32}/Lyrics',
      // Kurzer Blick, ob Jellyfin erreichbar ist (offline.js)
      'System/Info/Public',
    ].join('|') +
    ')$'
);
const PASS_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
const REPORTS = { start: '/Sessions/Playing', progress: '/Sessions/Playing/Progress', stop: '/Sessions/Playing/Stopped' };

// Sucht Jellyfin-Server im Heimnetz, über Jellyfins eigenen Rundruf (UDP 7359)
function discover(timeout = 1500) {
  return new Promise((resolve) => {
    const found = new Map();
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      try {
        socket.close();
      } catch {
        // schon geschlossen
      }
      resolve([...found.values()]);
    };
    socket.on('error', done);
    socket.on('message', (data) => {
      try {
        const info = JSON.parse(data.toString());
        if (typeof info.Address !== 'string' || !/^https?:\/\//i.test(info.Address) || !URL.canParse(info.Address)) return;
        const address = info.Address.replace(/\/+$/, '');
        found.set(address, { address, name: String(info.Name || 'Jellyfin').slice(0, 80) });
      } catch {
        // Antwort von etwas anderem als Jellyfin
      }
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      // An jedes angeschlossene Netz einzeln, sonst geht der Rundruf nur über die Standardverbindung (etwa das VPN)
      const targets = new Set(['255.255.255.255']);
      for (const list of Object.values(os.networkInterfaces())) {
        for (const net of list || []) {
          if (net.family !== 'IPv4' || net.internal) continue;
          const ip = net.address.split('.').map(Number);
          const mask = net.netmask.split('.').map(Number);
          targets.add(ip.map((part, i) => (part & mask[i]) | (~mask[i] & 255)).join('.'));
        }
      }
      for (const target of targets) socket.send('who is JellyfinServer?', 7359, target, () => {});
      setTimeout(done, timeout);
    });
  });
}

// device: Name, unter dem Jellyfin dieses Gerät führt (Dashboard, Aktivität). Am PC "PC", in der Handy-App
// "Handy" oder "Tablet" (web/src/native/server.js).
export function createMusic(store, defaultUrl, credits, device = 'PC', dna = null) {
  // Die Adresse des Jellyfin-Servers gibt man beim Verbinden an; bis dahin gilt der Vorschlag
  const base = () => store.data.server || defaultUrl;

  if (!store.data.deviceId) {
    store.data.deviceId = crypto.randomUUID();
    store.save();
  }

  function authHeader() {
    const token = store.data.jellyfin?.token;
    return (
      `MediaBrowser Client="MX Audio", Device="${device}", DeviceId="${store.data.deviceId}", Version="1.0.0"` +
      (token ? `, Token="${token}"` : '')
    );
  }

  const router = express.Router();

  router.get('/status', (req, res) => {
    const jf = store.data.jellyfin;
    res.json({ connected: Boolean(jf), userName: jf?.userName || null, server: base() });
  });

  router.get('/discover', async (req, res) => {
    res.json({ servers: await discover() });
  });

  router.post('/connect', async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || !username.trim() || typeof password !== 'string') {
      return res.status(400).json({ error: 'Benutzername und Passwort fehlen.' });
    }
    let server = String(req.body?.server || '').trim().replace(/\/+$/, '');
    if (server && !/^https?:\/\//i.test(server)) server = 'http://' + server;
    if (!server || !URL.canParse(server)) return res.status(400).json({ error: 'Die Server-Adresse fehlt oder ist ungültig, etwa http://192.168.1.50:8096.' });
    store.data.server = server;
    store.data.jellyfin = null;
    libraryList = null;
    let upstream;
    try {
      upstream = await fetch(`${base()}/Users/AuthenticateByName`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader() },
        body: JSON.stringify({ Username: username.trim(), Pw: password }),
        signal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      // Den eigentlichen Grund mit anzeigen (Zeitüberschreitung, DNS, Zertifikat, gesperrtes Netz), sonst lässt
      // sich ein Fehler auf einem fremden Gerät nicht eingrenzen
      const reason = err?.name === 'TimeoutError' ? 'keine Antwort nach 10 s' : String(err?.message || err?.name || err || 'unbekannt').slice(0, 160);
      return res.status(502).json({ error: `Jellyfin ist unter ${base()} nicht erreichbar (${reason}).` });
    }
    if (upstream.status === 401) return res.status(401).json({ error: 'Benutzername oder Passwort stimmen nicht.' });
    if (!upstream.ok) return res.status(502).json({ error: `Jellyfin meldet Fehler ${upstream.status}.` });
    const data = await upstream.json();
    store.data.jellyfin = { token: data.AccessToken, userId: data.User.Id, userName: data.User.Name };
    store.save();
    res.json({ connected: true, userName: data.User.Name });
  });

  // Die ganze Bibliothek als schlanke Liste für den Playlist-Import. Jellyfin braucht dafür bei ein paar tausend
  // Titeln mehrere Sekunden; die Liste wird deshalb kurz gemerkt, und wer gleichzeitig fragt, wartet auf dieselbe
  // Antwort. So kann die Oberfläche sie schon holen, während jemand noch seine Datei aussucht.
  let libraryList = null; // { at, tracks: Promise }
  function libraryTracks(fresh = false) {
    if (fresh || !libraryList || Date.now() - libraryList.at > 2 * 60 * 1000) {
      const tracks = library('Items', { includeItemTypes: 'Audio', recursive: 'true', enableUserData: 'false', enableImages: 'false', limit: '200000' }).then((data) =>
        credits.enrichAll(data).Items.map((item) => ({
          id: item.Id,
          title: item.Name || '',
          artist: item.Artists?.join(', ') || item.AlbumArtist || '',
          album: item.Album || '',
        }))
      );
      const entry = { at: Date.now(), tracks };
      libraryList = entry;
      tracks.catch(() => {
        if (libraryList === entry) libraryList = null;
      });
    }
    return libraryList.tracks;
  }
  router.get('/library', requireJellyfin, async (req, res) => {
    try {
      res.json({ tracks: await libraryTracks(req.query.fresh === '1') });
    } catch {
      res.status(502).json({ error: 'Jellyfin ist nicht erreichbar.' });
    }
  });

  router.post('/disconnect', (req, res) => {
    libraryList = null;
    store.data.jellyfin = null;
    store.save();
    res.json({ connected: false });
  });

  function requireJellyfin(req, res, next) {
    if (store.data.jellyfin) return next();
    res.status(409).json({ error: 'Jellyfin ist nicht verbunden.' });
  }

  // SongDNA: Song-, Personen- und Paar-Seiten aus der Bibliothek (server/dna.js)
  const dnaCall = (run) => async (req, res) => {
    if (!dna) return res.status(404).json({ error: 'SongDNA ist nicht verfügbar.' });
    try {
      res.json(await run(req));
    } catch (err) {
      if (err.status === 404) return res.status(404).json({ error: 'Nicht in deiner Bibliothek.' });
      res.status(502).json({ error: 'Jellyfin ist nicht erreichbar.' });
    }
  };
  router.get('/dna/song/:id', requireJellyfin, (req, res, next) =>
    /^[0-9a-f]{32}$/.test(req.params.id) ? next() : res.status(400).json({ error: 'Ungültiger Eintrag.' }),
    dnaCall((req) => dna.song(req.params.id, library))
  );
  router.get('/dna/person', requireJellyfin, dnaCall((req) => dna.person(String(req.query.key || ''), library)));
  router.get('/dna/pair', requireJellyfin, dnaCall((req) => dna.pair(String(req.query.a || ''), String(req.query.b || ''), library)));

  router.post('/favorite/:id', requireJellyfin, async (req, res) => {
    if (!/^[0-9a-f]{32}$/.test(req.params.id)) return res.status(400).json({ error: 'Ungültiger Eintrag.' });
    const wanted = Boolean(req.body?.favorite);
    try {
      const upstream = await fetch(`${base()}/UserFavoriteItems/${req.params.id}?userId=${store.data.jellyfin.userId}`, {
        method: wanted ? 'POST' : 'DELETE',
        headers: { Authorization: authHeader() },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) return res.status(502).json({ error: `Jellyfin meldet Fehler ${upstream.status}.` });
      res.json({ favorite: wanted });
    } catch {
      res.status(502).json({ error: 'Jellyfin ist nicht erreichbar.' });
    }
  });

  const ID = /^[0-9a-f]{32}$/;
  async function jellyfin(path, method, body, timeout = 10000) {
    const upstream = await fetch(base() + path, {
      method,
      headers: { Authorization: authHeader(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
    if (!upstream.ok) throw new Error(upstream.status === 403 ? 'Jellyfin erlaubt das diesem Konto nicht.' : `Jellyfin meldet Fehler ${upstream.status}.`);
    return upstream.status === 204 ? null : upstream.json().catch(() => null);
  }
  const playlistFail = (res, err) => res.status(502).json({ error: err.name === 'TimeoutError' || err.cause ? 'Jellyfin ist nicht erreichbar.' : err.message });

  // Jellyfin baut nach Änderungen an einer Playlist selbst eine Collage als Cover (immer PNG) und aktualisiert sie
  // später nicht mehr; sie verdrängt das Mosaik der App. Hochgeladene Cover (von Hand oder von Spotify, JPEG)
  // bleiben stehen. Die Collage entsteht erst kurz nach der Änderung, deshalb mehrere Versuche.
  async function dropAutoCover(id) {
    if (store.data.customCovers?.[id] || store.data.playlistCovers?.[id]) return;
    try {
      const image = await fetch(`${base()}/Items/${id}/Images/Primary`, { headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(8000) });
      if (image.ok && /png/i.test(image.headers.get('content-type') || '')) await jellyfin(`/Items/${id}/Images/Primary`, 'DELETE');
      else await image.arrayBuffer().catch(() => null);
    } catch {
      // Ohne Collage-Entfernung bleibt nur das Jellyfin-Bild stehen, nichts geht kaputt
    }
  }
  // Ein Aufruf nach 5 s; weitere Änderungen derselben Playlist (Päckchen, mehrere Tipps) schieben ihn nach hinten
  const coverTimers = new Map();
  const dropAutoCoverSoon = (id) => {
    if (!ID.test(String(id))) return;
    clearTimeout(coverTimers.get(id));
    const timer = setTimeout(() => {
      coverTimers.delete(id);
      dropAutoCover(id);
    }, 5000);
    timer.unref?.();
    coverTimers.set(id, timer);
  };

  // Playlists, die es gleich benannt auch bei Spotify gibt, bekommen deren Bild als Cover in Jellyfin (statt der
  // Collage, die Jellyfin selbst baut). So zeigt es jedes Gerät, auch das Handy ohne Spotify. Ein Bild wird nur
  // einmal hochgeladen; ändert es sich bei Spotify, kommt das neue beim nächsten Abgleich.
  const SPOTIFY_IMAGE = /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\//;
  const sameName = (name) => String(name).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
  async function syncPlaylistCovers(spotifyToken) {
    if (!store.data.jellyfin?.token) return { updated: 0 };
    const token = await spotifyToken().catch(() => null);
    if (!token) return { updated: 0 };
    const lists = [];
    let next = 'https://api.spotify.com/v1/me/playlists?limit=50';
    while (next && lists.length < 1000) {
      const page = await fetch(next, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
      if (!page.ok) break;
      const data = await page.json();
      lists.push(...(data.items || []).filter(Boolean));
      next = data.next;
    }
    const mine = await jellyfin(`/Items?userId=${store.data.jellyfin.userId}&includeItemTypes=Playlist&recursive=true`, 'GET');
    const done = store.data.playlistCovers || {};
    let updated = 0;
    for (const playlist of mine?.Items || []) {
      // Ein von Hand gesetztes Cover bleibt, wie es ist
      if (store.data.customCovers?.[playlist.Id]) continue;
      const image = lists.find((list) => sameName(list.name) === sameName(playlist.Name))?.images?.[0]?.url;
      if (!image || !SPOTIFY_IMAGE.test(image) || done[playlist.Id] === image) continue;
      try {
        const picture = await fetch(image, { signal: AbortSignal.timeout(15000) });
        const type = picture.headers.get('content-type')?.split(';')[0] || '';
        if (!picture.ok || !/^image\/(jpeg|png|webp)$/.test(type)) continue;
        // Jellyfin nimmt das Bild als Base64 im Rumpf
        const upload = await fetch(`${base()}/Items/${playlist.Id}/Images/Primary`, {
          method: 'POST',
          headers: { Authorization: authHeader(), 'Content-Type': type },
          body: Buffer.from(await picture.arrayBuffer()).toString('base64'),
          signal: AbortSignal.timeout(20000),
        });
        if (upload.status === 403) return { updated, error: 'Jellyfin erlaubt diesem Konto keine Bilder.' };
        if (!upload.ok) continue;
        done[playlist.Id] = image;
        updated++;
      } catch {
        // Ein einzelnes Bild, das nicht klappt, hält die übrigen nicht auf
      }
    }
    if (updated) {
      store.data.playlistCovers = done;
      store.save();
    }
    return { updated };
  }

  // Neu angelegte Playlists (Anlegen, Import, Spotify-Spiegelung) kommen in die Bibliothek der Oberfläche
  // (web/src/library.js). Der Server merkt sich ihre Kennungen, bis die Oberfläche sie abholt (POST /library-inbox).
  function noteCreated(id) {
    if (!id) return;
    store.data.libraryInbox = [...(store.data.libraryInbox || []).filter((known) => known !== id), id].slice(-200);
    store.save();
  }
  router.post('/library-inbox', (req, res) => {
    const ids = store.data.libraryInbox || [];
    if (ids.length) {
      store.data.libraryInbox = [];
      store.save();
    }
    res.json({ ids });
  });

  router.post('/playlists', requireJellyfin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => ID.test(id)).slice(0, 500) : [];
    if (!name) return res.status(400).json({ error: 'Die Playlist braucht einen Namen.' });
    try {
      // IsPublic: false, sonst legt Jellyfin die Liste für alle Konten sichtbar an; Freunde bekommen sie über "Teilen"
      const created = await jellyfin('/Playlists', 'POST', { Name: name, Ids: ids, UserId: store.data.jellyfin.userId, MediaType: 'Audio', IsPublic: false });
      noteCreated(created?.Id);
      if (ids.length) dropAutoCoverSoon(created?.Id);
      res.json({ id: created?.Id, name });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  router.post('/playlists/:id/items', requireJellyfin, async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => ID.test(id)).slice(0, 500) : [];
    if (!ID.test(req.params.id) || !ids.length) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      await jellyfin(`/Playlists/${req.params.id}/Items?ids=${ids.join(',')}&userId=${store.data.jellyfin.userId}`, 'POST');
      dropAutoCoverSoon(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  router.post('/playlists/:id/rename', requireJellyfin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!ID.test(req.params.id) || !name) return res.status(400).json({ error: 'Die Playlist braucht einen Namen.' });
    try {
      await jellyfin(`/Playlists/${req.params.id}`, 'POST', { Name: name });
      res.json({ ok: true, name });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  // Einen Eintrag der Playlist an eine andere Stelle schieben (entryId = PlaylistItemId, index ab 0)
  router.post('/playlists/:id/move', requireJellyfin, async (req, res) => {
    const entry = String(req.body?.entryId || '');
    const index = Number(req.body?.index);
    if (!ID.test(req.params.id) || !/^[0-9a-f-]{32,36}$/i.test(entry) || !Number.isInteger(index) || index < 0 || index > 100000) {
      return res.status(400).json({ error: 'Ungültige Anfrage.' });
    }
    try {
      await jellyfin(`/Playlists/${req.params.id}/Items/${entry}/Move/${index}`, 'POST');
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  // Name und Beschreibung. Jellyfin will beim Speichern das ganze Item zurück, nicht nur die geänderten Felder.
  router.post('/playlists/:id/details', requireJellyfin, async (req, res) => {
    const hasName = typeof req.body?.name === 'string';
    const hasText = typeof req.body?.description === 'string';
    const name = hasName ? req.body.name.trim().slice(0, 80) : '';
    if (!ID.test(req.params.id) || (!hasName && !hasText) || (hasName && !name)) return res.status(400).json({ error: 'Die Playlist braucht einen Namen.' });
    try {
      const item = await jellyfin(`/Items/${req.params.id}?userId=${store.data.jellyfin.userId}`, 'GET');
      if (item?.Type !== 'Playlist') return res.status(400).json({ error: 'Das ist keine Playlist.' });
      if (hasName) item.Name = name;
      if (hasText) item.Overview = req.body.description.trim().slice(0, 300);
      // Felder, die das Update erwartet und die bei Playlists manchmal fehlen
      for (const key of ['LockedFields', 'Genres', 'GenreItems', 'Tags', 'Studios', 'People', 'TaggedItems']) item[key] ??= [];
      item.ProviderIds ??= {};
      await jellyfin(`/Items/${req.params.id}`, 'POST', item);
      res.json({ ok: true, name: item.Name, description: item.Overview || '' });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  // Eigenes Cover (JPEG als Base64). Wird als von Hand gesetzt gemerkt, damit der Spotify-Abgleich es nicht überschreibt.
  router.post('/playlists/:id/image', requireJellyfin, async (req, res) => {
    const data = String(req.body?.data || '').replace(/^data:image\/jpeg;base64,/, '');
    if (!ID.test(req.params.id) || data.length < 100 || data.length > 1_500_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      return res.status(400).json({ error: 'Ungültiges Bild.' });
    }
    // Ein JPEG beginnt mit FF D8 FF (Base64: "/9j/"); alles andere würde Jellyfin trotzdem als Cover annehmen
    if (!data.startsWith('/9j/')) return res.status(400).json({ error: 'Das ist kein JPEG-Bild.' });
    try {
      const item = await jellyfin(`/Items/${req.params.id}?userId=${store.data.jellyfin.userId}`, 'GET');
      if (item?.Type !== 'Playlist') return res.status(400).json({ error: 'Das ist keine Playlist.' });
      const upload = await fetch(`${base()}/Items/${req.params.id}/Images/Primary`, {
        method: 'POST',
        headers: { Authorization: authHeader(), 'Content-Type': 'image/jpeg' },
        body: data,
        signal: AbortSignal.timeout(20000),
      });
      if (upload.status === 403) throw new Error('Jellyfin erlaubt diesem Konto keine Bilder.');
      if (!upload.ok) throw new Error(`Jellyfin meldet Fehler ${upload.status}.`);
      store.data.customCovers = { ...store.data.customCovers, [req.params.id]: true };
      store.save();
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  router.delete('/playlists/:id/image', requireJellyfin, async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      await jellyfin(`/Items/${req.params.id}/Images/Primary`, 'DELETE');
      if (store.data.customCovers?.[req.params.id]) delete store.data.customCovers[req.params.id];
      // Das Spotify-Cover darf beim nächsten Abgleich wiederkommen
      if (store.data.playlistCovers?.[req.params.id]) delete store.data.playlistCovers[req.params.id];
      store.save();
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  // Profilbild des Kontos: Es liegt bei Jellyfin am Benutzer, so sieht man es auf jedem Gerät. Gelesen wird es als
  // Data-URL (data: null, wenn keins gesetzt ist), geschrieben als JPEG in Base64 (die App verkleinert auf 256 Pixel).
  const userImage = (id = store.data.jellyfin.userId) => `/Users/${id}/Images/Primary`;
  // ?user=<Kennung> liest das Bild eines anderen Kontos; geschrieben und gelöscht wird nur das eigene
  router.get('/profile/image', requireJellyfin, async (req, res) => {
    const other = req.query.user === undefined ? undefined : String(req.query.user);
    if (other !== undefined && !ID.test(other)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      const upstream = await fetch(`${base()}${userImage(other)}?maxWidth=256&maxHeight=256&quality=90`, {
        headers: { Authorization: authHeader() },
        signal: AbortSignal.timeout(10000),
      });
      if (upstream.status === 404) return res.json({ data: null });
      if (!upstream.ok) return res.status(502).json({ error: `Jellyfin meldet Fehler ${upstream.status}.` });
      const type = upstream.headers.get('content-type')?.split(';')[0] || '';
      if (!/^image\/(jpeg|png|webp)$/.test(type)) return res.json({ data: null });
      // Kein Buffer: Den gibt es im WebView der Android-App nicht (dort lief der Server-Teil sonst in einen Fehler,
      // und das Profilbild blieb am Handy und Tablet leer)
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      res.json({ data: `data:${type};base64,${btoa(binary)}` });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  router.post('/profile/image', requireJellyfin, async (req, res) => {
    const data = String(req.body?.data || '').replace(/^data:image\/jpeg;base64,/, '');
    if (data.length < 100 || data.length > 400_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return res.status(400).json({ error: 'Ungültiges Bild.' });
    if (!data.startsWith('/9j/')) return res.status(400).json({ error: 'Das ist kein JPEG-Bild.' });
    try {
      const send = (path) =>
        fetch(`${base()}${path}`, { method: 'POST', headers: { Authorization: authHeader(), 'Content-Type': 'image/jpeg' }, body: data, signal: AbortSignal.timeout(20000) });
      let upload = await send(userImage());
      // Neuere Jellyfin-Fassungen führen den Weg über /UserImage
      if (upload.status === 404 || upload.status === 405) upload = await send(`/UserImage?userId=${store.data.jellyfin.userId}`);
      if (upload.status === 403) throw new Error('Jellyfin erlaubt diesem Konto keine Profilbilder.');
      if (!upload.ok) throw new Error(`Jellyfin meldet Fehler ${upload.status}.`);
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  router.delete('/profile/image', requireJellyfin, async (req, res) => {
    try {
      const send = (path) => fetch(`${base()}${path}`, { method: 'DELETE', headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(10000) });
      let removed = await send(userImage());
      if (removed.status === 404 || removed.status === 405) removed = await send(`/UserImage?userId=${store.data.jellyfin.userId}`);
      // 404 heißt: Es war keins gesetzt
      if (!removed.ok && removed.status !== 404) throw new Error(removed.status === 403 ? 'Jellyfin erlaubt das diesem Konto nicht.' : `Jellyfin meldet Fehler ${removed.status}.`);
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  // Löscht eine Playlist – und nur eine Playlist: Die Titel selbst bleiben in der Bibliothek
  router.delete('/playlists/:id', requireJellyfin, async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      const item = await jellyfin(`/Items/${req.params.id}?userId=${store.data.jellyfin.userId}`, 'GET');
      if (item?.Type !== 'Playlist') return res.status(400).json({ error: 'Das ist keine Playlist.' });
      await jellyfin(`/Items/${req.params.id}`, 'DELETE');
      if (store.data.imports?.[req.params.id]) {
        delete store.data.imports[req.params.id];
        store.save();
      }
      if (store.data.customCovers?.[req.params.id]) {
        delete store.data.customCovers[req.params.id];
        store.save();
      }
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  router.delete('/playlists/:id/items', requireJellyfin, async (req, res) => {
    const entries = Array.isArray(req.body?.entryIds) ? req.body.entryIds.filter((id) => /^[0-9a-f-]{32,36}$/i.test(id)).slice(0, 500) : [];
    if (!ID.test(req.params.id) || !entries.length) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      await jellyfin(`/Playlists/${req.params.id}/Items?entryIds=${entries.join(',')}`, 'DELETE');
      dropAutoCoverSoon(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  // Songtext: zuerst der aus Jellyfin, sonst direkt bei LrcLib nachgeschlagen. Antwort in Jellyfins Form.
  // Gemerkt wird nur, was sicher feststeht: ein gefundener Text für die ganze Sitzung, "keiner gefunden" eine
  // halbe Stunde. Ging unterwegs eine Anfrage schief (LrcLib zu langsam, Netz weg), merkt sich die App nichts;
  // sonst bliebe der Songtext bis zum Neustart verschwunden.
  const lyricsCache = new Map();
  const MISSING_MS = 30 * 60 * 1000;
  // trouble.failed wird gesetzt, wenn LrcLib auch beim zweiten Versuch nicht antwortet
  async function lrclib(path, params, trouble, { tries = 2, wait = 10000 } = {}) {
    for (let attempt = 0; attempt < tries; attempt++) {
      try {
        const upstream = await fetch(`https://lrclib.net/api/${path}?${new URLSearchParams(params)}`, {
          headers: { 'User-Agent': 'MX Audio (Heimnetz)' },
          signal: AbortSignal.timeout(wait),
        });
        if (upstream.ok) return await upstream.json();
        if (upstream.status === 404) return null;
      } catch {
        // zweiter Versuch
      }
    }
    trouble.failed = true;
    return null;
  }
  async function cachedLyrics(key, fresh, load) {
    const hit = lyricsCache.get(key);
    if (hit && !fresh && (hit.lines.length || Date.now() - hit.at < MISSING_MS)) return hit.lines;
    const trouble = { failed: false };
    const lines = dropTranslations(await load(trouble));
    if (lines.length || !trouble.failed) {
      lyricsCache.delete(key);
      if (lyricsCache.size >= 400) lyricsCache.delete(lyricsCache.keys().next().value);
      lyricsCache.set(key, { lines, at: Date.now() });
    }
    return lines;
  }
  function fromLrc(found) {
    if (found?.syncedLyrics) {
      const lines = [];
      for (const raw of found.syncedLyrics.split('\n')) {
        const match = /^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/.exec(raw.trim());
        if (match) lines.push({ Start: Math.round((Number(match[1]) * 60 + Number(match[2])) * 1e7), Text: match[3].trim() });
      }
      if (lines.length) return lines;
    }
    if (found?.plainLyrics) return found.plainLyrics.split('\n').map((Text) => ({ Text }));
    return [];
  }
  const timed = (lines) => lines.length > 0 && lines.every((line) => line.Start != null);
  async function findLyrics(id, trouble) {
    const own = await jellyfin(`/Audio/${id}/Lyrics`, 'GET').catch(() => null);
    // Ein Text ohne Zeiten läuft nicht mit – dann weitersuchen und ihn nur behalten, wenn sich nichts Besseres findet
    let plain = [];
    let mine = null;
    if (own?.Lyrics?.length) {
      if (timed(own.Lyrics)) mine = own.Lyrics;
      else plain = own.Lyrics;
    }
    const item = await jellyfin(`/Items/${id}?userId=${store.data.jellyfin.userId}`, 'GET').catch(() => {
      if (!mine) trouble.failed = true;
      return null;
    });
    const artist = item?.Artists?.[0] || item?.AlbumArtist || '';
    if (!item?.Name || !artist) return mine || plain;
    return lookupLyrics({ name: item.Name, artist, album: item.Album || '', seconds: Math.round((item.RunTimeTicks || 0) / 1e7) }, plain, trouble, mine);
  }
  // Nachschlagen bei LrcLib nach Titel, Künstler, Album und Länge. mine: ein Text mit Zeiten, den wir schon
  // haben (aus Jellyfin); er wird nur noch gegen die anderen Fassungen geprüft (lyricsPick.js).
  async function lookupLyrics({ name, artist, album, seconds }, plain, trouble, mine = null) {
    let first = mine;
    if (!first) {
      const exact = await lrclib('get', { track_name: name, artist_name: artist, album_name: album, duration: seconds }, trouble);
      if (exact && !exact.instrumental) {
        const lines = fromLrc(exact);
        if (timed(lines)) first = lines;
        else if (!plain.length) plain = lines;
      }
    }
    // Ohne Album und mit etwas Spielraum bei der Länge: andere Ausgaben desselben Titels. Haben wir schon einen
    // Text mit Zeiten, ist das nur die Gegenprobe: ein kurzer Versuch, und klappt er nicht, bleibt der Text
    // (und wird gemerkt, als wäre nichts gewesen).
    const found = first
      ? await lrclib('search', { track_name: name, artist_name: artist }, { failed: false }, { tries: 1, wait: 5000 })
      : await lrclib('search', { track_name: name, artist_name: artist }, trouble);
    const candidates = (found || [])
      .filter((entry) => !entry.instrumental && Math.abs((entry.duration || 0) - seconds) <= 3)
      .sort((a, b) => Boolean(b.syncedLyrics) - Boolean(a.syncedLyrics) || Math.abs(a.duration - seconds) - Math.abs(b.duration - seconds));
    const others = candidates.slice(0, 8).map(fromLrc).filter(timed);
    if (first || others.length) return pickTimed(first, others);
    const other = fromLrc(candidates[0]);
    return timed(other) || !plain.length ? other : plain;
  }
  // Titel, die nicht aus Jellyfin kommen (Spotify), kennt die App nur mit Namen
  router.get('/lyrics', async (req, res) => {
    const text = (value) => String(value || '').slice(0, 300);
    const wanted = { name: text(req.query.name), artist: text(req.query.artist), album: text(req.query.album), seconds: Math.round(Number(req.query.seconds)) || 0 };
    if (!wanted.name || !wanted.artist) return res.json({ Lyrics: [] });
    const key = `name:${JSON.stringify(wanted)}`;
    try {
      res.json({ Lyrics: await cachedLyrics(key, Boolean(req.query.fresh), (trouble) => lookupLyrics(wanted, [], trouble)) });
    } catch {
      res.json({ Lyrics: [] });
    }
  });
  router.get('/lyrics/:id', requireJellyfin, async (req, res) => {
    const { id } = req.params;
    if (!ID.test(id)) return res.status(400).json({ error: 'Ungültiger Eintrag.' });
    try {
      res.json({ Lyrics: await cachedLyrics(id, Boolean(req.query.fresh), (trouble) => findLyrics(id, trouble)) });
    } catch {
      res.json({ Lyrics: [] });
    }
  });

  // Meldet Jellyfin, was läuft – darüber scrobbeln auch die Last.fm- und ListenBrainz-Plugins
  router.post('/report/:event', requireJellyfin, async (req, res) => {
    const path = REPORTS[req.params.event];
    const { itemId, positionMs, paused } = req.body || {};
    if (!path || !/^[0-9a-f]{32}$/.test(String(itemId))) return res.status(400).json({ error: 'Ungültige Meldung.' });
    try {
      const upstream = await fetch(base() + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader() },
        body: JSON.stringify({
          ItemId: itemId,
          PositionTicks: Math.round((Number(positionMs) || 0) * 10000),
          IsPaused: Boolean(paused),
          CanSeek: true,
          PlayMethod: 'DirectStream',
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (upstream.ok) return res.json({ ok: true });
      // Jellyfin hat die Meldung nicht angenommen. Der Player muss das wissen, sonst zählt er einen Titel, den Jellyfin
      // (und damit Last.fm) nie sah. Fehler, die später vorbei sein können (Jellyfin kaputt, Zugang kurz abgelehnt,
      // zu viele Anfragen), kommen als 502: Der Player meldet nach. Alles andere (Titel gelöscht) ist endgültig.
      const later = upstream.status >= 500 || [401, 403, 408, 429].includes(upstream.status);
      res.status(later ? 502 : upstream.status).json({ ok: false, error: `Jellyfin hat die Meldung nicht angenommen (${upstream.status}).` });
    } catch {
      // Jellyfin nicht erreichbar: ehrlich zurückmelden, damit der Player nachmeldet; die Wiedergabe selbst läuft weiter
      res.status(502).json({ ok: false, error: 'Jellyfin ist nicht erreichbar.' });
    }
  });

  // ── Hörstatistik aus dem Jellyfin-Plugin "Playback Reporting" ──
  // Ein Admin-Konto fragt Jellyfin direkt. Allen anderen verweigert Jellyfin die Auskunft; für sie
  // antwortet der Vergleichsdienst am Server, sofern er läuft.
  const stats = createStats((pathname, init = {}) => fetch(base() + pathname, { ...init, headers: { ...init.headers, Authorization: authHeader() }, signal: AbortSignal.timeout(20000) }));
  const social = createSocial(store, base);
  const rangeOf = (req) => (Object.hasOwn(RANGES, req.query.range) ? req.query.range : '30');
  const statsFail = (res, err) => res.status(502).json({ error: err.name === 'TimeoutError' || err.cause ? 'Jellyfin ist nicht erreichbar.' : err.message });

  router.get('/stats', requireJellyfin, async (req, res) => {
    const range = rangeOf(req);
    try {
      let data;
      try {
        data = await stats.own(store.data.jellyfin.userId, range);
      } catch (err) {
        data = err.status === 403 ? await social.call(`/stats?range=${range}`) : null;
        if (!data) throw err;
      }
      res.json({ ...data, topTracks: data.topTracks.map((track) => ({ ...track, item: credits.enrich(track.item) })) });
    } catch (err) {
      statsFail(res, err);
    }
  });

  // Wiedergaben je Titel für die Spalte auf Album- und Playlistseiten: alle Konten des Servers zusammen, gezählt wie die
  // Statistik (social/stats.js, plays). Immer über den Vergleichsdienst, denn nur er weiß, wer sich aus dem Vergleich
  // herausgenommen hat (die zählen nicht mit). Ohne Dienst 502, die App zeigt dann keine Zahlen (Jellyfins eigener
  // Zähler ist rund doppelt so hoch und darum nicht der Ersatz).
  // Derselbe Song auf Single und Album zählt zusammen (sameSong.js, versionGroups): Jede Version zeigt die Summe.
  // Dafür braucht es alle Titel mit Name, Künstlern und Länge. Jellyfin braucht dafür bei 16.000 Titeln rund 15 s;
  // deshalb wird die Liste beim Start geholt, danach alle 10 Minuten still im Hintergrund erneuert, während die alte
  // weiter gilt. Ist noch keine da, wartet eine Seite höchstens 2 s und zählt sonst jeden Eintrag für sich wie vorher.
  let versionList = null; // { at, items } die zuletzt geladene Liste
  let versionLoading = null; // Promise, solange Jellyfin lädt
  function loadVersions() {
    versionLoading ??= library('Items', { includeItemTypes: 'Audio', recursive: 'true', enableUserData: 'false', enableImages: 'false', limit: '200000' })
      .then((data) => {
        if (!data) return versionList?.items || [];
        const items = credits.enrichAll(data).Items.map((item) => ({ Id: item.Id, Name: item.Name, Artists: item.Artists, AlbumArtist: item.AlbumArtist, RunTimeTicks: item.RunTimeTicks }));
        versionList = { at: Date.now(), items };
        return items;
      })
      .finally(() => {
        versionLoading = null;
      });
    return versionLoading;
  }
  async function versionItems() {
    if (versionList) {
      if (Date.now() - versionList.at > 10 * 60 * 1000) loadVersions().catch(() => {});
      return versionList.items;
    }
    return Promise.race([loadVersions(), new Promise((resolve) => setTimeout(resolve, 2000, []))]);
  }
  setTimeout(() => store.data.jellyfin && loadVersions().catch(() => {}), 5000).unref?.();

  router.get('/plays', requireJellyfin, async (req, res) => {
    const ids = String(req.query.ids || '').split(',').filter((id) => ID.test(id));
    // fresh=1: gerade wurde ein Titel dieser Seite gehört, am Gemerkten des Dienstes vorbei zählen
    const fresh = req.query.fresh === '1' ? '&fresh=1' : '';
    try {
      const { groups, all } = versionGroups(await versionItems().catch(() => []), ids);
      const data = await social.call(`/plays?scope=all&ids=${encodeURIComponent(all.join(','))}${fresh}`);
      res.json(data && sumVersions(groups, data));
    } catch (err) {
      statsFail(res, err);
    }
  });

  // Wer einen Song wie oft gehört hat, über alle Versionen (Single und Album) wie die Zahl in der Liste
  router.get('/plays/who', requireJellyfin, async (req, res) => {
    const id = String(req.query.id || '');
    if (!ID.test(id)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      const { groups } = versionGroups(await versionItems().catch(() => []), [id], 50);
      const data = await social.call(`/plays/who?ids=${encodeURIComponent((groups[id] || [id]).join(','))}`);
      if (!data) return res.status(409).json({ error: 'Dafür muss am Server der Vergleichsdienst laufen.' });
      res.json(data);
    } catch (err) {
      if (err.status === 404) return res.status(409).json({ error: 'Der Vergleichsdienst am Server ist dafür zu alt.' });
      statsFail(res, err);
    }
  });

  // Wer einen Künstler oder ein Album im Zeitraum wie oft gehört hat (Statistik „Ich“)
  router.get('/plays/in', requireJellyfin, async (req, res) => {
    const artist = String(req.query.artist || '');
    const album = String(req.query.album || '');
    if (!ID.test(artist) && !ID.test(album)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      const query = new URLSearchParams({ range: rangeOf(req), ...(ID.test(artist) ? { artist } : { album }) });
      const data = await social.call(`/plays/in?${query}`);
      if (!data) return res.status(409).json({ error: 'Dafür muss am Server der Vergleichsdienst laufen.' });
      res.json(data);
    } catch (err) {
      if (err.status === 404) return res.status(409).json({ error: 'Der Vergleichsdienst am Server ist dafür zu alt.' });
      statsFail(res, err);
    }
  });

  // Alle Konten dieses Servers nebeneinander: Rangliste, gemeinsamer Geschmack, was gerade läuft
  router.get('/friends', requireJellyfin, async (req, res) => {
    const range = rangeOf(req);
    try {
      const shared = await social.call(`/compare?range=${range}`);
      // Ohne Dienst bleibt der direkte Weg, den Jellyfin nur einem Admin-Konto erlaubt
      const data = shared || { ...(await stats.compare(store.data.jellyfin.userId, range)), sharing: null };
      res.json(data);
    } catch (err) {
      if (err.status === 403) return res.status(409).json({ error: 'Für den Vergleich mit Freunden muss am Jellyfin-Server der Vergleichsdienst von MX Audio laufen.' });
      statsFail(res, err);
    }
  });

  router.put('/friends/sharing', requireJellyfin, async (req, res) => {
    if (typeof req.body?.share !== 'boolean') return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      const data = await social.call('/sharing', { method: 'PUT', body: { share: req.body.share } });
      if (!data) return res.status(409).json({ error: 'Das geht erst, wenn am Server der Vergleichsdienst läuft.' });
      res.json(data);
    } catch (err) {
      statsFail(res, err);
    }
  });

  // Geräte des eigenen Kontos (was wo läuft, und Befehle dorthin): alles reicht der Vergleichsdienst weiter,
  // weil nur er von jedem Gerät aus erreichbar ist (social/devices.js)
  const deviceCall = (pathname, options) => async (req, res) => {
    try {
      const data = await social.call(pathname(req), options?.(req));
      if (!data) return res.status(409).json({ error: 'Dafür muss am Server der Vergleichsdienst von MX Audio laufen.' });
      res.json(data);
    } catch (err) {
      // Ein älterer Dienst kennt die Geräte noch nicht
      if (err.status === 404 && !/Gerät/.test(err.message)) return res.status(409).json({ error: 'Der Vergleichsdienst am Server ist zu alt für die Geräte-Steuerung.' });
      res.status(err.status || 502).json({ error: err.message });
    }
  };
  const deviceId = (req) => encodeURIComponent(req.params.id);
  router.get('/devices', requireJellyfin, deviceCall((req) => `/devices?self=${encodeURIComponent(String(req.query.self || ''))}`, () => ({ timeout: 10000 })));
  router.put('/devices/:id', requireJellyfin, deviceCall((req) => `/devices/${deviceId(req)}`, (req) => ({ method: 'PUT', body: req.body || {}, timeout: 10000 })));
  router.get('/devices/:id/wait', requireJellyfin, deviceCall((req) => `/devices/${deviceId(req)}/wait`, () => ({ timeout: 40000 })));
  router.post('/devices/:id/cmd', requireJellyfin, deviceCall((req) => `/devices/${deviceId(req)}/cmd`, (req) => ({ method: 'POST', body: req.body || {}, timeout: 10000 })));

  mountFriends(router, { social, requireJellyfin });

  // Songs hochladen: Ob das Konto darf, sagt der Vergleichsdienst; die Datei geht durch bis zu ihm
  router.get('/upload', requireJellyfin, async (req, res) => {
    const status = await social.call('/upload').catch(() => null);
    res.json({ allowed: status?.allowed === true });
  });
  router.post('/upload', requireJellyfin, async (req, res) => {
    const length = Number(req.headers['content-length']);
    if (req.headers['content-type'] !== 'application/octet-stream' || !(length > 0)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      const result = await social.upload(String(req.query.name || ''), req, length);
      if (!result) return res.status(409).json({ error: 'Dafür muss am Server der Vergleichsdienst von MX Audio laufen.' });
      // Ein 401 würde die App abmelden (web/src/api.js)
      const status = result.status === 401 ? 403 : result.status;
      res.status(status).json(result.data ?? { error: `Der Server meldet Fehler ${result.status}.` });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  // Die wartende Datei bestätigen oder verwerfen
  const pendingCall = (pathname, options) => async (req, res) => {
    try {
      const data = await social.call(`${pathname}?id=${encodeURIComponent(String(req.query.id || ''))}`, options(req));
      if (!data) return res.status(409).json({ error: 'Dafür muss am Server der Vergleichsdienst von MX Audio laufen.' });
      res.json(data);
    } catch (err) {
      res.status(err.status === 401 ? 403 : err.status || 502).json({ error: err.message });
    }
  };
  router.post('/upload/finish', requireJellyfin, pendingCall('/upload/finish', (req) => ({ method: 'POST', body: req.body || {}, timeout: 3 * 60 * 1000 })));
  router.delete('/upload/pending', requireJellyfin, pendingCall('/upload/pending', () => ({ method: 'DELETE' })));

  // Lehnt Jellyfin den gespeicherten Zugang ab? Nur ein klares 401 zählt; ohne Antwort bleibt er erhalten.
  let asking = null;
  const accessLost = () =>
    (asking ??= fetch(`${base()}/Users/Me`, { headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(8000) })
      .then((res) => {
        res.body?.cancel().catch(() => {});
        return res.status === 401;
      })
      .catch(() => false)
      .finally(() => {
        asking = null;
      }));

  router.get('/jf/*rest', requireJellyfin, async (req, res) => {
    const pathname = req.path.slice('/jf'.length);
    if (!ALLOWED.test(pathname)) return res.status(404).json({ error: 'Unbekannte Anfrage.' });

    const query = new URLSearchParams(req.query);
    if (query.get('userId') === 'me') query.set('userId', store.data.jellyfin.userId);

    const headers = { Authorization: authHeader() };
    if (req.headers.range) headers.Range = req.headers.range;

    const abort = new AbortController();
    res.on('close', () => abort.abort());

    // Ein zweiter Versuch fängt Verbindungen ab, die Jellyfin inzwischen still geschlossen hat
    let upstream;
    for (let attempt = 0; attempt < 2 && !upstream; attempt++) {
      try {
        upstream = await fetch(`${base()}${pathname}?${query}`, { headers, signal: abort.signal });
      } catch {
        if (abort.signal.aborted) return;
      }
    }
    if (!upstream) return res.status(502).json({ error: 'Jellyfin ist nicht erreichbar.' });
    if (upstream.status === 401) {
      // Ein einzelnes 401 kann auch von einem Server kommen, der gerade startet, oder von einer Sperre davor. Erst wenn
      // Jellyfin den Zugang auf Nachfrage ausdrücklich ablehnt (etwa nach einer Wiederherstellung), gilt er als verloren.
      const token = store.data.jellyfin?.token;
      if (!(await accessLost())) return res.status(503).json({ error: 'Jellyfin hat die Anfrage abgelehnt. Versuch es gleich noch einmal.' });
      if (store.data.jellyfin?.token !== token) return res.status(503).json({ error: 'Die Anmeldung hat gerade gewechselt. Versuch es noch einmal.' });
      // verwerfen, damit die App wieder das Anmeldeformular zeigt
      store.data.jellyfin = null;
      store.save();
      return res.status(401).json({ error: 'Jellyfin hat die Anmeldung abgelehnt. Bitte neu verbinden.' });
    }

    res.status(upstream.status);
    // Titellisten bekommen ihre Gastkünstler, bevor sie weitergehen
    if (upstream.ok && upstream.headers.get('content-type')?.includes('application/json')) {
      try {
        const data = credits.enrichAll(await upstream.json());
        // Frisch von Jellyfin und nirgends gemerkt: Am Handy (native/node/express.js) muss nichts kopiert werden
        res.locals.fresh = true;
        return res.json(data);
      } catch {
        return abort.signal.aborted ? undefined : res.status(502).json({ error: 'Jellyfin antwortet unverständlich.' });
      }
    }
    for (const name of PASS_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) res.set(name, value);
    }
    if (pathname.includes('/Images/')) res.set('Cache-Control', 'private, max-age=604800');
    if (!upstream.body) return res.end();
    Readable.fromWeb(upstream.body)
      .on('error', () => res.destroy())
      .pipe(res);
  });

  let artistCache = null;
  async function libraryArtists() {
    if (!store.data.jellyfin) return [];
    if (artistCache && Date.now() - artistCache.at < 10 * 60 * 1000) return artistCache.list;
    const query = new URLSearchParams({ userId: store.data.jellyfin.userId, limit: '20000', enableUserData: 'false' });
    const upstream = await fetch(`${base()}/Artists/AlbumArtists?${query}`, { headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(30000) });
    if (!upstream.ok) throw new Error(`Jellyfin meldet Fehler ${upstream.status}.`);
    const list = (await upstream.json()).Items.map((item) => ({ id: item.Id, name: item.Name, hasImage: Boolean(item.ImageTags?.Primary) }));
    artistCache = { at: Date.now(), list };
    return list;
  }

  // Für Hintergrundarbeiten: liest als der verbundene Benutzer, liefert null, solange keiner verbunden ist
  async function library(pathname, params) {
    if (!store.data.jellyfin) return null;
    const query = new URLSearchParams({ userId: store.data.jellyfin.userId, ...params });
    const upstream = await fetch(`${base()}/${pathname}?${query}`, { headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(60000) });
    if (!upstream.ok) throw new Error(`Jellyfin meldet Fehler ${upstream.status}.`);
    return upstream.json();
  }

  // Für den Spotify-Abgleich (spotifyMirror.js): Bibliothek als Liste und Playlists anlegen, lesen und ändern
  const playlists = {
    ready: () => Boolean(store.data.jellyfin),
    tracks: libraryTracks,
    all: async () => (await jellyfin(`/Items?userId=${store.data.jellyfin.userId}&includeItemTypes=Playlist&recursive=true`, 'GET', null, 30000))?.Items || [],
    create: async (name, ids) => {
      const id = (await jellyfin('/Playlists', 'POST', { Name: name, Ids: ids, UserId: store.data.jellyfin.userId, MediaType: 'Audio', IsPublic: false }, 30000))?.Id;
      noteCreated(id);
      return id;
    },
    items: async (id) => (await jellyfin(`/Playlists/${id}/Items?userId=${store.data.jellyfin.userId}&limit=10000&enableImages=false&enableUserData=false`, 'GET', null, 60000))?.Items || [],
    add: (id, ids) => jellyfin(`/Playlists/${id}/Items?ids=${ids.join(',')}&userId=${store.data.jellyfin.userId}`, 'POST', null, 60000),
    remove: (id, entryIds) => jellyfin(`/Playlists/${id}/Items?entryIds=${entryIds.join(',')}`, 'DELETE', null, 60000),
  };

  return { router, libraryArtists, library, social, syncPlaylistCovers, playlists };
}
