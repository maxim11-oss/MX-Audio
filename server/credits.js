import fs from 'node:fs';
import path from 'node:path';
import { fold } from './fold.js';
import { matchTracks, trackSeconds } from './match.js';

const MUSICBRAINZ = 'https://musicbrainz.org/ws/2';
// Nach MusicBrainz-Regel: Programmname/Version mit Kontaktangabe (hier die Projektseite, keine E-Mail)
// Version: am Handy beim Bauen eingesetzt (Vite, __MX_VERSION__), am PC von main.js (MX_VERSION), sonst "dev".
// Nicht aus package.json lesen: die Datei liegt nicht neben dem Server im Paket.
// Erst beim Anfragen gelesen, weil main.js die Umgebung erst nach den Importen setzt.
export const userAgent = () => {
  const version = typeof __MX_VERSION__ !== 'undefined' ? __MX_VERSION__ : (typeof process !== 'undefined' && process.env?.MX_VERSION) || 'dev';
  return `MX-Audio/${version} ( https://github.com/maxim11-oss/MX-Audio )`;
};
// Höchstens eine Anfrage pro Sekunde (1100 ms Abstand), bei 503 gilt Retry-After
const MIN_GAP = 1100;
const RETRY_DEFAULT = 5000;
const RETRY_MAX = 120 * 1000;
// Alben ohne Treffer oder ohne Besetzung kommen nach 14, dann nach 60 Tagen noch einmal dran
const RECHECK_DAYS = [14, 60];
const DAY = 24 * 60 * 60 * 1000;
// In der Android-App läuft dieser Teil im UI-Thread der WebView (Browser-Kontext); am PC unter Node nicht
const inBrowser = typeof window !== 'undefined';
const SAVE_EVERY = 30 * 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const FEAT = /\s+(?:feat\.?|ft\.?|featuring)\s+/i;
const FEAT_IN_TITLE = /[([]\s*(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)/i;
// "A, B & C" in einzelne Namen; "Tyler, The Creator" bleibt ganz
const several = (text) =>
  String(text || '')
    .split(/\s*,\s*(?!the\b)|\s+&\s+/i)
    .map((name) => name.trim())
    .filter(Boolean);

// Die Ausgabe eines Albums bei MusicBrainz, null ohne Treffer: mit der Release-Id aus Jellyfin
// (ProviderIds.MusicBrainzAlbum); ohne sie, oder wenn MusicBrainz sie nicht (mehr) kennt, mit der Textsuche.
// inc: welche Angaben mitkommen
export async function fetchRelease({ musicbrainz, findRelease }, { mbid, album, artist, count }, inc) {
  const load = (id) => musicbrainz(`release/${id}?inc=${inc}&fmt=json`);
  if (mbid) {
    try {
      return await load(mbid);
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
    }
  }
  const id = await findRelease(album, artist, count);
  return id ? load(id) : null;
}

// Gastkünstler stehen in den Dateien selten als eigene Künstler. Die App ergänzt sie beim Durchreichen:
// aus Zusätzen wie "(feat. X)" und aus den Besetzungsangaben von MusicBrainz, die er nach und nach
// für jedes Album der Bibliothek holt und in data/credits.json ablegt.
export function createCredits(dataDir, { fetchImpl = null, now = Date.now, wait = sleep } = {}) {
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
  // Die Datei wächst mit jedem Album (bei 1.800 Alben knapp 1 MB) und wird immer ganz geschrieben: gebündelt statt nach
  // jedem Album. In der App 5 s nach dem letzten Album einer Portion; am PC läuft das Auffüllen ohne Pause durch, dort
  // höchstens alle 30 s und einmal am Ende (fill). Endet die App dazwischen, fragt sie diese Alben eben noch einmal.
  let saveTimer = null;
  const saveNow = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      save();
    } catch (err) {
      console.error(`Besetzungen nicht gespeichert: ${err.message}`);
    }
  };
  const persist = () => {
    if (inBrowser) clearTimeout(saveTimer);
    else if (saveTimer) return;
    saveTimer = setTimeout(saveNow, inBrowser ? 5000 : SAVE_EVERY);
    saveTimer.unref?.();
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

  // MusicBrainz erlaubt eine Anfrage pro Sekunde. Alle Aufrufe stehen in einer Warteschlange (Promise-Kette): Auch bei
  // gleichzeitigen Aufrufen liegen zwischen zwei Anfragen mindestens MIN_GAP ms.
  let nextAt = 0;
  let queue = Promise.resolve();
  const retryAfter = (header) => {
    let ms = Number.NaN;
    if (header != null && header !== '') {
      ms = /^\d+$/.test(String(header).trim()) ? Number(header) * 1000 : Date.parse(header) - now();
    }
    if (!Number.isFinite(ms)) ms = RETRY_DEFAULT;
    return Math.min(Math.max(ms, MIN_GAP), RETRY_MAX);
  };
  async function request(pathname, retried) {
    const gap = nextAt - now();
    if (gap > 0) await wait(gap);
    nextAt = now() + MIN_GAP;
    const response = await (fetchImpl || fetch)(`${MUSICBRAINZ}/${pathname}`, {
      headers: { 'User-Agent': userAgent(), Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    // 503 heißt dort: gerade zu viele Anfragen. Retry-After abwarten, einmal wiederholen
    if (response.status === 503 && !retried) {
      nextAt = now() + retryAfter(response.headers?.get?.('retry-after'));
      return request(pathname, true);
    }
    if (!response.ok) throw Object.assign(new Error(`MusicBrainz meldet Fehler ${response.status}.`), { status: response.status });
    return response.json();
  }
  function musicbrainz(pathname) {
    // Teststand (test/ui): MX_NO_MUSICBRAINZ=1 verhindert jede echte Anfrage nach außen
    if (typeof process !== 'undefined' && process.env?.MX_NO_MUSICBRAINZ) return Promise.reject(new Error('MusicBrainz ist abgeschaltet.'));
    const job = queue.then(() => request(pathname, false));
    queue = job.catch(() => {});
    return job;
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
    const release = await fetchRelease({ musicbrainz, findRelease }, { mbid: album.ProviderIds?.MusicBrainzAlbum, album: album.Name, artist: album.AlbumArtist, count: tracks.length }, 'recordings+artist-credits');
    if (release) {
      // Nur Titel, die sich über Disc/Position oder Namen und Länge sicher zuordnen lassen – eine falsch erkannte
      // Ausgabe soll keine fremden Gäste eintragen
      const matched = matchTracks(
        release,
        tracks.map((track) => ({ id: track.Id, name: track.Name, disc: track.ParentIndexNumber, pos: track.IndexNumber, seconds: trackSeconds(track.RunTimeTicks) }))
      );
      for (const [id, { entry }] of matched) {
        const names = (entry['artist-credit'] || entry.recording?.['artist-credit'] || []).map((credit) => credit.name).filter(Boolean);
        if (names.length > 1) credits[id] = names;
      }
    }
    const checks = (albums[album.Id]?.n || 0) + 1;
    albums[album.Id] = { at: Date.now(), n: checks, found: Boolean(release), tracks: credits };
    persist();
  }

  // Wann ein Album erneut gefragt wird: mit Gästen nie; sonst (kein Treffer oder keine Gäste) nach 14, dann nach 60
  // Tagen, danach alle 180 Tage
  const isDue = (have) => {
    if (!have) return true;
    if (Object.keys(have.tracks).length) return false;
    const days = RECHECK_DAYS[(have.n || 1) - 1] ?? 180;
    return Date.now() - have.at >= days * DAY;
  };

  // Geht die Bibliothek durch und holt, was noch fehlt (über die Warteschlange, also höchstens 1 Anfrage/s)
  let running = false;
  async function fill(jellyfin, heavy = (job) => job()) {
    if (running) return;
    running = true;
    try {
      // Die Liste aller Alben ist eine Vollabfrage: nie zugleich mit einer anderen (heavy.js)
      const library = await heavy(() => jellyfin('Items', { includeItemTypes: 'MusicAlbum', recursive: 'true', limit: '20000', enableUserData: 'false', fields: 'ProviderIds' }));
      if (!library) return;
      let scanned = 0;
      let done = 0;
      for (const album of library.Items) {
        // In der App: die Schleife über tausende Alben gibt dem UI-Thread zwischendurch Luft
        if (inBrowser && ++scanned % 200 === 0) await sleep(0);
        if (!isDue(albums[album.Id])) continue;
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
      if (saveTimer && !inBrowser) saveNow();
    }
  }

  // unref gibt es nur unter Node; auf dem Handy laufen die Zeitgeber in der Oberfläche
  function start(jellyfin, heavy) {
    // In der App erst 2 Minuten nach dem Start: Beim Öffnen läuft schon genug im UI-Thread. Am PC nach 80 s (vorher
    // 30 s): Die ersten 60 s gehören der Oberfläche, die beim Start ~25 Anfragen an Jellyfin schickt.
    setTimeout(() => fill(jellyfin, heavy), (inBrowser ? 120 : 80) * 1000).unref?.();
    setInterval(() => fill(jellyfin, heavy), DAY / 4).unref?.();
  }

  return { enrich, enrichAll, start, musicbrainz, findRelease, fill, isDue };
}
