import fs from 'node:fs';
import path from 'node:path';

// Speicher für Freunde, Chat und Freigaben: social.json (Profile, Beziehungen, Thread-Zähler), shares.json und
// je Paar eine Nachrichtendatei chat/<idA>_<idB>.jsonl (sortiertes Paar, nur anhängen). Geschrieben wird immer
// in eine tmp-Datei und dann umbenannt. Täglich entsteht eine Kopie in backup/, sieben bleiben. Pins, Bibliothek,
// Wunschlisten und die anderen einzelnen Dateien des Dienstes laufen über open() denselben Weg.

export const ID = /^[0-9a-f]{32}$/;
// Fehler, die bis zur App durchgehen dürfen (alles andere wird zu 502)
export const fail = (status, error, extra) => Object.assign(new Error(error), { status, expose: true, ...extra });
// Nicht erlaubter Zugriff sieht immer gleich aus, damit niemand Konten abtasten kann
export const notFound = () => fail(404, 'Nicht gefunden.');
// Jellyfin schreibt Kennungen mal mit, mal ohne Bindestriche
export const norm = (id) => String(id ?? '').replace(/-/g, '').toLowerCase();
export const pairKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
export const otherOf = (key, me) => key.split('_').find((id) => id !== me);

const KEEP = 7;
// Verlauf je Chat: Was darüber hinausgeht, fällt (ältestes zuerst) heraus. Gekürzt wird erst, wenn SLACK
// Nachrichten drüber sind, damit nicht bei jeder Nachricht die Datei neu geschrieben wird.
export const MAX_MESSAGES = 2000;
const TRIM_SLACK = 200;
// social.json wird gebündelt geschrieben: Änderungen innerhalb dieser Zeit ergeben einen Schreibvorgang
const SAVE_DELAY = 200;
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// sync: erst auf das Laufwerk, dann umbenennen, sonst kann nach einem Stromausfall eine leere Datei dastehen
function writeAtomic(file, text, sync = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const handle = fs.openSync(`${file}.tmp`, 'w', 0o600);
  try {
    fs.writeFileSync(handle, text);
    if (sync) fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  fs.renameSync(`${file}.tmp`, file);
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function createStore(dir, { now = Date.now, log = console, refresh = 5 * 60 * 1000, saveDelay = SAVE_DELAY, maxMessages = MAX_MESSAGES, trimSlack = TRIM_SLACK } = {}) {
  const chatDir = path.join(dir, 'chat');
  const backupDir = path.join(dir, 'backup');
  fs.mkdirSync(chatDir, { recursive: true });

  const backupsOf = (name) => {
    try {
      return fs.readdirSync(backupDir).filter((f) => f.startsWith(`${name}-`) && /-\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, -16) === name).sort();
    } catch {
      return [];
    }
  };

  // Hauptdatei lesen; ist sie beschädigt oder weg, gilt das neueste brauchbare Backup. strict: ohne brauchbaren Stand
  // lieber nicht starten als leer anfangen.
  function load(name, fresh, strict = false) {
    const file = path.join(dir, `${name}.json`);
    const parse = (text) => {
      const value = JSON.parse(text);
      if (!isObject(value)) throw new Error('Unerwartete Form');
      const data = { ...fresh(), ...value };
      for (const key of Object.keys(fresh())) if (!isObject(data[key])) data[key] = {};
      return data;
    };
    let broken = null;
    try {
      return parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') broken = err;
    }
    for (const backup of backupsOf(name).reverse()) {
      try {
        const data = parse(fs.readFileSync(path.join(backupDir, backup), 'utf8'));
        log.error(`${name}.json ${broken ? 'ist beschädigt' : 'fehlt'}, Rückfall auf ${backup}.`);
        if (broken) fs.renameSync(file, `${file}.defekt-${Date.now()}`);
        writeAtomic(file, JSON.stringify(data), true);
        return data;
      } catch {
        // dieses Backup ist auch kaputt: das nächste ältere versuchen
      }
    }
    if (broken && strict) throw new Error(`${file} ist beschädigt: ${broken.message}`);
    if (broken) {
      log.error(`${name}.json ist beschädigt und es gibt kein Backup (${broken.message}). Die Datei wird beiseitegelegt.`);
      fs.renameSync(file, `${file}.defekt-${Date.now()}`);
    }
    return fresh();
  }

  // Eine weitere Datei des Dienstes: { data, save }. copies false: ohne tägliche Kopie (Zugangsdaten sollen nach dem
  // Löschen nicht im Backup weiterleben).
  function open(name, { strict = false, copies = true } = {}) {
    const data = load(name, () => ({}), strict);
    return { data, save: () => persist(name, data, copies, strict) };
  }

  const social = load('social', () => ({ profiles: {}, relations: {}, threads: {} }));
  const shares = load('shares', () => ({ shares: {} }));
  // Wer wann welchen Titel in eine Playlist gelegt hat: lists[playlistId][titelId] = [Millisekunden, Konto-Id]
  const entries = load('entries', () => ({ lists: {} }));

  // Die Kopie entsteht beim ersten Speichern des Tages sofort, danach höchstens alle `refresh` Millisekunden;
  // ein Stand, der dazwischen liegt, wird nachgereicht, damit das Backup nie lange hinterherhinkt.
  const lastBackup = {};
  const pending = {};
  function writeBackup(name, text) {
    const t = now();
    writeAtomic(path.join(backupDir, `${name}-${dayOf(t)}.json`), text);
    lastBackup[name] = { day: dayOf(t), at: t };
    for (const old of backupsOf(name).slice(0, -KEEP)) fs.rmSync(path.join(backupDir, old), { force: true });
  }
  function flush(name) {
    const entry = pending[name];
    delete pending[name];
    if (!entry) return;
    try {
      writeBackup(name, entry.text);
    } catch (err) {
      log.error(`Backup von ${name}.json fehlgeschlagen: ${err.message}`);
    }
  }
  function backup(name, text) {
    const t = now();
    const last = lastBackup[name];
    if (!last || last.day !== dayOf(t) || t - last.at >= refresh) {
      clearTimeout(pending[name]?.timer);
      delete pending[name];
      return writeBackup(name, text);
    }
    const entry = (pending[name] ||= {});
    entry.text = text;
    if (!entry.timer) {
      entry.timer = setTimeout(() => flush(name), Math.max(0, last.at + refresh - t));
      entry.timer.unref?.();
    }
  }

  function persist(name, data, copies = true, strict = false) {
    const text = JSON.stringify(data);
    writeAtomic(path.join(dir, `${name}.json`), text, true);
    if (!copies) return;
    try {
      // Bei strict ist die Kopie nie älter als die Datei: Ein alter Stand zeigte ein ausgeblendetes Konto wieder
      if (strict) writeBackup(name, text);
      else backup(name, text);
    } catch (err) {
      log.error(`Backup von ${name}.json fehlgeschlagen: ${err.message}`);
      // Lieber gar keine Kopie als eine alte (siehe oben): Ohne brauchbaren Stand startet der Dienst nicht
      if (strict) dropBackups(name);
    }
  }
  function dropBackups(name) {
    for (const old of backupsOf(name)) {
      try {
        fs.rmSync(path.join(backupDir, old), { force: true });
      } catch (err) {
        log.error(`Alte Kopie ${old} ließ sich nicht löschen: ${err.message}`);
      }
    }
  }

  // Verzögertes Speichern: der Stand wird erst beim Ablauf des Zeitgebers serialisiert (so landet immer der neueste
  // geschrieben), flushAll() schreibt Ausstehendes sofort (beim Beenden). saveDelay 0 schreibt gleich.
  const later = new Map(); // Name → { timer, data }
  function persistLater(name, data) {
    if (!saveDelay) return persist(name, data);
    if (later.has(name)) return;
    const timer = setTimeout(() => {
      later.delete(name);
      try {
        persist(name, data);
      } catch (err) {
        log.error(`${name}.json konnte nicht gespeichert werden: ${err.message}`);
      }
    }, saveDelay);
    later.set(name, { timer, data });
  }
  function flushAll() {
    for (const [name, entry] of [...later]) {
      clearTimeout(entry.timer);
      later.delete(name);
      try {
        persist(name, entry.data);
      } catch (err) {
        log.error(`${name}.json konnte nicht gespeichert werden: ${err.message}`);
      }
    }
    for (const name of Object.keys(pending)) {
      clearTimeout(pending[name].timer);
      flush(name);
    }
  }

  // ── Nachrichten ──
  const counts = new Map(); // Schlüssel → Zahl der Nachrichten in der Datei (nach dem ersten Lesen)
  const chatFile = (key) => path.join(chatDir, `${key}.jsonl`);
  const scanned = new Set();
  const checked = new Set();

  // Geparste Threads, solange sich die Datei nicht ändert (Größe und Zeit), damit ein Poll lange Verläufe nicht
  // jedes Mal neu einliest. Höchstens 40 Threads im Speicher.
  const cache = new Map(); // Schlüssel → { size, mtimeMs, list }
  const CACHE_MAX = 40;
  const stamp = (key) => {
    try {
      const { size, mtimeMs } = fs.statSync(chatFile(key));
      return { size, mtimeMs };
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  };
  const same = (entry, st) => Boolean(entry && st && entry.size === st.size && entry.mtimeMs === st.mtimeMs);

  function readAll(key) {
    const st = stamp(key);
    if (!st) {
      cache.delete(key);
      counts.set(key, 0);
      return [];
    }
    const hit = cache.get(key);
    if (same(hit, st)) return hit.list;
    const out = [];
    for (const line of fs.readFileSync(chatFile(key), 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const message = JSON.parse(line);
        if (message && Number.isInteger(message.id)) out.push(message);
      } catch {
        // eine halb geschriebene Zeile überspringen
      }
    }
    if (out.some((m, i) => i && m.id < out[i - 1].id)) out.sort((x, y) => x.id - y.id);
    cache.delete(key);
    cache.set(key, { ...st, list: out });
    counts.set(key, out.length);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return out;
  }

  const thread = (key) => (social.threads[key] ||= { last: 0, unread: {} });

  // Nummer der nächsten Nachricht: der Zähler in social.json, einmal je Lauf gegen die Datei abgeglichen
  function nextId(key) {
    const t = thread(key);
    if (!scanned.has(key)) {
      scanned.add(key);
      const max = readAll(key).reduce((top, m) => Math.max(top, m.id), 0);
      if (max > t.last) t.last = max;
    }
    return t.last + 1;
  }

  const imageDir = (key) => path.join(chatDir, `${key}.wrapped`);
  const imagePath = (key, id) => path.join(imageDir(key), `${id}.jpg`);
  // Ein ganzer Rückblick (recap.js) liegt als JSON neben dem Bild seiner Karte
  const recapPath = (key, id) => path.join(imageDir(key), `${id}.json`);

  function readWrapped(key, id) {
    const [entry] = readPage(key, { before: id + 1, limit: 1 }).messages;
    if (!entry?.wrapped || entry.id !== id) throw notFound();
    try {
      return fs.readFileSync(imagePath(key, id), 'base64');
    } catch (err) {
      if (err.code === 'ENOENT') throw notFound();
      throw err;
    }
  }

  // Der ganze Rückblick zu einer Karte, null wenn nur die Karte geschickt wurde
  function readRecap(key, id) {
    try {
      return JSON.parse(fs.readFileSync(recapPath(key, id), 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  function appendMessage(key, message, image, recap = null) {
    const id = nextId(key);
    const file = chatFile(key);
    if (!checked.has(key)) {
      checked.add(key);
      try {
        const size = fs.statSync(file).size;
        if (size) {
          const fd = fs.openSync(file, 'r');
          const last = Buffer.alloc(1);
          fs.readSync(fd, last, 0, 1, size - 1);
          fs.closeSync(fd);
          if (last[0] !== 10) fs.appendFileSync(file, '\n');
        }
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    const entry = { id, ...message };
    const fresh = same(cache.get(key), stamp(key)) ? cache.get(key) : null;
    if (image) writeAtomic(imagePath(key, id), image);
    if (image && recap) writeAtomic(recapPath(key, id), JSON.stringify(recap));
    try {
      fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    } catch (error) {
      if (image) fs.rmSync(imagePath(key, id), { force: true });
      if (image && recap) fs.rmSync(recapPath(key, id), { force: true });
      throw error;
    }
    // Die eigene Nachricht gleich in den Zwischenspeicher, sonst müsste der nächste Poll alles neu lesen
    if (fresh) {
      fresh.list.push(entry);
      Object.assign(fresh, stamp(key));
    } else cache.delete(key);
    thread(key).last = id;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (counts.get(key) > maxMessages + trimSlack) trim(key);
    return id;
  }

  // Die ältesten Nachrichten abschneiden, atomar (tmp + rename)
  function trim(key) {
    const list = readAll(key);
    if (list.length <= maxMessages) return;
    const keep = list.slice(list.length - maxMessages);
    writeAtomic(chatFile(key), keep.map((m) => `${JSON.stringify(m)}\n`).join(''), true);
    cache.delete(key);
    cache.set(key, { ...stamp(key), list: keep });
    counts.set(key, keep.length);
    for (const m of list.slice(0, -maxMessages)) {
      if (m.wrapped) fs.rmSync(imagePath(key, m.id), { force: true });
      if (m.recap) fs.rmSync(recapPath(key, m.id), { force: true });
    }
  }

  // Eine Seite des Verlaufs, aufsteigend sortiert:
  //   after:  die ältesten Nachrichten nach dieser Nummer (Nachladen neuer)
  //   before: die neuesten Nachrichten vor dieser Nummer (ältere Seite)
  //   sonst:  die neuesten Nachrichten (erstes Öffnen)
  // hasMore: gibt es jenseits der Seite noch weitere (bei after neuere, sonst ältere)?
  function readPage(key, { after, before, limit = 50 } = {}) {
    const list = readAll(key);
    // erste Stelle mit id > n (die Liste ist nach id aufsteigend)
    const firstAbove = (n) => {
      let low = 0;
      let high = list.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (list[mid].id > n) high = mid;
        else low = mid + 1;
      }
      return low;
    };
    if (after !== undefined) {
      const start = firstAbove(after);
      return { messages: list.slice(start, start + limit), hasMore: start + limit < list.length };
    }
    const end = before !== undefined ? firstAbove(before - 1) : list.length; // id < before
    const start = Math.max(0, end - limit);
    return { messages: list.slice(start, end), hasMore: start > 0 };
  }

  function deleteThread(key) {
    fs.rmSync(chatFile(key), { force: true });
    fs.rmSync(imageDir(key), { recursive: true, force: true });
    delete social.threads[key];
    scanned.delete(key);
    checked.delete(key);
    cache.delete(key);
    counts.delete(key);
  }

  return {
    dir,
    open,
    social,
    shares,
    entries,
    thread,
    saveSocial: () => persistLater('social', social),
    flush: flushAll,
    saveShares: () => persist('shares', shares),
    saveEntries: () => persistLater('entries', entries),
    appendMessage,
    readWrapped,
    readRecap,
    readPage,
    deleteThread,
  };
}
