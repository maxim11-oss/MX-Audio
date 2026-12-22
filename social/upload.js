import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { fail, norm } from './store.js';

// Songs hochladen: Freigeschaltete Konten legen Audiodateien in die Musikbibliothek, nach
// <UPLOAD_DIR>/<Konto>/<Künstler>/<Album>/<Dateiname>. Ohne UPLOAD_DIR und UPLOAD_USERS ist alles aus.
// Die Datei kommt roh im Rumpf (kein Formular), ihr Name als ?name=. Erst landet sie in <UPLOAD_DIR>/.incoming,
// dann prüft ffprobe, ob wirklich Musik drin ist; nur dann wandert sie in die Bibliothek. Nie wird etwas überschrieben.
// Mit ?review=1 bleibt sie dort liegen, bis die App Künstler, Album und Titel bestätigt hat (finish) oder sie verwirft.
// Geänderte Angaben schreibt ffmpeg in die Datei (ohne neu zu kodieren), denn danach richtet sich Jellyfin.

const GB = 1024 ** 3;
const MB = 1024 ** 2;

// Endung → Leseweg für ffprobe. Der Leseweg steht fest, damit ffprobe nicht selbst errät, was es da öffnet
// (sonst könnte eine als .mp3 getarnte Liste auf andere Dateien oder Adressen zeigen).
const FORMATS = { mp3: 'mp3', flac: 'flac', m4a: 'mov', ogg: 'ogg', opus: 'ogg', wav: 'wav' };
// Endung → Schreibweg für ffmpeg
const WRITERS = { mp3: 'mp3', flac: 'flac', m4a: 'ipod', ogg: 'ogg', opus: 'opus', wav: 'wav' };
const FIELDS = ['artist', 'album', 'title'];
// So lange wartet eine hochgeladene Datei auf ihre Bestätigung, und so viele dürfen je Konto warten
const PENDING_FOR = 6 * 60 * 60 * 1000;
const PENDING_MAX = 100;

// Wie viel ein Konto hochladen darf (von Maxim am 27.11.2026 so bestätigt).
// Bekommt die Größe der Datei, was das Konto schon liegen hat, und den freien Platz der Festplatte (alles in Bytes).
// Gibt null zurück, wenn es passt, sonst den Satz, den die App anzeigt.
export function pruefeUpload({ dateiBytes, kontoBytes, freiBytes }) {
  if (dateiBytes > 300 * MB) return 'Die Datei ist größer als 300 MB.';
  if (kontoBytes + dateiBytes > 20 * GB) return 'Dein Upload-Speicher von 20 GB ist voll.';
  if (freiBytes - dateiBytes < 50 * GB) return 'Auf dem Server ist zu wenig Platz.';
  return null;
}

// Ein Stück eines Pfades aus fremdem Text: ohne Trenner, Steuerzeichen und führende Punkte, höchstens 180 Bytes
export function safeName(value, fallback) {
  let name = String(value ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[/\\:*?"<>|]/g, '_')
    .trim()
    .replace(/^[.\s]+/, '');
  while (Buffer.byteLength(name) > 180) name = [...name].slice(0, -1).join('');
  return name.replace(/[.\s]+$/, '') || fallback;
}

// Für alles, was die fremde Datei anfasst: als nobody (uid 65534), wenn der Dienst als root läuft
const asNobody = () => (process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {});

// Eine Angabe aus einem Eingabefeld: eine Zeile ohne Steuerzeichen, höchstens 200 Zeichen
const cleanTag = (value) => [...String(value ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').trim()].slice(0, 200).join('');

// Vorschlag für die Felder: was in der Datei steht, sonst aus dem Dateinamen „[Nummer] Künstler - Titel“
export function suggest(tags, stem) {
  const plain = stem.replace(/^\d{1,3}(\s*[.)_-]\s*|\s+)/, '') || stem;
  const parts = /^(.+?)\s+[-–—]\s+(.+)$/.exec(plain);
  return { artist: tags.artist || parts?.[1] || '', album: tags.album || '', title: tags.title || parts?.[2] || plain };
}

// Schreibt geänderte Angaben in eine Kopie (output). -c copy: Ton und Cover bleiben Byte für Byte, wie sie sind.
function writeTags(binary, input, output, ext, changes) {
  const ogg = ext === 'ogg' || ext === 'opus';
  // Ogg, Opus und WAV nehmen kein Cover als eigene Spur
  const map = ogg || ext === 'wav' ? '0:a' : '0';
  const metadata = Object.entries(changes).flatMap(([key, value]) => {
    // Wer den Künstler ändert, meint auch den Albumkünstler, nach dem Jellyfin einsortiert
    const keys = key === 'artist' ? ['artist', 'album_artist'] : [key];
    return keys.flatMap((name) => [ogg ? '-metadata:s:a:0' : '-metadata', `${name}=${value}`]);
  });
  const args = ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file', '-f', FORMATS[ext], '-i', input, '-map', map, '-c', 'copy', ...metadata, ...(ext === 'mp3' ? ['-id3v2_version', '3'] : []), '-f', WRITERS[ext], output];
  return new Promise((resolve) => execFile(binary, args, { ...asNobody(), timeout: 120000, maxBuffer: 2 * MB }, (err) => resolve(!err)));
}

// Fragt ffprobe
function ffprobe(binary, file, format) {
  const args = ['-v', 'error', '-protocol_whitelist', 'file', '-f', format, '-show_entries', 'format=duration:format_tags:stream=codec_type:stream_tags:stream_disposition=attached_pic', '-of', 'json', file];
  return new Promise((resolve, reject) => {
    execFile(binary, args, { ...asNobody(), timeout: 30000, maxBuffer: 2 * MB }, (err, stdout) => {
      // Fehlt ffprobe selbst, ist das ein Fehler des Servers und nicht der Datei
      if (err?.code === 'ENOENT') return reject(fail(500, 'Der Server kann Dateien nicht prüfen (ffprobe fehlt).'));
      if (err) return resolve(null);
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}

// Die Angaben aus der Datei, oder null, wenn es keine Musik ist (kein Ton, oder ein echtes Video)
export function readAudio(info) {
  const streams = info?.streams || [];
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  const video = streams.some((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  if (!audio || video || !(Number(info.format?.duration) > 0)) return null;
  // Ogg und Opus führen die Angaben an der Tonspur, die anderen an der Datei; Groß- und Kleinschreibung wechselt
  const tags = Object.fromEntries(Object.entries({ ...audio.tags, ...info.format?.tags }).map(([key, value]) => [key.toLowerCase(), value]));
  return { title: tags.title || '', artist: tags.album_artist || tags.artist || '', album: tags.album || '' };
}

async function sizeOf(dir) {
  let total = 0;
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await sizeOf(full);
    else if (entry.isFile()) total += (await fs.promises.stat(full)).size;
  }
  return total;
}

export function createUploads({ dir, users, ffprobePath = '/usr/lib/jellyfin-ffmpeg/ffprobe', ffmpegPath = ffprobePath.replace(/ffprobe(?=[^/\\]*$)/, 'ffmpeg'), jellyfin, check = pruefeUpload, notifyAfter = 5000, pendingFor = PENDING_FOR, log = console }) {
  const root = dir ? path.resolve(dir) : null;
  const allowed = new Set(String(users || '').split(',').map((id) => norm(id.trim())).filter(Boolean));
  const enabled = Boolean(root && allowed.size);
  const may = (me) => enabled && allowed.has(me.id);
  const busy = new Set(); // je Konto nur eine Datei zur gleichen Zeit, sonst zählte der Speicherplatz doppelt falsch

  // Reste abgebrochener Uploads vom letzten Lauf
  if (enabled) fs.rmSync(path.join(root, '.incoming'), { recursive: true, force: true });
  // Früh melden, statt erst beim ersten Upload zu scheitern (Container ohne root, Ordner gehört jemand anderem)
  if (enabled) {
    try {
      fs.accessSync(fs.existsSync(root) ? root : path.dirname(root), fs.constants.W_OK);
    } catch {
      log.error(`Warnung: Der Dienst darf in ${root} nicht schreiben, Uploads scheitern. Der Ordner muss dem Benutzer gehören, unter dem der Dienst läuft (im Container: SOCIAL_USER in .env, siehe README).`);
    }
  }

  // Neue Ordner und Dateien gehören wem der Musikordner gehört (Lidarr und Jellyfin kommen so heran)
  async function adopt(target, mode) {
    await fs.promises.chmod(target, mode);
    if (process.getuid?.() !== 0) return;
    const owner = await fs.promises.stat(path.dirname(root));
    await fs.promises.chown(target, owner.uid, owner.gid);
  }
  async function makeDirs(...parts) {
    let current = path.dirname(root);
    for (const part of [path.basename(root), ...parts]) {
      current = path.join(current, part);
      try {
        await fs.promises.mkdir(current);
        await adopt(current, 0o775);
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
    }
    return current;
  }

  // Jellyfin Bescheid sagen, gesammelt: Ein ganzes Album ergibt eine Meldung
  const fresh = new Set();
  let timer = null;
  function announce(file) {
    fresh.add(file);
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const Updates = [...fresh].map((Path) => ({ Path, UpdateType: 'Created' }));
      fresh.clear();
      try {
        const res = await jellyfin('/Library/Media/Updated', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Updates }) });
        if (!res.ok) log.error(`Jellyfin nimmt die Meldung über neue Songs nicht an (${res.status}).`);
      } catch (err) {
        log.error(`Jellyfin nicht über neue Songs informiert: ${err.message}`);
      }
    }, notifyAfter);
    timer.unref?.();
  }

  // Hochgeladen, aber noch nicht bestätigt: Kennung -> { owner, temp, ext, stem, tags, bytes, at, working }
  const pending = new Map();
  const drop = async (id) => {
    const job = pending.get(id);
    pending.delete(id);
    if (job) await fs.promises.rm(job.temp, { force: true });
  };
  const sweep = () => Promise.all([...pending].filter(([, job]) => !job.working && Date.now() - job.at > pendingFor).map(([id]) => drop(id)));
  // Auch ohne weiteren Upload aufräumen, sonst lägen bis zu 100 Dateien bis zum nächsten Neustart da
  if (enabled) setInterval(() => sweep().catch((err) => log.error(`Wartende Uploads nicht aufgeräumt: ${err.message}`)), Math.min(pendingFor, 30 * 60 * 1000)).unref();
  const waiting = (me) => [...pending.values()].filter((job) => job.owner === me.id);

  function mine(me, id) {
    if (!may(me)) throw fail(403, 'Dieses Konto darf keine Songs hochladen.');
    const job = pending.get(String(id));
    if (!job || job.owner !== me.id) throw fail(404, 'Diese Datei wartet nicht mehr. Bitte noch einmal hochladen.');
    if (job.working) throw fail(409, 'Diese Datei wird gerade gespeichert.');
    return job;
  }

  // Aus .incoming in die Bibliothek. file: die fertige Datei, tags: wonach einsortiert wird
  async function place(me, file, tags, stem, ext) {
    const account = safeName(me.name, me.id);
    const artist = safeName(tags.artist, 'Unbekannter Künstler');
    const album = safeName(tags.album || tags.title, stem);
    const folder = await makeDirs(account, artist, album);
    const target = path.join(folder, `${stem}.${ext}`);
    // link statt rename: schlägt fehl, wenn es die Datei schon gibt, statt sie zu ersetzen
    await fs.promises.link(file, target).catch((err) => {
      if (err.code === 'EEXIST') throw fail(409, 'Diese Datei gibt es schon.');
      throw err;
    });
    await adopt(target, 0o664);
    announce(target);
    return { title: tags.title || stem, artist, album };
  }

  const serverFault = (err) => {
    if (err.expose) return err;
    log.error(`Upload gescheitert: ${err.message}`);
    // Im Container läuft der Dienst nicht als root und kann den Besitzer nicht angleichen: Der Musikordner muss ihm gehören
    if (err.code === 'EACCES' || err.code === 'EPERM') {
      log.error(`Der Dienst darf in ${root} nicht schreiben. Der Ordner muss dem Benutzer gehören, unter dem der Dienst läuft (im Container: SOCIAL_USER in .env, siehe README).`);
      return fail(500, 'Der Server darf im Musikordner nicht schreiben. Bitte den Betreiber informieren.');
    }
    return fail(500, 'Der Server konnte die Datei nicht speichern.');
  };

  async function receive(me, fileName, req, { review = false } = {}) {
    if (!may(me)) throw fail(403, 'Dieses Konto darf keine Songs hochladen.');
    const base = path.basename(String(fileName || '').replace(/\\/g, '/'));
    const ext = path.extname(base).slice(1).toLowerCase();
    if (!Object.hasOwn(FORMATS, ext)) throw fail(415, `Nur ${Object.keys(FORMATS).join(', ')} lassen sich hochladen.`);
    const length = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(length) || length <= 0) throw fail(411, 'Die Größe der Datei fehlt.');
    if (busy.has(me.id)) throw fail(409, 'Es läuft schon ein Upload.');
    busy.add(me.id);
    let temp = null;
    try {
      await sweep();
      if (review && waiting(me).length >= PENDING_MAX) throw fail(409, 'Es warten schon zu viele Dateien. Erst speichern oder verwerfen.');
      const account = safeName(me.name, me.id);
      const incoming = await makeDirs('.incoming');
      const disk = await fs.promises.statfs(root);
      // Was noch auf Bestätigung wartet, belegt schon Platz
      const used = (await sizeOf(path.join(root, account))) + waiting(me).reduce((sum, job) => sum + job.bytes, 0);
      const refused = check({ dateiBytes: length, kontoBytes: used, freiBytes: disk.bavail * disk.bsize });
      if (refused) throw fail(413, refused);

      temp = path.join(incoming, `${crypto.randomBytes(12).toString('hex')}.${ext}`);
      await pipeline(req, fs.createWriteStream(temp, { flags: 'wx' })).catch(() => {
        throw fail(400, 'Der Upload wurde unterbrochen.');
      });
      await fs.promises.chmod(temp, 0o644);
      if ((await fs.promises.stat(temp)).size !== length) throw fail(400, 'Der Upload wurde unterbrochen.');
      const tags = readAudio(await ffprobe(ffprobePath, temp, FORMATS[ext]));
      if (!tags) throw fail(415, 'Das ist keine lesbare Musikdatei.');

      const stem = safeName(path.basename(base, path.extname(base)), 'Titel');
      if (!review) return await place(me, temp, tags, stem, ext);
      const id = crypto.randomBytes(16).toString('hex');
      pending.set(id, { owner: me.id, temp, ext, stem, tags, bytes: length, at: Date.now(), working: false });
      temp = null; // bleibt liegen
      return { pending: id, ...suggest(tags, stem) };
    } catch (err) {
      throw serverFault(err);
    } finally {
      if (temp) await fs.promises.rm(temp, { force: true });
      busy.delete(me.id);
    }
  }

  // Bestätigt: fields = { artist, album, title }. Nur was von der Datei abweicht, wird hineingeschrieben.
  async function finish(me, id, fields) {
    const job = mine(me, id);
    job.working = true;
    let workDir = null;
    try {
      const wanted = Object.fromEntries(FIELDS.map((key) => [key, cleanTag(fields?.[key]) || job.tags[key]]));
      const changes = Object.fromEntries(FIELDS.filter((key) => wanted[key] !== job.tags[key]).map((key) => [key, wanted[key]]));
      let file = job.temp;
      if (Object.keys(changes).length) {
        workDir = path.join(path.dirname(job.temp), `w-${id}`);
        await fs.promises.mkdir(workDir);
        if (process.getuid?.() === 0) await fs.promises.chown(workDir, 65534, 65534);
        file = path.join(workDir, `fertig.${job.ext}`);
        const written = (await writeTags(ffmpegPath, job.temp, file, job.ext, changes)) && readAudio(await ffprobe(ffprobePath, file, FORMATS[job.ext]));
        if (!written) throw fail(500, 'Die Angaben ließen sich nicht in die Datei schreiben.');
      }
      const result = await place(me, file, wanted, job.stem, job.ext);
      await drop(String(id));
      return result;
    } catch (err) {
      throw serverFault(err);
    } finally {
      job.working = false;
      if (workDir) await fs.promises.rm(workDir, { recursive: true, force: true });
    }
  }

  async function discard(me, id) {
    mine(me, id);
    await drop(String(id));
    return { ok: true };
  }

  return { enabled, status: (me) => ({ allowed: may(me) }), receive, finish, discard };
}
