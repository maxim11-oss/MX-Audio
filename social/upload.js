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

const GB = 1024 ** 3;
const MB = 1024 ** 2;

// Endung → Leseweg für ffprobe. Der Leseweg steht fest, damit ffprobe nicht selbst errät, was es da öffnet
// (sonst könnte eine als .mp3 getarnte Liste auf andere Dateien oder Adressen zeigen).
const FORMATS = { mp3: 'mp3', flac: 'flac', m4a: 'mov', ogg: 'ogg', opus: 'ogg', wav: 'wav' };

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

// Fragt ffprobe. uid 65534 (nobody), wenn der Dienst als root läuft: die fremde Datei liest niemand mit mehr Rechten.
function ffprobe(binary, file, format) {
  const args = ['-v', 'error', '-protocol_whitelist', 'file', '-f', format, '-show_entries', 'format=duration:format_tags:stream=codec_type:stream_tags:stream_disposition=attached_pic', '-of', 'json', file];
  const user = process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {};
  return new Promise((resolve, reject) => {
    execFile(binary, args, { ...user, timeout: 30000, maxBuffer: 2 * MB }, (err, stdout) => {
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

export function createUploads({ dir, users, ffprobePath = '/usr/lib/jellyfin-ffmpeg/ffprobe', jellyfin, check = pruefeUpload, notifyAfter = 5000, log = console }) {
  const root = dir ? path.resolve(dir) : null;
  const allowed = new Set(String(users || '').split(',').map((id) => norm(id.trim())).filter(Boolean));
  const enabled = Boolean(root && allowed.size);
  const may = (me) => enabled && allowed.has(me.id);
  const busy = new Set(); // je Konto nur eine Datei zur gleichen Zeit, sonst zählte der Speicherplatz doppelt falsch

  // Reste abgebrochener Uploads vom letzten Lauf
  if (enabled) fs.rmSync(path.join(root, '.incoming'), { recursive: true, force: true });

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

  async function receive(me, fileName, req) {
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
      const account = safeName(me.name, me.id);
      const incoming = await makeDirs('.incoming');
      const disk = await fs.promises.statfs(root);
      const refused = check({ dateiBytes: length, kontoBytes: await sizeOf(path.join(root, account)), freiBytes: disk.bavail * disk.bsize });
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
      const artist = safeName(tags.artist, 'Unbekannter Künstler');
      const album = safeName(tags.album || tags.title, stem);
      const folder = await makeDirs(account, artist, album);
      const target = path.join(folder, `${stem}.${ext}`);
      // link statt rename: schlägt fehl, wenn es die Datei schon gibt, statt sie zu ersetzen
      await fs.promises.link(temp, target).catch((err) => {
        if (err.code === 'EEXIST') throw fail(409, 'Diese Datei gibt es schon.');
        throw err;
      });
      await adopt(target, 0o664);
      announce(target);
      return { title: tags.title || stem, artist, album };
    } catch (err) {
      if (err.expose) throw err;
      log.error(`Upload gescheitert: ${err.message}`);
      throw fail(500, 'Der Server konnte die Datei nicht speichern.');
    } finally {
      if (temp) await fs.promises.rm(temp, { force: true });
      busy.delete(me.id);
    }
  }

  return { enabled, status: (me) => ({ allowed: may(me) }), receive };
}
