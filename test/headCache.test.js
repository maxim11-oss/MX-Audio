// Kopf-Zwischenspeicher (server/headCache.js) und seine Einbindung in /jf/Audio/<id>/stream und /prefetch (server/music.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { HEAD, createHeadCache, createPrefetchQueue } from '../server/headCache.js';
import { defuseCover } from '../server/mediaHead.js';
import { createMusic } from '../server/music.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'heads-'));
const id = (n) => n.toString(16).padStart(32, '0');
const noise = (n, seed = 1) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + seed * 17 + (i >> 3)) & 0xff));
const until = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(10);
  }
  return false;
};
const defused = (file, key) =>
  new Promise((resolve) => {
    const t = defuseCover({ key });
    const out = [];
    t.on('data', (c) => out.push(Buffer.from(c))).on('end', () => resolve(Buffer.concat(out)));
    t.end(file);
  });

// ── Zwischenspeicher ──
test('Speichern, Laden, Neustart: Bytes und Angaben kommen unverändert zurück', async () => {
  const dir = tmp();
  const cache = createHeadCache(dir, { head: 100 });
  const bytes = noise(100);
  assert.equal(await cache.put(id(1), bytes, { size: 5000, type: 'audio/flac', etag: '"a"', lastModified: 'Mon' }), true);
  const got = await cache.get(id(1));
  assert.ok(got.bytes.equals(bytes));
  assert.deepEqual([got.meta.size, got.meta.type, got.meta.etag, got.meta.lastModified, got.meta.len], [5000, 'audio/flac', '"a"', 'Mon', 100]);
  // Datei kleiner als der Kopf: alles
  assert.equal(await cache.put(id(2), noise(40), { size: 40 }), true);
  // falsche Länge wird nicht gespeichert
  assert.equal(await cache.put(id(3), noise(99), { size: 5000 }), false);
  assert.equal(cache.has(id(3)), false);
  fs.writeFileSync(path.join(dir, id(9) + '.head.123.tmp'), 'halb');
  const again = createHeadCache(dir, { head: 100 });
  assert.equal(again.has(id(1)), true);
  assert.ok((await again.get(id(1))).bytes.equals(bytes));
  assert.deepEqual(fs.readdirSync(dir).sort(), [id(1) + '.head', id(2) + '.head']);
});

test('Kaputte oder halbe Einträge werden ignoriert und gelöscht', async () => {
  const dir = tmp();
  const cache = createHeadCache(dir, { head: 100 });
  await cache.put(id(1), noise(100), { size: 5000 });
  await cache.put(id(2), noise(100), { size: 5000 });
  await cache.put(id(3), noise(100), { size: 5000 });
  fs.truncateSync(path.join(dir, id(1) + '.head'), 60);
  fs.writeFileSync(path.join(dir, id(2) + '.head'), Buffer.from('müll, aber lang genug für einen Kopf'));
  fs.rmSync(path.join(dir, id(3) + '.head'));
  for (const n of [1, 2, 3]) assert.equal(await cache.get(id(n)), null);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(cache.stats().files, 0);
});

test('Obergrenze: der am längsten ungenutzte Eintrag fliegt zuerst raus', async () => {
  const dir = tmp();
  const cache = createHeadCache(dir, { head: 100, max: 700 });
  const one = (n) => cache.put(id(n), noise(100, n), { size: 5000 });
  for (const n of [1, 2, 3]) {
    await one(n);
    await sleep(5);
  }
  await cache.get(id(1)); // 1 wird benutzt, damit ist 2 der älteste
  await sleep(5);
  const each = cache.stats().bytes / 3;
  await one(4);
  assert.ok(cache.stats().bytes <= 700, 'unter der Grenze');
  assert.equal(cache.has(id(2)), false);
  assert.equal(cache.has(id(1)), true);
  assert.ok(each * 4 > 700);
  await one(5);
  await one(6);
  assert.ok(cache.stats().bytes <= 700);
  assert.equal(cache.has(id(6)), true, 'der neue bleibt');
  await sleep(20);
  assert.equal(fs.readdirSync(dir).length, cache.stats().files);
});

test('Vorlade-Schlange: höchstens zwei zugleich, doppelte zählen einmal, Pause hält zurück', async () => {
  const have = new Set([id(7)]);
  const started = [];
  const release = [];
  const queue = createPrefetchQueue({
    hasEntry: (x) => have.has(x),
    load: (x) => {
      started.push(x);
      return new Promise((resolve) => release.push(() => (have.add(x), resolve())));
    },
  });
  assert.equal(queue.add([id(1), id(2), id(1), id(3), id(7), id(4)]), 4);
  await sleep(10);
  assert.deepEqual(started, [id(1), id(2)]);
  assert.equal(queue.add([id(2), id(3)]), 0);
  release.shift()();
  await sleep(10);
  assert.deepEqual(started, [id(1), id(2), id(3)]);
  queue.pause(80);
  release.shift()();
  release.shift()?.();
  await sleep(30);
  assert.equal(started.length, 3, 'pausiert');
  await sleep(120);
  assert.deepEqual(started, [id(1), id(2), id(3), id(4)]);
  queue.add([id(1)]);
  await sleep(10);
  assert.equal(started.length, 4, 'was schon da ist, kommt nicht noch einmal');
});

// ── über die Routen ──
const listen = (handler) => new Promise((resolve) => http.createServer(handler).listen(0, '127.0.0.1', function () { resolve(this); }));

// Ein Jellyfin mit Dateien, Range und Zählwerk; hook(req, res, range) darf eingreifen (true = erledigt)
async function setup({ files, dataDir, hook }) {
  const seen = [];
  const closed = [];
  const upstream = await listen((req, res) => {
    const m = /^\/Audio\/([0-9a-f]{32})\/stream/.exec(req.url);
    seen.push({ id: m?.[1], range: req.headers.range || null, url: req.url });
    req.on('close', () => !res.writableEnded && closed.push(req.url));
    const file = m && files[m[1]];
    if (!file) return res.writeHead(404).end();
    if (hook?.(req, res, file)) return;
    const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const headers = { 'Content-Type': 'audio/test', 'Accept-Ranges': 'bytes', ETag: '"e' + file.length + '"' };
    if (!r) return res.writeHead(200, { ...headers, 'Content-Length': file.length }).end(file);
    const from = Number(r[1]);
    const to = Math.min(r[2] === '' ? file.length - 1 : Number(r[2]), file.length - 1);
    res.writeHead(206, { ...headers, 'Content-Length': to - from + 1, 'Content-Range': `bytes ${from}-${to}/${file.length}` }).end(file.subarray(from, to + 1));
  });
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const music = createMusic(store, url, { enrichAll: (d) => d, enrich: (i) => i, start() {} }, 'PC', null, { dataDir });
  const app = express();
  app.use(express.json());
  app.use('/music', music.router);
  const server = await listen(app);
  return {
    seen,
    closed,
    files,
    at: `http://127.0.0.1:${server.address().port}/music`,
    close() {
      server.close();
      server.closeAllConnections();
      upstream.close();
      upstream.closeAllConnections();
    },
  };
}
const stream = (n) => `/jf/Audio/${id(n)}/stream?static=true`;
const get = async (env, n, range) => {
  const res = await fetch(env.at + stream(n), { headers: range ? { Range: range } : {} });
  return { res, body: Buffer.from(await res.arrayBuffer()) };
};

// FLAC mit Bild vor dem Audio, M4A mit moov hinter mdat, eine kleine und eine große Datei ohne Format
const flacBlock = (type, body, last = false) => Buffer.concat([Buffer.from([(last ? 0x80 : 0) | type, body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body]);
const u32 = (n) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const box = (type, ...kids) => {
  const body = Buffer.concat(kids);
  return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'latin1'), body]);
};
const FILES = () => ({
  [id(1)]: Buffer.concat([Buffer.from('fLaC'), flacBlock(0, noise(34)), flacBlock(6, noise(300, 5), true), noise(HEAD + 90000, 3)]),
  [id(2)]: noise(30000, 4),
  [id(3)]: Buffer.concat([
    box('ftyp', Buffer.from('M4A \0\0\0\0M4A isom', 'latin1')),
    box('mdat', noise(HEAD + 50000, 8)),
    box('moov', box('udta', box('meta', Buffer.alloc(4), box('ilst', box('covr', box('data', noise(150, 6))))))),
  ]),
  [id(4)]: noise(HEAD, 9),
});

// Erster Durchlauf füllt den Zwischenspeicher mit; auf diesen warten
async function filled(env, n) {
  assert.equal((await get(env, n)).res.status, 200);
  assert.ok(await until(() => fs.existsSync(path.join(env.dir, 'heads', id(n) + '.head'))), 'Kopf gespeichert');
}

test('Stream: aus dem Zwischenspeicher ist bytegleich zum normalen Weg, mit und ohne Range', async () => {
  const files = FILES();
  const dir = tmp();
  const env = await setup({ files, dataDir: dir });
  env.dir = dir;
  const plain = await setup({ files });
  try {
    for (const n of [1, 2, 3, 4]) {
      const want = (await get(plain, n)).body;
      assert.ok(want.length === files[id(n)].length);
      await filled(env, n);
      env.seen.length = 0;
      const ranges = [null, 'bytes=0-', 'bytes=0-99', `bytes=0-${HEAD - 1}`, `bytes=0-${HEAD}`, `bytes=0-${HEAD + 12345}`, `bytes=0-${files[id(n)].length + 500}`, 'bytes=0-0'];
      for (const range of ranges) {
        const a = await get(env, n, range);
        const b = await get(plain, n, range);
        assert.equal(a.res.status, b.res.status, `${n} ${range}`);
        assert.ok(a.body.equals(b.body), `${n} ${range}: Bytes`);
        for (const h of ['content-range', 'content-length', 'content-type', 'accept-ranges', 'etag']) assert.equal(a.res.headers.get(h), b.res.headers.get(h), `${n} ${range}: ${h}`);
      }
      if (n === 1) assert.ok(a_equalsDefused(want, files[id(n)]), 'FLAC-Bild entschärft');
      // Ganz aus dem Speicher, wenn das Ende im Kopf liegt: keine Anfrage an Jellyfin
      const small = env.seen.filter((s) => s.range === 'bytes=0-99').length;
      assert.equal(small, 0);
    }
    // Anfrage ab Mitte des Kopfs (Chromium bei MP3 mit großem ID3-Tag): aus dem Speicher, der Rest ab HEAD von Jellyfin;
    // bytegleich zum normalen Weg, auch mit Ende im Kopf
    for (const range of ['bytes=70000-', 'bytes=70000-70099', `bytes=${HEAD - 1}-`]) {
      env.seen.length = 0;
      const a = await get(env, 1, range);
      const b = await get(plain, 1, range);
      assert.equal(a.res.status, 206, range);
      assert.ok(a.body.equals(b.body), `${range}: Bytes`);
      for (const h of ['content-range', 'content-length']) assert.equal(a.res.headers.get(h), b.res.headers.get(h), `${range}: ${h}`);
      assert.ok(env.seen.every((s) => s.range === `bytes=${HEAD}-`), `${range}: Jellyfin nur ab HEAD (${env.seen.map((s) => s.range)})`);
    }
    // Anfrage hinter dem Kopf: normaler Weg, unverändert durchgereicht
    env.seen.length = 0;
    const mid = await get(env, 1, `bytes=${HEAD + 100}-`);
    assert.equal(mid.res.status, 206);
    assert.deepEqual(env.seen.map((s) => s.range), [`bytes=${HEAD + 100}-`]);
    assert.ok(mid.body.equals(files[id(1)].subarray(HEAD + 100)));
    // M4A: moov hinter mdat mit Range ab dem gemerkten Atom-Anfang entschärft wie sonst
    const moovAt = files[id(3)].length - files[id(3)].subarray(files[id(3)].indexOf(Buffer.from('moov')) - 4).length;
    const a = await get(env, 3, `bytes=${moovAt}-`);
    const b = await get(plain, 3, `bytes=${moovAt}-`);
    assert.ok(a.body.equals(b.body));
    assert.ok(a.body.includes(Buffer.from('xovr')), 'covr entschärft');
  } finally {
    env.close();
    plain.close();
  }
});
const a_equalsDefused = (served, raw) => !served.equals(raw) && served.length === raw.length;

test('Stream aus dem Zwischenspeicher: der Rest wird gleichzeitig angefragt, ab HEAD', async () => {
  const files = FILES();
  const dir = tmp();
  const env = await setup({ files, dataDir: dir });
  env.dir = dir;
  try {
    await filled(env, 1);
    env.seen.length = 0;
    const got = await get(env, 1);
    assert.equal(got.res.status, 200);
    assert.equal(got.res.headers.get('content-length'), String(files[id(1)].length));
    assert.deepEqual(env.seen.map((s) => s.range), [`bytes=${HEAD}-`]);
    const ranged = await get(env, 1, `bytes=0-${HEAD + 99}`);
    assert.equal(ranged.res.headers.get('content-range'), `bytes 0-${HEAD + 99}/${files[id(1)].length}`);
    assert.equal(env.seen.at(-1).range, `bytes=${HEAD}-${HEAD + 99}`);
  } finally {
    env.close();
  }
});

test('Stream: Jellyfin mit anderer Größe bricht die Antwort ab und löscht den Eintrag', async () => {
  const files = FILES();
  const dir = tmp();
  let changed = false;
  const env = await setup({
    files,
    dataDir: dir,
    hook(req, res, file) {
      if (!changed || !req.headers.range) return false;
      const from = Number(/^bytes=(\d+)/.exec(req.headers.range)[1]);
      res.writeHead(206, { 'Content-Range': `bytes ${from}-${file.length}/${file.length + 1}`, 'Content-Length': file.length - from + 1 }).end(Buffer.alloc(file.length - from + 1));
      return true;
    },
  });
  env.dir = dir;
  try {
    await filled(env, 1);
    changed = true;
    await assert.rejects(get(env, 1));
    assert.ok(await until(() => !fs.existsSync(path.join(dir, 'heads', id(1) + '.head'))), 'Eintrag gelöscht');
    // Chromium fragt neu an: jetzt der normale Weg (Antwort von Jellyfin, ohne Eintrag)
    changed = false;
    assert.ok((await get(env, 1)).body.equals(await defused(files[id(1)], id(1))));
  } finally {
    env.close();
  }
});

test('Stream: bricht der Client ab, bricht auch die Anfrage an Jellyfin ab', async () => {
  const files = FILES();
  const dir = tmp();
  let hold = false;
  const env = await setup({
    files,
    dataDir: dir,
    hook(req, res) {
      if (!hold || !req.headers.range) return false;
      // antwortet nie
      return true;
    },
  });
  env.dir = dir;
  try {
    await filled(env, 1);
    hold = true;
    const abort = new AbortController();
    const pending = fetch(env.at + stream(1), { signal: abort.signal }).then((r) => r.arrayBuffer());
    pending.catch(() => {});
    assert.ok(await until(() => env.seen.some((s) => s.range === `bytes=${HEAD}-`)));
    abort.abort();
    assert.ok(await until(() => env.closed.some((u) => u.includes(id(1)))), 'Jellyfin-Anfrage abgebrochen');
    assert.equal(fs.existsSync(path.join(dir, 'heads', id(1) + '.head')), true, 'Eintrag bleibt');
  } finally {
    env.close();
  }
});

test('Mitschreiben: nur ein Lauf ab Byte 0 mit static=true schreibt, ein früh beendeter nicht', async () => {
  const files = FILES();
  const dir = tmp();
  const env = await setup({ files, dataDir: dir });
  env.dir = dir;
  try {
    // Range nur 0-99: nicht genug für einen Kopf
    await get(env, 1, 'bytes=0-99');
    // ab der Mitte: nie
    await get(env, 1, 'bytes=5000-');
    // ohne static=true: nichts
    await (await fetch(env.at + `/jf/Audio/${id(1)}/stream`)).arrayBuffer();
    await sleep(100);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'heads')), []);
    // Kopf wird nebenbei gespeichert, genau die entschärften Bytes
    await filled(env, 1);
    const cache = createHeadCache(path.join(dir, 'heads'));
    const entry = await cache.get(id(1));
    const want = await defused(files[id(1)], id(1));
    assert.ok(entry.bytes.equals(want.subarray(0, HEAD)));
    assert.equal(entry.meta.size, files[id(1)].length);
    // Zweimal dieselbe Datei gleichzeitig: ein Eintrag
    await filled(env, 2);
    assert.ok((await createHeadCache(path.join(dir, 'heads')).get(id(2))).bytes.equals(files[id(2)]), 'kleine Datei ganz');
    // mit Range 0-HEAD+10 reicht es auch
    await filled(env, 4);
  } finally {
    env.close();
  }
});

test('Mitschreiben bei Range 0-N über dem Kopf legt den Eintrag an', async () => {
  const files = FILES();
  const dir = tmp();
  const env = await setup({ files, dataDir: dir });
  try {
    assert.equal((await get(env, 1, `bytes=0-${HEAD + 10}`)).res.status, 206);
    assert.ok(await until(() => fs.existsSync(path.join(dir, 'heads', id(1) + '.head'))));
  } finally {
    env.close();
  }
});

test('/prefetch: prüft die Liste, antwortet sofort, holt höchstens zwei zugleich und lädt nichts doppelt', async () => {
  const files = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [id(10 + i), noise(HEAD + 4000, i)]));
  const dir = tmp();
  const waiting = [];
  let active = 0;
  let peak = 0;
  let hold = true;
  const env = await setup({
    files,
    dataDir: dir,
    hook(req, res, file) {
      if (!hold) return false;
      active++;
      peak = Math.max(peak, active);
      res.on('close', () => active--);
      waiting.push(() => {
        const from = Number(/^bytes=(\d+)/.exec(req.headers.range)[1]);
        const to = Number(/-(\d+)$/.exec(req.headers.range)[1]);
        res.writeHead(206, { 'Content-Range': `bytes ${from}-${to}/${file.length}`, 'Content-Length': to - from + 1, 'Content-Type': 'audio/test' }).end(file.subarray(from, to + 1));
      });
      return true;
    },
  });
  const post = (ids) => fetch(env.at + '/prefetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
  try {
    assert.equal((await post(Array.from({ length: 61 }, (_, i) => id(i)))).status, 400);
    assert.equal((await post([id(10), 'nicht-hex'])).status, 400);
    assert.equal((await post('x')).status, 400);
    const ids = Array.from({ length: 6 }, (_, i) => id(10 + i));
    assert.equal((await post([...ids, ...ids])).status, 202);
    await sleep(100);
    assert.equal(env.seen.length, 2, 'zwei zugleich');
    assert.equal(env.seen[0].range, `bytes=0-${HEAD - 1}`);
    while (waiting.length || env.seen.length < 6) {
      waiting.shift()?.();
      await sleep(20);
    }
    assert.ok(await until(() => fs.readdirSync(path.join(dir, 'heads')).length === 6));
    assert.equal(peak, 2);
    assert.equal(new Set(env.seen.map((s) => s.id)).size, 6);
    // schon vorhanden: nichts mehr
    hold = false;
    await post(ids);
    await sleep(100);
    assert.equal(env.seen.length, 6);
    // Aus dem vorgeladenen Kopf wird abgespielt, bytegleich
    const cached = await get(env, 10);
    assert.ok(cached.body.equals(await defused(files[id(10)], id(10))));
  } finally {
    env.close();
  }
});

test('Ohne Datenordner (Handy): kein Zwischenspeicher, /prefetch antwortet 204, Stream wie bisher', async () => {
  const files = FILES();
  const env = await setup({ files });
  try {
    const res = await fetch(env.at + '/prefetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [id(1)] }) });
    assert.equal(res.status, 204);
    await sleep(50);
    assert.equal(env.seen.length, 0);
    assert.ok((await get(env, 1)).body.equals(await defused(files[id(1)], id(1))));
  } finally {
    env.close();
  }
});
