import express from 'express';
import { createSweep } from '../social/sweep.js';

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Musik anfragen: die App reicht Wünsche an Lidarr weiter, das sie sucht und herunterlädt.
// Adresse und Schlüssel trägt man in der App ein; eine .env liefert nur die Voreinstellung. Ohne eigenen
// Eintrag fragt die App über den Vergleichsdienst am Jellyfin-Server (social), wenn Lidarr dort für alle
// Konten eingetragen ist.
export function createRequests(store, preset, social) {
  let { url, apiKey } = store.data.lidarr || preset;
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Ob der Vergleichsdienst Lidarr für alle anbietet; die Antwort gilt eine Minute
  let shared = null; // { at, on }
  async function sharedLidarr() {
    if (!social) return false;
    if (shared && Date.now() - shared.at < 60 * 1000) return shared.on;
    let on = false;
    try {
      on = Boolean((await social.call('/lidarr'))?.configured);
    } catch {
      // Kein Dienst oder dort kein Lidarr
    }
    if (shared && shared.on !== on) defaults = null;
    shared = { at: Date.now(), on };
    return on;
  }

  async function lidarr(path, { method = 'GET', body, timeout = 20000 } = {}) {
    if (!apiKey) {
      const data = await social?.call(`/lidarr/${path}`, { method, body, timeout });
      if (data === null || data === undefined) throw new Error('Lidarr ist nicht eingerichtet.');
      return data;
    }
    const response = await fetch(`${url}/api/v1/${path}`, {
      method,
      headers: { 'X-Api-Key': apiKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Lidarr antwortet bei manchen Fehlern mit Text statt JSON
    }
    if (!response.ok) {
      // Lidarr erklärt Ablehnungen selbst – diese Erklärung geht bis zur Oberfläche durch
      const reason = Array.isArray(data) ? data.map((e) => e.errorMessage).filter(Boolean).join(' ') : data?.message;
      const error = new Error(reason || `Lidarr meldet Fehler ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  const fail = (res, err) => {
    const unreachable = err.name === 'TimeoutError' || err.cause;
    res.status(502).json({ error: unreachable ? 'Lidarr antwortet nicht.' : err.message });
  };

  // Ordner und Profile, mit denen neue Künstler angelegt werden: so, wie die meisten vorhandenen eingestellt sind
  let defaults = null;
  async function loadDefaults() {
    if (defaults && Date.now() - defaults.at < 5 * 60 * 1000) return defaults;
    const [folders, quality, metadata, artists] = await Promise.all([
      lidarr('rootfolder'),
      lidarr('qualityprofile'),
      lidarr('metadataprofile'),
      lidarr('artist'),
    ]);
    const mostUsed = (key, fallback) => {
      const counts = new Map();
      for (const artist of artists) counts.set(artist[key], (counts.get(artist[key]) || 0) + 1);
      return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
    };
    defaults = {
      at: Date.now(),
      rootFolderPath: folders[0]?.path || null,
      qualityProfileId: mostUsed('qualityProfileId', quality[0]?.id),
      metadataProfileId: mostUsed('metadataProfileId', metadata[0]?.id),
      artists: new Map(artists.map((artist) => [artist.foreignArtistId, artist])),
    };
    return defaults;
  }

  const image = (images, ...types) => {
    for (const type of types) {
      const hit = (images || []).find((img) => img.coverType === type);
      if (hit) return hit.remoteUrl || hit.url || null;
    }
    return null;
  };

  router.post('/connect', async (req, res) => {
    let address = String(req.body?.url || '').trim().replace(/\/+$/, '');
    const key = String(req.body?.apiKey || '').trim();
    if (address && !/^https?:\/\//i.test(address)) address = 'http://' + address;
    if (!address || !URL.canParse(address)) return res.status(400).json({ error: 'Die Adresse fehlt oder ist ungültig, etwa http://192.168.1.60:8686.' });
    if (!/^[0-9a-f]{32}$/i.test(key)) return res.status(400).json({ error: 'Der API-Schlüssel besteht aus 32 Zeichen (Ziffern und a–f).' });
    // Erst prüfen, dann merken: mit falschen Angaben bliebe der Reiter sonst kaputt stehen
    try {
      const probe = await fetch(`${address}/api/v1/system/status`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(10000) });
      if (probe.status === 401) return res.status(401).json({ error: 'Lidarr lehnt den API-Schlüssel ab.' });
      if (!probe.ok) return res.status(502).json({ error: `Unter dieser Adresse antwortet kein Lidarr (Fehler ${probe.status}).` });
    } catch {
      return res.status(502).json({ error: `Lidarr ist unter ${address} nicht erreichbar.` });
    }
    url = address;
    apiKey = key;
    defaults = null;
    store.data.lidarr = { url, apiKey };
    store.save();
    res.json({ configured: true });
  });

  router.post('/disconnect', (req, res) => {
    apiKey = '';
    defaults = null;
    store.data.lidarr = { url, apiKey: '' };
    store.save();
    res.json({ configured: false });
  });

  // shared: Lidarr kommt über den Server und lässt sich in der App nicht trennen
  router.get('/status', async (req, res) => {
    const viaServer = !apiKey && (await sharedLidarr());
    if (!apiKey && !viaServer) return res.json({ configured: false, url });
    try {
      const d = await loadDefaults();
      res.json({ configured: true, shared: viaServer, ready: Boolean(d.rootFolderPath && d.qualityProfileId && d.metadataProfileId) });
    } catch (err) {
      res.json({ configured: true, shared: viaServer, ready: false, error: err.cause || err.name === 'TimeoutError' ? 'Lidarr antwortet nicht.' : err.message });
    }
  });

  // Das Album zu einem Titel, den es in der Bibliothek nicht gibt (Statistik → Titel antippen): Cover, Jahr und
  // Titelliste aus der öffentlichen Suche von Apple Music. Geht auch ohne Lidarr; angefragt wird über /track.
  router.get('/lookup', async (req, res) => {
    const artist = firstArtist(req.query.artist);
    const title = bare(req.query.title);
    const albumName = bare(req.query.album);
    if (!artist || (!title && !albumName)) return res.status(400).json({ error: 'Künstler und Titel fehlen.' });
    const itunes = async (params) => {
      const r = await fetch(`https://itunes.apple.com/${params.id ? 'lookup' : 'search'}?${new URLSearchParams({ country: 'DE', ...params })}`, { signal: AbortSignal.timeout(8000) });
      return r.ok ? (await r.json()).results || [] : [];
    };
    try {
      let collection = null;
      if (title) {
        const songs = await itunes({ term: `${artist} ${title}`, entity: 'song', limit: '15' });
        collection = songs.find((s) => plain(s.artistName).includes(plain(artist)) && plain(s.trackName).startsWith(plain(title)))?.collectionId;
      }
      if (!collection && albumName) {
        const albums = await itunes({ term: `${artist} ${albumName}`, entity: 'album', limit: '10' });
        collection = albums.find((a) => plain(a.artistName).includes(plain(artist)) && plain(a.collectionName).startsWith(plain(albumName)))?.collectionId;
      }
      if (!collection) return res.json({ found: false });
      const [head, ...songs] = await itunes({ id: String(collection), entity: 'song' });
      res.json({
        found: true,
        album: bare(head.collectionName),
        artist: head.artistName,
        year: head.releaseDate ? head.releaseDate.slice(0, 4) : '',
        cover: head.artworkUrl100 ? head.artworkUrl100.replace(/\/\d+x\d+bb/, '/1000x1000bb') : null,
        tracks: songs.filter((s) => s.wrapperType === 'track').map((s) => ({ no: s.trackNumber, disc: s.discNumber, name: s.trackName, ms: s.trackTimeMillis || 0 })),
      });
    } catch {
      res.status(502).json({ error: 'Die Suche bei Apple Music antwortet nicht.' });
    }
  });

  router.use(async (req, res, next) => {
    if (apiKey || (await sharedLidarr())) return next();
    res.status(409).json({ error: 'Lidarr ist nicht eingerichtet.' });
  });

  router.get('/search', async (req, res) => {
    const term = String(req.query.q || '').trim();
    if (term.length < 2) return res.json({ artists: [], albums: [] });
    try {
      const [results, d] = await Promise.all([lidarr(`search?term=${encodeURIComponent(term)}`, { timeout: 30000 }), loadDefaults()]);
      const artists = [];
      const albums = [];
      for (const result of results) {
        if (result.artist) {
          const a = result.artist;
          artists.push({
            id: a.foreignArtistId,
            name: a.artistName,
            note: a.disambiguation || a.artistType || '',
            image: image(a.images, 'poster', 'fanart', 'banner'),
            inLibrary: d.artists.has(a.foreignArtistId),
          });
        } else if (result.album) {
          const b = result.album;
          albums.push({
            id: b.foreignAlbumId,
            title: b.title,
            artist: b.artist?.artistName || '',
            type: b.albumType || '',
            year: b.releaseDate ? b.releaseDate.slice(0, 4) : '',
            image: b.remoteCover || image(b.images, 'cover', 'disc'),
            // Vorhanden heißt hier: Lidarr kennt das Album schon und beobachtet es
            inLibrary: Boolean(b.id && b.monitored),
          });
        }
      }
      const rank = (album) => ({ Album: 0, EP: 1, Single: 2 })[album.type] ?? 3;
      albums.sort((a, b) => rank(a) - rank(b));
      res.json({ artists: artists.slice(0, 6), albums: albums.slice(0, 18) });
    } catch (err) {
      fail(res, err);
    }
  });

  // Ein Album anfragen: beobachten und suchen lassen. Liefert den Titel; null, wenn Lidarr es nicht (mehr) findet.
  async function requestAlbum(id) {
    const d = await loadDefaults();
    // Kennt Lidarr das Album schon (weil der Künstler angelegt ist), reicht beobachten und suchen
    const known = await lidarr(`album?foreignAlbumId=${id}`);
    if (known.length) {
      const albumIds = known.map((album) => album.id);
      await lidarr('album/monitor', { method: 'PUT', body: { albumIds, monitored: true } });
      await lidarr('command', { method: 'POST', body: { name: 'AlbumSearch', albumIds } });
      return known[0].title;
    }
    const [found] = await lidarr(`album/lookup?term=${encodeURIComponent(`lidarr:${id}`)}`, { timeout: 30000 });
    if (!found) return null;
    await addAlbum(found, d);
    return found.title;
  }

  router.post('/album', async (req, res) => {
    const id = String(req.body?.id || '');
    if (!MBID.test(id)) return res.status(400).json({ error: 'Ungültiges Album.' });
    try {
      const title = await requestAlbum(id);
      if (!title) return res.status(404).json({ error: 'Lidarr findet dieses Album nicht mehr.' });
      res.json({ ok: true, title });
    } catch (err) {
      fail(res, err);
    }
  });

  // Ein fehlender Titel (etwa aus einer importierten Playlist): das Album dazu finden und anfragen.
  // Ohne bekanntes Album schlägt die öffentliche Suche von Apple Music nach, auf welchem Album der Titel ist.
  // Jedes Album nur einmal je Lauf der App; die Antwort sagt, was angefragt wurde oder warum nicht.
  const asked = new Map();
  const firstArtist = (text) => String(text || '').split(/\s*[,;/]\s*|\s+(?:feat\.?|ft\.?|x)\s+|\s+&\s+/i)[0].trim();
  const bare = (text) => String(text || '').replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+(single|ep)$/i, '').trim();
  async function albumOfTrack(artist, title) {
    try {
      const url = `https://itunes.apple.com/search?${new URLSearchParams({ term: `${artist} ${bare(title)}`, entity: 'song', limit: '10', country: 'DE' })}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const songs = (await res.json()).results || [];
      const hit = songs.find((s) => plain(s.artistName).includes(plain(artist)) && plain(s.trackName).startsWith(plain(bare(title))));
      return hit ? bare(hit.collectionName) : null;
    } catch {
      return null;
    }
  }
  async function requestTrack(input) {
    const artist = firstArtist(input?.artist);
    const title = String(input?.title || '').trim();
    if (!artist || !title) throw Object.assign(new Error('Künstler und Titel fehlen.'), { status: 400 });
    const album = bare(input?.album) || (await albumOfTrack(artist, title)) || bare(title);
    const key = `${plain(artist)}|${plain(album)}`;
    if (asked.has(key)) return { ...asked.get(key), again: true };
    const results = await lidarr(`search?term=${encodeURIComponent(`${artist} ${album}`)}`, { timeout: 30000 });
    const albums = results.map((r) => r.album).filter((b) => b && plain(b.artist?.artistName) === plain(artist));
    const pick = albums.find((b) => plain(b.title) === plain(album)) || albums.find((b) => plain(b.title).startsWith(plain(album)) || plain(album).startsWith(plain(b.title)));
    let answer;
    if (!pick) answer = { ok: false, album, reason: 'Lidarr kennt das Album nicht' };
    else {
      const done = await requestAlbum(pick.foreignAlbumId);
      answer = done ? { ok: true, album: done } : { ok: false, album, reason: 'Lidarr findet das Album nicht mehr' };
    }
    asked.set(key, answer);
    return answer;
  }
  router.post('/track', async (req, res) => {
    try {
      res.json(await requestTrack(req.body));
    } catch (err) {
      if (err.status === 400) return res.status(400).json({ error: err.message });
      fail(res, err);
    }
  });

  // Ein Album samt Künstler neu bei Lidarr anlegen, ohne gleich alles vom Künstler zu beobachten
  async function addAlbum(found, d) {
    await lidarr('album', {
      method: 'POST',
      timeout: 60000,
      body: {
        ...found,
        monitored: true,
        addOptions: { searchForNewAlbum: true },
        artist: {
          ...found.artist,
          qualityProfileId: d.qualityProfileId,
          metadataProfileId: d.metadataProfileId,
          rootFolderPath: d.rootFolderPath,
          monitored: true,
          // Nur das gewünschte Album, nicht gleich alles vom Künstler
          monitorNewItems: 'none',
          addOptions: { monitor: 'none', searchForMissingAlbums: false },
        },
      },
    });
    defaults = null;
  }

  router.post('/artist', async (req, res) => {
    const id = String(req.body?.id || '');
    if (!MBID.test(id)) return res.status(400).json({ error: 'Ungültiger Künstler.' });
    try {
      const d = await loadDefaults();
      if (d.artists.has(id)) return res.status(409).json({ error: 'Dieser Künstler ist schon in Lidarr.' });
      const [found] = await lidarr(`artist/lookup?term=${encodeURIComponent(`lidarr:${id}`)}`, { timeout: 30000 });
      if (!found) return res.status(404).json({ error: 'Lidarr findet diesen Künstler nicht mehr.' });
      await lidarr('artist', {
        method: 'POST',
        timeout: 60000,
        body: {
          ...found,
          qualityProfileId: d.qualityProfileId,
          metadataProfileId: d.metadataProfileId,
          rootFolderPath: d.rootFolderPath,
          monitored: true,
          monitorNewItems: 'all',
          addOptions: { monitor: 'all', searchForMissingAlbums: true },
        },
      });
      defaults = null;
      res.json({ ok: true, name: found.artistName });
    } catch (err) {
      fail(res, err);
    }
  });

  // Für die Künstlerseite: Alben, die Lidarr von diesem Künstler kennt, zu denen aber keine Datei da ist
  const plain = (name) => String(name || '').toLowerCase().replace(/[\s\p{P}]+/gu, '');
  router.get('/missing', async (req, res) => {
    const name = plain(req.query.artist);
    if (!name) return res.json({ albums: [] });
    try {
      const d = await loadDefaults();
      // Der Ordner trägt den Namen aus der Bibliothek, auch wenn MusicBrainz den Künstler anders führt (Ye / Kanye West)
      const artist = [...d.artists.values()].find((a) => plain(a.artistName) === name || plain(a.path?.split('/').pop()) === name);
      if (!artist) return res.json({ albums: [] });
      const albums = (await lidarr(`album?artistId=${artist.id}`, { timeout: 60000 }))
        .filter((album) => !album.statistics?.trackFileCount)
        .map((album) => ({
          id: album.foreignAlbumId,
          title: album.title,
          type: album.albumType || '',
          year: album.releaseDate ? album.releaseDate.slice(0, 4) : '',
          image: image(album.images, 'cover', 'disc'),
          // Beobachtet heißt: schon angefragt, Lidarr sucht noch
          requested: Boolean(album.monitored),
        }));
      const rank = (album) => ({ Album: 0, EP: 1, Single: 2 })[album.type] ?? 3;
      albums.sort((a, b) => rank(a) - rank(b) || b.year.localeCompare(a.year));
      res.json({ albums: albums.slice(0, 40) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/queue', async (req, res) => {
    try {
      const queue = await lidarr('queue?pageSize=40&includeArtist=true&includeAlbum=true&sortKey=timeleft&sortDirection=ascending');
      res.json({
        total: queue.totalRecords,
        items: queue.records.map((item) => ({
          id: item.id,
          title: item.album?.title || item.title,
          artist: item.artist?.artistName || '',
          progress: item.size > 0 ? 1 - item.sizeleft / item.size : 0,
          state: item.trackedDownloadState || item.status,
          problem: item.trackedDownloadStatus === 'warning' || item.trackedDownloadStatus === 'error' ? item.statusMessages?.[0]?.title || item.errorMessage || 'Lidarr meldet ein Problem' : null,
          timeleft: item.timeleft || null,
        })),
      });
    } catch (err) {
      fail(res, err);
    }
  });

  // Über den Server räumt der Vergleichsdienst selbst auf
  const sweepQueue = createSweep(lidarr);
  async function sweep() {
    if (apiKey) await sweepQueue();
  }

  function start() {
    setInterval(sweep, 10 * 60 * 1000).unref?.();
  }

  // Für den Spotify-Abgleich: ob Lidarr bereitsteht, und fehlende Titel anfragen
  const ready = async () => Boolean(apiKey) || (await sharedLidarr());

  return { router, start, ready, requestTrack };
}
