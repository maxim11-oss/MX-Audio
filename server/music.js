import crypto from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import { Readable } from 'node:stream';
import express from 'express';

// Nur was der Player braucht, wird an Jellyfin durchgereicht
const ALLOWED = new RegExp(
  '^/(' +
    [
      'Items',
      'Items/Latest',
      'Items/[0-9a-f]{32}',
      'Items/[0-9a-f]{32}/Images/[A-Za-z]+',
      'Artists/AlbumArtists',
      'Artists/[0-9a-f]{32}/Similar',
      'UserItems/Resume',
      'Playlists/[0-9a-f]{32}/Items',
      'Items/[0-9a-f]{32}/InstantMix',
      'Audio/[0-9a-f]{32}/stream',
      'Audio/[0-9a-f]{32}/Lyrics',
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

export function createMusic(store, defaultUrl, credits) {
  // Die Adresse des Jellyfin-Servers gibt man beim Verbinden an; bis dahin gilt der Vorschlag
  const base = () => store.data.server || defaultUrl;

  if (!store.data.deviceId) {
    store.data.deviceId = crypto.randomUUID();
    store.save();
  }

  function authHeader() {
    const token = store.data.jellyfin?.token;
    return (
      `MediaBrowser Client="Musikapp", Device="PC", DeviceId="${store.data.deviceId}", Version="1.0.0"` +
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
    } catch {
      return res.status(502).json({ error: `Jellyfin ist unter ${base()} nicht erreichbar.` });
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
  router.get('/library', requireJellyfin, async (req, res) => {
    if (req.query.fresh === '1' || !libraryList || Date.now() - libraryList.at > 2 * 60 * 1000) {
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
    try {
      res.json({ tracks: await libraryList.tracks });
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
  async function jellyfin(path, method, body) {
    const upstream = await fetch(base() + path, {
      method,
      headers: { Authorization: authHeader(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok) throw new Error(upstream.status === 403 ? 'Jellyfin erlaubt das diesem Konto nicht.' : `Jellyfin meldet Fehler ${upstream.status}.`);
    return upstream.status === 204 ? null : upstream.json().catch(() => null);
  }
  const playlistFail = (res, err) => res.status(502).json({ error: err.name === 'TimeoutError' || err.cause ? 'Jellyfin ist nicht erreichbar.' : err.message });

  router.post('/playlists', requireJellyfin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => ID.test(id)).slice(0, 500) : [];
    if (!name) return res.status(400).json({ error: 'Die Playlist braucht einen Namen.' });
    try {
      const created = await jellyfin('/Playlists', 'POST', { Name: name, Ids: ids, UserId: store.data.jellyfin.userId, MediaType: 'Audio' });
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
      res.json({ ok: true });
    } catch (err) {
      playlistFail(res, err);
    }
  });

  // Songtext: zuerst der aus Jellyfin, sonst direkt bei LrcLib nachgeschlagen. Antwort in Jellyfins Form.
  const lyricsCache = new Map();
  async function lrclib(path, params) {
    const upstream = await fetch(`https://lrclib.net/api/${path}?${new URLSearchParams(params)}`, {
      headers: { 'User-Agent': 'Musikapp (Heimnetz)' },
      signal: AbortSignal.timeout(8000),
    });
    return upstream.ok ? upstream.json() : null;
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
  async function findLyrics(id) {
    const own = await jellyfin(`/Audio/${id}/Lyrics`, 'GET').catch(() => null);
    const timed = (lines) => lines.length > 0 && lines.every((line) => line.Start != null);
    // Ein Text ohne Zeiten läuft nicht mit – dann weitersuchen und ihn nur behalten, wenn sich nichts Besseres findet
    let plain = [];
    if (own?.Lyrics?.length) {
      if (timed(own.Lyrics)) return own.Lyrics;
      plain = own.Lyrics;
    }
    const item = await jellyfin(`/Items/${id}?userId=${store.data.jellyfin.userId}`, 'GET').catch(() => null);
    const artist = item?.Artists?.[0] || item?.AlbumArtist || '';
    const seconds = Math.round((item?.RunTimeTicks || 0) / 1e7);
    if (!item?.Name || !artist) return plain;
    const exact = await lrclib('get', { track_name: item.Name, artist_name: artist, album_name: item.Album || '', duration: seconds }).catch(() => null);
    if (exact && !exact.instrumental) {
      const lines = fromLrc(exact);
      if (timed(lines)) return lines;
      if (!plain.length) plain = lines;
    }
    // Ohne Album und mit etwas Spielraum bei der Länge: andere Ausgaben desselben Titels
    const candidates = ((await lrclib('search', { track_name: item.Name, artist_name: artist }).catch(() => null)) || [])
      .filter((entry) => !entry.instrumental && Math.abs((entry.duration || 0) - seconds) <= 3)
      .sort((a, b) => Boolean(b.syncedLyrics) - Boolean(a.syncedLyrics) || Math.abs(a.duration - seconds) - Math.abs(b.duration - seconds));
    const other = fromLrc(candidates[0]);
    return timed(other) || !plain.length ? other : plain;
  }
  router.get('/lyrics/:id', requireJellyfin, async (req, res) => {
    const { id } = req.params;
    if (!ID.test(id)) return res.status(400).json({ error: 'Ungültiger Eintrag.' });
    try {
      if (!lyricsCache.has(id)) {
        if (lyricsCache.size >= 400) lyricsCache.delete(lyricsCache.keys().next().value);
        lyricsCache.set(id, await findLyrics(id));
      }
      res.json({ Lyrics: lyricsCache.get(id) });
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
      await fetch(base() + path, {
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
    } catch {
      // Eine verlorene Meldung darf die Wiedergabe nicht stören
    }
    res.json({ ok: true });
  });

  // ── Hörstatistik aus dem Jellyfin-Plugin "Playback Reporting" ──
  const RANGES = { 30: 30, 90: 90, 365: 365, all: null };
  // Kurz angespielte Titel zählen nicht; kaputte Längen im Protokoll werden auf 10 Minuten begrenzt
  const SECONDS = '(CASE WHEN PlayDuration > 600 THEN 600 ELSE PlayDuration END)';
  const statsCache = new Map();

  async function usage(sql) {
    const upstream = await fetch(`${base()}/user_usage_stats/submit_custom_query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader() },
      body: JSON.stringify({ CustomQueryString: sql, ReplaceUserId: false }),
      signal: AbortSignal.timeout(20000),
    });
    if (!upstream.ok) {
      const error = new Error(upstream.status === 404 ? 'In Jellyfin fehlt das Plugin „Playback Reporting“.' : upstream.status === 403 ? 'Die Statistik braucht ein Jellyfin-Konto mit Administratorrechten.' : `Jellyfin meldet Fehler ${upstream.status}.`);
      throw error;
    }
    return (await upstream.json()).results || [];
  }

  async function itemsById(ids) {
    const found = new Map();
    for (let i = 0; i < ids.length; i += 150) {
      const query = new URLSearchParams({ userId: store.data.jellyfin.userId, ids: ids.slice(i, i + 150).join(','), limit: '150' });
      const upstream = await fetch(`${base()}/Items?${query}`, { headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(20000) });
      if (!upstream.ok) continue;
      for (const item of (await upstream.json()).Items) found.set(item.Id, item);
    }
    return found;
  }

  router.get('/stats', requireJellyfin, async (req, res) => {
    const range = Object.hasOwn(RANGES, req.query.range) ? req.query.range : '30';
    const days = RANGES[range];
    const userId = store.data.jellyfin.userId;
    if (!/^[0-9a-f]{32}$/.test(userId)) return res.status(500).json({ error: 'Unerwartete Benutzerkennung.' });
    const key = `${userId}:${range}`;
    const cached = statsCache.get(key);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) return res.json(cached.data);

    const where = `FROM PlaybackActivity WHERE ItemType = 'Audio' AND UserId = '${userId}' AND PlayDuration >= 20` + (days ? ` AND DateCreated >= datetime('now', 'localtime', 'start of day', '-${days - 1} days')` : '');
    try {
      const [totals, perDay, heat, top] = await Promise.all([
        usage(`SELECT COUNT(*), SUM(${SECONDS}), COUNT(DISTINCT ItemId), COUNT(DISTINCT date(DateCreated)), MIN(date(DateCreated)) ${where}`),
        usage(`SELECT date(DateCreated), COUNT(*), SUM(${SECONDS}) ${where} GROUP BY 1 ORDER BY 1`),
        usage(`SELECT strftime('%w', DateCreated), strftime('%H', DateCreated), SUM(${SECONDS}) ${where} GROUP BY 1, 2`),
        usage(`SELECT ItemId, COUNT(*), SUM(${SECONDS}) ${where} GROUP BY 1 ORDER BY 2 DESC LIMIT 600`),
      ]);

      const items = await itemsById(top.map((row) => row[0]));
      const tracks = [];
      const artists = new Map();
      const albums = new Map();
      for (const [id, plays, seconds] of top) {
        const item = items.get(id);
        if (!item) continue; // inzwischen aus der Bibliothek gelöscht
        const count = Number(plays);
        // Pro Titel zählt höchstens seine echte Länge je Wiedergabe
        const length = item.RunTimeTicks ? item.RunTimeTicks / 1e7 : 600;
        const time = Math.min(Number(seconds), count * length);
        if (tracks.length < 60) tracks.push({ item: credits.enrich(item), plays: count });
        // Dem Künstler des Titels zugerechnet, wie es auch Last.fm tut
        const artist = item.ArtistItems?.[0] || item.AlbumArtists?.[0];
        if (artist) {
          const entry = artists.get(artist.Id) || { id: artist.Id, name: artist.Name, plays: 0, seconds: 0 };
          entry.plays += count;
          entry.seconds += time;
          artists.set(artist.Id, entry);
        }
        if (item.AlbumId) {
          const entry = albums.get(item.AlbumId) || { id: item.AlbumId, name: item.Album, artist: item.AlbumArtist || '', hasImage: Boolean(item.AlbumPrimaryImageTag), plays: 0, seconds: 0 };
          entry.plays += count;
          entry.seconds += time;
          albums.set(item.AlbumId, entry);
        }
      }
      const topArtists = [...artists.values()].sort((a, b) => b.plays - a.plays).slice(0, 40);
      const artistItems = await itemsById(topArtists.map((a) => a.id));
      for (const artist of topArtists) artist.hasImage = Boolean(artistItems.get(artist.id)?.ImageTags?.Primary);

      const row = totals[0] || [];
      const data = {
        range,
        days,
        plays: Number(row[0] || 0),
        seconds: Number(row[1] || 0),
        tracks: Number(row[2] || 0),
        activeDays: Number(row[3] || 0),
        since: row[4] || null,
        perDay: perDay.map(([date, plays, seconds]) => ({ date, plays: Number(plays), seconds: Number(seconds) })),
        heat: heat.map(([weekday, hour, seconds]) => ({ weekday: Number(weekday), hour: Number(hour), seconds: Number(seconds) })),
        topTracks: tracks,
        topArtists,
        topAlbums: [...albums.values()].sort((a, b) => b.plays - a.plays).slice(0, 40),
      };
      statsCache.set(key, { at: Date.now(), data });
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err.name === 'TimeoutError' || err.cause ? 'Jellyfin ist nicht erreichbar.' : err.message });
    }
  });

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
      // Der gespeicherte Zugang gilt nicht mehr (etwa nach einer Wiederherstellung von Jellyfin):
      // verwerfen, damit die App wieder das Anmeldeformular zeigt
      store.data.jellyfin = null;
      store.save();
      return res.status(401).json({ error: 'Jellyfin hat die Anmeldung abgelehnt. Bitte neu verbinden.' });
    }

    res.status(upstream.status);
    // Titellisten bekommen ihre Gastkünstler, bevor sie weitergehen
    if (upstream.ok && upstream.headers.get('content-type')?.includes('application/json')) {
      try {
        return res.json(credits.enrichAll(await upstream.json()));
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

  return { router, libraryArtists, library };
}
