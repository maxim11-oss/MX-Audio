import express from 'express';

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Musik anfragen: die App reicht Wünsche an Lidarr weiter, das sie sucht und herunterlädt.
// Adresse und Schlüssel trägt man in der App ein; eine .env liefert nur die Voreinstellung.
export function createRequests(store, preset) {
  let { url, apiKey } = store.data.lidarr || preset;
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  async function lidarr(path, { method = 'GET', body, timeout = 20000 } = {}) {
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

  router.get('/status', async (req, res) => {
    if (!apiKey) return res.json({ configured: false, url });
    try {
      const d = await loadDefaults();
      res.json({ configured: true, ready: Boolean(d.rootFolderPath && d.qualityProfileId && d.metadataProfileId) });
    } catch (err) {
      res.json({ configured: true, ready: false, error: err.cause || err.name === 'TimeoutError' ? 'Lidarr antwortet nicht.' : err.message });
    }
  });

  router.use((req, res, next) => {
    if (apiKey) return next();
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

  router.post('/album', async (req, res) => {
    const id = String(req.body?.id || '');
    if (!MBID.test(id)) return res.status(400).json({ error: 'Ungültiges Album.' });
    try {
      const d = await loadDefaults();
      // Kennt Lidarr das Album schon (weil der Künstler angelegt ist), reicht beobachten und suchen
      const known = await lidarr(`album?foreignAlbumId=${id}`);
      if (known.length) {
        const albumIds = known.map((album) => album.id);
        await lidarr('album/monitor', { method: 'PUT', body: { albumIds, monitored: true } });
        await lidarr('command', { method: 'POST', body: { name: 'AlbumSearch', albumIds } });
        return res.json({ ok: true, title: known[0].title });
      }
      const [found] = await lidarr(`album/lookup?term=${encodeURIComponent(`lidarr:${id}`)}`, { timeout: 30000 });
      if (!found) return res.status(404).json({ error: 'Lidarr findet dieses Album nicht mehr.' });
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
      res.json({ ok: true, title: found.title });
    } catch (err) {
      fail(res, err);
    }
  });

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

  // Gibt der Download-Dienst einen Torrent auf, meldet Lidarr das nur als Warnung und wartet für immer.
  // Was eine halbe Stunde so hängt, fliegt deshalb aus der Warteschlange, wird gesperrt und neu gesucht.
  // Downloads ohne jede Quelle bekommen sechs Stunden, weil sie sich manchmal noch fangen.
  const PATIENCE = [
    [/is reporting an error/i, 30 * 60 * 1000],
    [/stalled with no connections/i, 6 * 60 * 60 * 1000],
  ];
  const stuck = new Map(); // Warteschlangen-Id → seit wann
  async function sweep() {
    if (!apiKey) return;
    try {
      const queue = await lidarr('queue?pageSize=500&includeArtist=true&includeAlbum=true', { timeout: 120000 });
      const patience = (item) => PATIENCE.find(([pattern]) => [item.errorMessage, ...(item.statusMessages || []).map((m) => m.title)].some((text) => pattern.test(text || '')))?.[1];
      const failed = queue.records.filter(patience);
      for (const id of stuck.keys()) if (!failed.some((item) => item.id === id)) stuck.delete(id);
      for (const item of failed) {
        if (!stuck.has(item.id)) stuck.set(item.id, Date.now());
        if (Date.now() - stuck.get(item.id) < patience(item)) continue;
        await lidarr(`queue/${item.id}?removeFromClient=true&blocklist=true&skipRedownload=false`, { method: 'DELETE', timeout: 120000 });
        stuck.delete(item.id);
        console.log(`Gescheiterter Download entfernt und neu gesucht: ${item.artist?.artistName || '?'} – ${item.album?.title || item.title}`);
      }
    } catch (err) {
      console.error(`Warteschlange nicht aufgeräumt: ${err.cause || err.name === 'TimeoutError' ? 'Lidarr antwortet nicht.' : err.message}`);
    }
  }

  function start() {
    setInterval(sweep, 10 * 60 * 1000).unref?.();
  }

  return { router, start };
}
