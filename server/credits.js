import fs from 'node:fs';
import path from 'node:path';

const MUSICBRAINZ = 'https://musicbrainz.org/ws/2';
const DAY = 24 * 60 * 60 * 1000;
// In der Android-App läuft dieser Teil im UI-Thread der WebView (Browser-Kontext); am PC unter Node nicht
const inBrowser = typeof window !== 'undefined';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Namen und Titel vergleichbar machen: ohne Akzente, Klammerzusätze und Satzzeichen
const fold = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9а-яё$¥]+/g, '');
const bare = (title) => {
  let text = String(title || '');
  for (let before; before !== text; ) {
    before = text;
    text = text.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ');
  }
  return fold(text);
};

const FEAT = /\s+(?:feat\.?|ft\.?|featuring)\s+/i;
const FEAT_IN_TITLE = /[([]\s*(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)/i;
// "A, B & C" in einzelne Namen; "Tyler, The Creator" bleibt ganz
const several = (text) =>
  String(text || '')
    .split(/\s*,\s*(?!the\b)|\s+&\s+/i)
    .map((name) => name.trim())
    .filter(Boolean);

// Gastkünstler stehen in den Dateien selten als eigene Künstler. Die App ergänzt sie beim Durchreichen:
// aus Zusätzen wie "(feat. X)" und aus den Besetzungsangaben von MusicBrainz, die er nach und nach
// für jedes Album der Bibliothek holt und in data/credits.json ablegt.
export function createCredits(dataDir) {
  const file = path.join(dataDir, 'credits.json');
  let albums = {}; // Album-Id → { at, tracks: { Titel-Id: [Namen] } }
  try {
    albums = JSON.parse(fs.readFileSync(file, 'utf8')).albums || {};
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`${file} ist nicht lesbar und wird neu aufgebaut: ${err.message}`);
  }
  const save = () => {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ albums }));
    fs.renameSync(tmp, file);
  };
  // In der App wächst die Datei mit jedem Album; sie wird dort gebündelt statt nach jedem Album neu geschrieben
  let saveTimer = null;
  const persist = () => {
    if (!inBrowser) return save();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        save();
      } catch (err) {
        console.error(`Besetzungen nicht gespeichert: ${err.message}`);
      }
    }, 5000);
  };

  function enrich(item) {
    if (item?.Type !== 'Audio') return item;
    const names = [];
    const guests = [];
    for (const entry of item.Artists?.length ? item.Artists : item.AlbumArtist ? [item.AlbumArtist] : []) {
      const [main, ...rest] = entry.split(FEAT);
      names.push(main.trim());
      for (const part of rest) guests.push(...several(part));
    }
    if (!names.length) return item;

    const credited = albums[item.AlbumId]?.tracks?.[item.Id];
    if (credited) {
      // Der Hauptkünstler heißt bei MusicBrainz manchmal anders als in der Bibliothek (Ye / Kanye West)
      const known = credited.some((name) => names.some((have) => fold(have) === fold(name)));
      guests.unshift(...(known ? credited : credited.slice(1)));
    }
    const inTitle = FEAT_IN_TITLE.exec(item.Name || '');
    if (inTitle) guests.push(...several(inTitle[1]));

    const seen = new Set(names.map(fold));
    for (const name of guests) {
      if (seen.has(fold(name))) continue;
      seen.add(fold(name));
      names.push(name);
    }
    item.Artists = names;
    return item;
  }

  function enrichAll(data) {
    if (Array.isArray(data)) data.forEach(enrich);
    else if (Array.isArray(data?.Items)) data.Items.forEach(enrich);
    else enrich(data);
    return data;
  }

  // MusicBrainz erlaubt eine Anfrage pro Sekunde
  let last = 0;
  async function musicbrainz(pathname, attempt = 0) {
    // Teststand (test/ui): MX_NO_MUSICBRAINZ=1 verhindert jede echte Anfrage nach außen
    if (typeof process !== 'undefined' && process.env?.MX_NO_MUSICBRAINZ) throw new Error('MusicBrainz ist abgeschaltet.');
    const wait = last + 1100 - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    last = Date.now();
    const response = await fetch(`${MUSICBRAINZ}/${pathname}`, {
      headers: { 'User-Agent': 'MX-Audio/1.0 (private music player)', Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    // 503 heißt dort: gerade zu viele Anfragen, kurz warten
    if (response.status === 503 && attempt < 3) {
      last = Date.now() + 5000;
      return musicbrainz(pathname, attempt + 1);
    }
    if (!response.ok) throw new Error(`MusicBrainz meldet Fehler ${response.status}.`);
    return response.json();
  }

  const quote = (text) => `"${String(text).replace(/[\\"]/g, ' ')}"`;
  async function findRelease(album, artist, count) {
    const plain = album.replace(/\s*[([][^)\]]*[)\]]\s*$/, '').trim();
    for (const title of new Set([album, plain])) {
      if (!title) continue;
      const query = `release:${quote(title)}` + (artist ? ` AND artist:${quote(artist)}` : '');
      const found = await musicbrainz(`release?query=${encodeURIComponent(query)}&limit=10&fmt=json`);
      const hits = (found.releases || []).filter((release) => release.score >= 85);
      // Die Ausgabe mit der passendsten Titelzahl trifft am ehesten die vorhandene Fassung
      hits.sort((a, b) => Math.abs((a['track-count'] || 0) - count) - Math.abs((b['track-count'] || 0) - count) || b.score - a.score);
      if (hits.length) return hits[0].id;
    }
    return null;
  }

  async function loadAlbum(album, tracks) {
    const credits = {};
    const id = await findRelease(album.Name, album.AlbumArtist, tracks.length);
    if (id) {
      const release = await musicbrainz(`release/${id}?inc=recordings+artist-credits&fmt=json`);
      const byTitle = new Map();
      for (const medium of release.media || []) {
        for (const track of medium.tracks || []) {
          const names = (track['artist-credit'] || track.recording?.['artist-credit'] || []).map((credit) => credit.name).filter(Boolean);
          if (names.length > 1 && !byTitle.has(bare(track.title))) byTitle.set(bare(track.title), names);
        }
      }
      // Nur bei gleichem Titel – eine falsch erkannte Ausgabe soll keine fremden Gäste eintragen
      for (const track of tracks) {
        const names = byTitle.get(bare(track.Name));
        if (names) credits[track.Id] = names;
      }
    }
    albums[album.Id] = { at: Date.now(), tracks: credits };
    persist();
  }

  // Geht die Bibliothek durch und holt, was noch fehlt. Alben ohne Treffer kommen nach 30 Tagen wieder dran.
  let running = false;
  async function fill(jellyfin) {
    if (running) return;
    running = true;
    try {
      const library = await jellyfin('Items', { includeItemTypes: 'MusicAlbum', recursive: 'true', limit: '20000', enableUserData: 'false' });
      if (!library) return;
      let scanned = 0;
      let done = 0;
      for (const album of library.Items) {
        // In der App: die Schleife über tausende Alben gibt dem UI-Thread zwischendurch Luft
        if (inBrowser && ++scanned % 200 === 0) await sleep(0);
        const have = albums[album.Id];
        if (have && (Object.keys(have.tracks).length || Date.now() - have.at < 30 * DAY)) continue;
        try {
          const tracks = await jellyfin('Items', { parentId: album.Id, includeItemTypes: 'Audio', enableUserData: 'false' });
          if (!tracks) return;
          await loadAlbum(album, tracks.Items);
          // In der App kleine Portionen (8 Alben, danach 30 s Pause), damit die Oberfläche frei bleibt
          if (inBrowser && ++done % 8 === 0) await sleep(30 * 1000);
        } catch (err) {
          console.error(`Besetzung zu „${album.Name}“ nicht geladen: ${err.message}`);
        }
      }
    } catch (err) {
      console.error(`Besetzungen nicht aktualisiert: ${err.message}`);
    } finally {
      running = false;
    }
  }

  // unref gibt es nur unter Node; auf dem Handy laufen die Zeitgeber in der Oberfläche
  function start(jellyfin) {
    // In der App erst 2 Minuten nach dem Start: Beim Öffnen läuft schon genug im UI-Thread
    setTimeout(() => fill(jellyfin), (inBrowser ? 120 : 30) * 1000).unref?.();
    setInterval(() => fill(jellyfin), DAY / 4).unref?.();
  }

  return { enrich, enrichAll, start, musicbrainz, findRelease };
}
