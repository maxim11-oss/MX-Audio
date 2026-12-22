import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { pipeline } from 'node:stream';
import { defuseCover } from './mediaHead.js';

// ── Lokale Musik (nur am PC) ─────────────────────────────────
// Ordner auf dem Rechner, deren Musik MX Audio neben Jellyfin abspielt. Die Ordner stehen in musikapp.json
// (localFolders), die gelesenen Angaben je Datei in local-music.json im Datenordner: Beim nächsten Einlesen wird
// eine Datei nur neu gelesen, wenn sich Größe oder Änderungszeit geändert haben. So bleibt das Einlesen auch bei
// tausenden Titeln schnell (nur stat je Datei).
// Die Oberfläche kennt die Dateien nur über ihre Kennung (Prüfsumme des Pfads): Ausgeliefert wird nur, was beim
// Einlesen gefunden wurde, kein beliebiger Pfad.

// Was Chromium selbst abspielen kann. WMA und ALAC (Apple Lossless in .m4a) gehen dort nicht; .m4a mit AAC schon.
export const AUDIO_EXT = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.webm']);
const TYPES = { '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'audio/webm' };
// Cover neben den Dateien, in dieser Reihenfolge gesucht (klein geschrieben verglichen)
const FOLDER_IMAGES = ['cover.jpg', 'cover.png', 'folder.jpg', 'folder.png', 'front.jpg', 'front.png', 'album.jpg', 'albumart.jpg'];
const MAX_DEPTH = 12;
const RESCAN_MS = 15 * 60 * 1000;

export const idOf = (file) => crypto.createHash('sha1').update(file).digest('hex').slice(0, 24);

// Ohne Angaben in der Datei: aus dem Namen raten. Maxims Ordner heißen Albumkünstler/Album/NN. Titel.ext
// (bei mehreren CDs D-NN. Titel.ext); "Künstler - Titel.mp3" geht auch.
export function guessFromPath(file) {
  const base = path.basename(file, path.extname(file));
  const album = path.basename(path.dirname(file));
  const artist = path.basename(path.dirname(path.dirname(file)));
  const numbered = base.match(/^(?:(\d{1,2})-)?(\d{1,3})[.\s_-]+\s*(.+)$/);
  if (numbered) return { title: numbered[3].trim(), track: Number(numbered[2]), disc: numbered[1] ? Number(numbered[1]) : null, album, artist };
  const pair = base.match(/^(.+?)\s+-\s+(.+)$/);
  if (pair) return { title: pair[2].trim(), artist: pair[1].trim(), album, track: null, disc: null };
  return { title: base, artist, album, track: null, disc: null };
}

// Tags einer Datei lesen. hasPicture: Die Datei bringt selbst ein Cover mit.
async function readTags(file) {
  const { parseFile } = await import('music-metadata');
  const guess = guessFromPath(file);
  try {
    const { common, format } = await parseFile(file, { duration: false, skipCovers: false });
    const artists = (common.artists?.length ? common.artists : common.artist ? [common.artist] : []).filter(Boolean);
    return {
      title: common.title || guess.title,
      artists: artists.length ? artists : [guess.artist].filter(Boolean),
      albumArtist: common.albumartist || artists[0] || guess.artist || '',
      album: common.album || guess.album || '',
      track: common.track?.no ?? guess.track ?? null,
      disc: common.disk?.no ?? guess.disc ?? null,
      year: common.year ?? null,
      durationMs: format.duration ? Math.round(format.duration * 1000) : 0,
      hasPicture: Boolean(common.picture?.length),
      // ALAC spielt Chromium nicht: ehrlich als nicht abspielbar führen statt still zu scheitern
      playable: !/alac/i.test(format.codec || ''),
    };
  } catch {
    return { title: guess.title, artists: [guess.artist].filter(Boolean), albumArtist: guess.artist || '', album: guess.album || '', track: guess.track, disc: guess.disc, year: null, durationMs: 0, hasPicture: false, playable: true };
  }
}

// Alle Musikdateien unter root (ohne versteckte Ordner, ohne symbolische Verknüpfungen, die im Kreis führen könnten)
export async function walk(root, depth = 0, out = []) {
  if (depth > MAX_DEPTH) return out;
  let entries;
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) await walk(full, depth + 1, out);
    else if (entry.isFile() && AUDIO_EXT.has(path.extname(entry.name).toLowerCase())) out.push(full);
  }
  return out;
}

export function createLocalMusic(store, dataDir, { read = readTags } = {}) {
  const cacheFile = path.join(dataDir, 'local-music.json');
  const folders = () => (Array.isArray(store.data.localFolders) ? store.data.localFolders : []);
  // Pfad → { mtimeMs, size, tags }
  let cache = {};
  try {
    const saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (saved?.v === 1 && saved.files && typeof saved.files === 'object') cache = saved.files;
  } catch {
    // Noch nie eingelesen oder kaputt: alles neu lesen
  }
  // Kennung → Titel (mit Pfad, der nie an die Oberfläche geht)
  let tracks = new Map();
  let state = { scanning: false, scannedAt: null, counts: {} };
  let running = null;
  let again = false;
  // Ordnerbilder je Ordner (null: keins da), damit nicht jedes Cover den Ordner neu liest
  const folderImages = new Map();

  async function folderImage(dir) {
    if (folderImages.has(dir)) return folderImages.get(dir);
    let found = null;
    try {
      const names = await fs.promises.readdir(dir);
      const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
      const hit = FOLDER_IMAGES.find((n) => lower.has(n));
      if (hit) found = path.join(dir, lower.get(hit));
    } catch {
      // Ordner weg
    }
    folderImages.set(dir, found);
    return found;
  }

  async function scanOnce() {
    const next = new Map();
    const counts = {};
    const seen = new Set();
    for (const root of folders()) {
      const files = await walk(root);
      counts[root] = { count: 0, missing: !fs.existsSync(root) };
      // Vier Dateien zugleich: schneller als eine nach der anderen, ohne die Platte zu überlasten
      let at = 0;
      const worker = async () => {
        while (at < files.length) {
          const file = files[at++];
          if (seen.has(file)) continue;
          seen.add(file);
          let stat;
          try {
            stat = await fs.promises.stat(file);
          } catch {
            continue;
          }
          let entry = cache[file];
          if (!entry || entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
            entry = { mtimeMs: stat.mtimeMs, size: stat.size, tags: await read(file) };
            cache[file] = entry;
          }
          const id = idOf(file);
          const dir = path.dirname(file);
          const picture = entry.tags.hasPicture || Boolean(await folderImage(dir));
          next.set(id, { id, file, root, picture, ...entry.tags });
          counts[root].count += 1;
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    }
    // Was nicht mehr da ist, fliegt auch aus dem Zwischenspeicher
    for (const file of Object.keys(cache)) if (!seen.has(file)) delete cache[file];
    tracks = next;
    state = { scanning: false, scannedAt: Date.now(), counts };
    try {
      await fs.promises.writeFile(cacheFile, JSON.stringify({ v: 1, files: cache }));
    } catch {
      // Ohne Zwischenspeicher liest das nächste Einlesen eben alles neu
    }
  }

  // Einlesen; läuft schon eins, kommt danach genau noch eins (neuer Ordner während des Einlesens)
  function scan() {
    if (running) {
      again = true;
      return running;
    }
    folderImages.clear();
    state = { ...state, scanning: true };
    running = scanOnce()
      .catch((err) => {
        console.error('Lokale Musik einlesen:', err?.message || err);
        state = { ...state, scanning: false };
      })
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          scan();
        }
      });
    return running;
  }

  function start() {
    if (!folders().length) return;
    setTimeout(scan, 3000).unref?.();
    setInterval(() => folders().length && scan(), RESCAN_MS).unref?.();
  }

  // Für die Oberfläche: ohne Pfade der Dateien, nur die Ordner selbst (die hat man ja selbst gewählt)
  const view = () => ({
    folders: folders().map((p) => ({ path: p, count: state.counts[p]?.count ?? 0, missing: Boolean(state.counts[p]?.missing) })),
    scanning: state.scanning,
    scannedAt: state.scannedAt,
    tracks: [...tracks.values()].map(({ file, root, ...track }) => track),
  });

  const router = express.Router();
  router.get('/', (req, res) => res.json(view()));
  // Nur der Stand des Einlesens, ohne die Titel (die Oberfläche fragt währenddessen alle zwei Sekunden)
  router.get('/status', (req, res) => res.json({ scanning: state.scanning, scannedAt: state.scannedAt }));
  router.post('/folders', async (req, res) => {
    const wanted = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
    if (!wanted || !path.isAbsolute(wanted)) return res.status(400).json({ error: 'Bitte einen vollständigen Ordnerpfad angeben.' });
    const folder = path.resolve(wanted);
    let stat;
    try {
      stat = await fs.promises.stat(folder);
    } catch {
      return res.status(400).json({ error: 'Diesen Ordner gibt es nicht.' });
    }
    if (!stat.isDirectory()) return res.status(400).json({ error: 'Das ist kein Ordner.' });
    const list = folders();
    // Schon drin, oder liegt in einem Ordner, der schon drin ist: nichts doppelt
    const inside = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
    if (list.some((p) => inside(folder, p))) return res.status(409).json({ error: 'Dieser Ordner ist schon dabei.' });
    store.data.localFolders = [...list.filter((p) => !inside(p, folder)), folder];
    store.save();
    if (list.length === 0) start();
    await scan();
    res.json(view());
  });
  router.post('/folders/remove', async (req, res) => {
    const gone = typeof req.body?.path === 'string' ? req.body.path : '';
    store.data.localFolders = folders().filter((p) => p !== gone);
    store.save();
    await scan();
    res.json(view());
  });
  router.post('/rescan', async (req, res) => {
    await scan();
    res.json(view());
  });
  router.get('/file/:id', (req, res) => {
    const track = tracks.get(req.params.id);
    if (!track) return res.status(404).json({ error: 'Diese Datei gibt es nicht mehr.' });
    const ext = path.extname(track.file).toLowerCase();
    // Mit Range-Anfragen (Spulen). Der Strom läuft durch defuseCover (mediaHead.js): Cover-Kennung im Kopf umbenannt,
    // gleiche Länge, damit Chromium den Song sofort startet.
    fs.stat(track.file, (err, stat) => {
      if (err || !stat.isFile()) return res.status(404).json({ error: 'Die Datei lässt sich nicht lesen.' });
      const size = stat.size;
      res.set({ 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes', 'Last-Modified': stat.mtime.toUTCString() });
      let start = 0;
      let end = size - 1;
      const asked = req.headers.range ? req.range(size) : undefined;
      if (asked === -1 || asked === -2 || (Array.isArray(asked) && asked.type !== 'bytes')) {
        res.set('Content-Range', `bytes */${size}`);
        return res.status(416).end();
      }
      if (Array.isArray(asked) && asked.length >= 1) {
        // nur der erste Bereich, wie bei Mehrfach-Bereichen üblich
        ({ start, end } = asked[0]);
        res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`);
      }
      res.set('Content-Length', String(size === 0 ? 0 : end - start + 1));
      if (req.method === 'HEAD' || size === 0) return res.end();
      pipeline(fs.createReadStream(track.file, { start, end }), defuseCover({ start, key: `${track.file}|${size}|${stat.mtimeMs}` }), res, () => {});
    });
  });
  router.get('/cover/:id', async (req, res) => {
    const track = tracks.get(req.params.id);
    if (!track) return res.status(404).end();
    res.set('Cache-Control', 'max-age=3600');
    if (track.hasPicture) {
      try {
        const { parseFile } = await import('music-metadata');
        const { common } = await parseFile(track.file, { duration: false, skipCovers: false });
        const picture = common.picture?.find((p) => /front/i.test(p.type || '')) || common.picture?.[0];
        if (picture) return res.type(picture.format || 'image/jpeg').send(Buffer.from(picture.data));
      } catch {
        // dann das Bild im Ordner
      }
    }
    const image = await folderImage(path.dirname(track.file));
    if (!image) return res.status(404).end();
    res.sendFile(image, { dotfiles: 'allow' }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });

  return { router, start, scan, view };
}
