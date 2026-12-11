// Platten-Zwischenspeicher für den Anfang jeder Audiodatei: Chromium braucht nach der Cover-Entschärfung
// (mediaHead.js) nur die ersten 64–253 KB, bevor es spielt. Liegen die ersten HEAD Bytes schon auf der Platte, geht
// der Kopf sofort raus, während der Rest noch bei Jellyfin angefragt wird (Jellyfin braucht bis zum ersten Byte
// 20–60 ms, unter Last mehr). Je Item-Id eine Datei: [4 Byte Länge der Kopfdaten][Kopfdaten als JSON][Bytes].
// Gespeichert werden die bereits entschärften Bytes (defuseCover ab Offset 0).
import fs from 'node:fs';
import path from 'node:path';

export const HEAD = 512 * 1024;
export const MAX_BYTES = 400 * 1024 * 1024;
const ID = /^[0-9a-f]{32}$/;
const SUFFIX = '.head';

// dir: Ordner des Zwischenspeichers. options.head / options.max (Bytes) nur für Tests.
export function createHeadCache(dir, options = {}) {
  const head = options.head ?? HEAD;
  const max = options.max ?? MAX_BYTES;
  fs.mkdirSync(dir, { recursive: true });
  const file = (id) => path.join(dir, id + SUFFIX);

  // id → { size: Bytes auf der Platte, at: letzte Nutzung (ms) }; Reste halber Schreibvorgänge werden gelöscht
  const index = new Map();
  let total = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const id = name.slice(0, -SUFFIX.length);
    try {
      if (!name.endsWith(SUFFIX) || !ID.test(id)) {
        fs.rmSync(full, { force: true });
        continue;
      }
      const stat = fs.statSync(full);
      index.set(id, { size: stat.size, at: stat.mtimeMs });
      total += stat.size;
    } catch {
      // verschwunden
    }
  }

  function forget(id) {
    const entry = index.get(id);
    if (!entry) return;
    index.delete(id);
    total -= entry.size;
  }

  // Wirft die am längsten unbenutzten Einträge hinaus, bis die Obergrenze wieder gilt
  function prune(keep) {
    if (total <= max) return;
    const order = [...index].filter(([id]) => id !== keep).sort((a, b) => a[1].at - b[1].at);
    for (const [id] of order) {
      if (total <= max) break;
      forget(id);
      fs.promises.rm(file(id), { force: true }).catch(() => {});
    }
  }

  function remove(id) {
    forget(id);
    return fs.promises.rm(file(id), { force: true }).catch(() => {});
  }

  // Liefert { meta, bytes } oder null; ein kaputter oder halber Eintrag wird gelöscht
  async function get(id) {
    const entry = index.get(id);
    if (!entry) return null;
    try {
      const raw = await fs.promises.readFile(file(id));
      const metaLength = raw.length >= 4 ? raw.readUInt32BE(0) : -1;
      if (metaLength < 2 || metaLength > 4096 || 4 + metaLength > raw.length) throw new Error('Kopf kaputt');
      const meta = JSON.parse(raw.toString('utf8', 4, 4 + metaLength));
      const bytes = raw.subarray(4 + metaLength);
      if (!Number.isSafeInteger(meta.size) || meta.size < 1 || meta.len !== bytes.length || meta.len !== Math.min(head, meta.size)) throw new Error('Länge passt nicht');
      entry.at = Date.now();
      const now = new Date();
      fs.promises.utimes(file(id), now, now).catch(() => {});
      return { meta, bytes };
    } catch (err) {
      await remove(id);
      return null;
    }
  }

  // Speichert die ersten Bytes (schon entschärft) atomar. info: { size, type, etag, lastModified }. Gibt zurück, ob gespeichert.
  async function put(id, bytes, info) {
    if (!ID.test(id) || !Number.isSafeInteger(info.size) || info.size < 1 || bytes.length !== Math.min(head, info.size)) return false;
    const meta = Buffer.from(JSON.stringify({ size: info.size, len: bytes.length, type: info.type || null, etag: info.etag || null, lastModified: info.lastModified || null, at: Date.now() }));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(meta.length);
    const tmp = file(id) + '.' + process.pid + '.tmp';
    try {
      await fs.promises.writeFile(tmp, Buffer.concat([length, meta, bytes]));
      await fs.promises.rename(tmp, file(id));
    } catch {
      fs.promises.rm(tmp, { force: true }).catch(() => {});
      return false;
    }
    forget(id);
    const size = 4 + meta.length + bytes.length;
    index.set(id, { size, at: Date.now() });
    total += size;
    prune(id);
    return true;
  }

  return { has: (id) => index.has(id), get, put, remove, stats: () => ({ files: index.size, bytes: total }), head };
}

// Vorlade-Schlange: holt fehlende Köpfe im Hintergrund, höchstens parallel zugleich, doppelte Ids zählen einmal.
// load(id) holt und speichert einen Kopf (wirft bei Fehler); hasEntry(id) sagt, ob schon einer da ist.
// pause(ms) hält neue Aufträge zurück (läuft gerade ein echter Stream an, gehört ihm die Bandbreite).
export function createPrefetchQueue({ load, hasEntry, parallel = 2, limit = 300 }) {
  const waiting = [];
  const queued = new Set();
  const running = new Set();
  let until = 0;
  let timer = null;

  function pump() {
    if (timer) return;
    while (running.size < parallel && waiting.length) {
      const wait = until - Date.now();
      if (wait > 0) {
        timer = setTimeout(() => {
          timer = null;
          pump();
        }, wait);
        timer.unref?.();
        return;
      }
      const id = waiting.shift();
      queued.delete(id);
      if (hasEntry(id)) continue;
      running.add(id);
      Promise.resolve()
        .then(() => load(id))
        .catch(() => {})
        .finally(() => {
          running.delete(id);
          pump();
        });
    }
  }

  return {
    // Gibt zurück, wie viele neu eingereiht wurden
    add(ids) {
      let added = 0;
      for (const id of ids) {
        if (queued.has(id) || running.has(id) || hasEntry(id) || waiting.length >= limit) continue;
        waiting.push(id);
        queued.add(id);
        added++;
      }
      pump();
      return added;
    },
    pause(ms) {
      until = Math.max(until, Date.now() + ms);
    },
    state: () => ({ waiting: waiting.length, running: running.size }),
  };
}
