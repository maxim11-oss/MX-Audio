// Aufruf: node --test test/streamGuard.test.js
// Hängende Musik-Streams zwischen eigenem Server und Jellyfin (12.12., PC eines Freundes): Ohne Frist wartete fetch bis zu
// 300 s, so lange stand der Ton. Nachgestellt mit einem Jellyfin, das nicht antwortet oder mitten im Titel verstummt.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable, PassThrough, pipeline } from 'node:stream';
import express from 'express';
import { fetchWithDeadline, guardIdle } from '../server/streamGuard.js';
import { createMusic } from '../server/music.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const stop = (server) => {
  server.closeAllConnections?.();
  server.close();
};

test('fetchWithDeadline: antwortet Jellyfin nicht, gibt es nach der Frist einen neuen Versuch', async () => {
  let calls = 0;
  const server = await listen((req, res) => {
    calls += 1;
    // Erster Versuch: nie eine Antwort (wie eine tote Verbindung), zweiter: sofort
    if (calls === 1) return;
    res.end('ok');
  });
  const timeouts = [];
  const started = Date.now();
  try {
    const res = await fetchWithDeadline(`http://127.0.0.1:${server.address().port}/`, {}, { headersMs: 300, onTimeout: (attempt) => timeouts.push(attempt) });
    assert.equal(await res.text(), 'ok');
    assert.equal(calls, 2);
    assert.deepEqual(timeouts, [1]);
    assert.ok(Date.now() - started < 2000);
  } finally {
    stop(server);
  }
});

test('fetchWithDeadline: die Frist gilt nur bis zu den Kopfzeilen, ein langsamer Inhalt läuft durch', async () => {
  const server = await listen((req, res) => {
    res.writeHead(200);
    res.write('a');
    setTimeout(() => res.end('b'), 600);
  });
  try {
    const res = await fetchWithDeadline(`http://127.0.0.1:${server.address().port}/`, {}, { headersMs: 200 });
    assert.equal(await res.text(), 'ab');
  } finally {
    stop(server);
  }
});

test('fetchWithDeadline: Abbruch von außen beendet ohne neuen Versuch', async () => {
  let calls = 0;
  const server = await listen(() => {
    calls += 1;
  });
  try {
    const outside = new AbortController();
    setTimeout(() => outside.abort(), 100);
    assert.equal(await fetchWithDeadline(`http://127.0.0.1:${server.address().port}/`, {}, { signal: outside.signal, headersMs: 5000 }), null);
    assert.equal(calls, 1);
  } finally {
    stop(server);
  }
});

test('guardIdle: verstummt die Quelle, obwohl gelesen wird, endet die Antwort', async () => {
  const source = new Readable({ read() {} });
  const res = new PassThrough();
  res.resume();
  let idle = null;
  pipeline(source, res, () => {});
  guardIdle(source, res, { idleMs: 200, tickMs: 50, onIdle: (bytes) => (idle = bytes) });
  source.push(Buffer.alloc(10));
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(idle, 10);
  assert.equal(res.destroyed, true);
});

test('guardIdle: liest Chromium nicht (Gegendruck), wird gewartet', async () => {
  const source = new Readable({ read() {}, highWaterMark: 4 });
  const res = new PassThrough({ highWaterMark: 4 });
  // Niemand liest res: Die Leitung staut sich, die Quelle wird angehalten
  let idle = false;
  pipeline(source, res, () => {});
  guardIdle(source, res, { idleMs: 150, tickMs: 30, onIdle: () => (idle = true) });
  source.push(Buffer.alloc(64));
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(idle, false);
  assert.equal(res.destroyed, false);
  source.destroy();
});

// Ganzer Weg durch den eigenen Server: Jellyfin schickt den Anfang und verstummt. Vorher hing die Antwort an
// Chromium bis zu 5 Minuten offen, jetzt bricht sie nach der Frist ab (Chromium fragt den Rest dann neu an)
test('Stream-Route: Jellyfin verstummt mitten im Titel, die Antwort bricht nach der Frist ab', { timeout: 40000 }, async () => {
  const id = 'c'.repeat(32);
  const upstream = await listen((req, res) => {
    req.resume();
    res.writeHead(206, { 'Content-Type': 'audio/mpeg', 'Content-Length': '100000', 'Content-Range': 'bytes 0-99999/100000', 'Accept-Ranges': 'bytes' });
    res.write(Buffer.alloc(1000));
    // danach nichts mehr, Verbindung bleibt offen
  });
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const lines = [];
  const music = createMusic(store, url, { enrichAll: (data) => data, start() {} }, 'PC', null, { log: (line) => lines.push(line) });
  const app = express();
  app.use('/music', music.router);
  const server = await listen(app);
  const started = Date.now();
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/music/jf/Audio/${id}/stream?static=true&fresh=x1`, { headers: { Range: 'bytes=0-' } });
    assert.equal(res.status, 206);
    await assert.rejects(res.arrayBuffer());
    const took = Date.now() - started;
    assert.ok(took >= 19000 && took < 30000, `abgebrochen nach ${took} ms`);
    assert.ok(lines.some((line) => line.startsWith('[Wiedergabe] Server: Stream cccccccc bekommt seit 20 s keine Daten')), lines.join('\n'));
  } finally {
    stop(server);
    stop(upstream);
  }
});

// Die Probe nach einem Fehler (useTrouble.js) fragt mit fresh: Sie darf nicht aus dem Anfangs-Speicher beantwortet
// werden. Sonst meldete der Server „206“, obwohl Jellyfin weg ist, und der Player hielt den Titel für kaputt und sprang
// zum nächsten (Oberflächentest „nach kurzem Ausfall“, 12.12.)
test('Stream-Route: fresh geht am Anfangs-Speicher vorbei bis zu Jellyfin', { timeout: 20000 }, async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const id = 'd'.repeat(32);
  const file = Buffer.alloc(800 * 1024, 7);
  let down = false;
  const upstream = await listen((req, res) => {
    req.resume();
    if (down) return req.socket.destroy();
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const start = m ? Number(m[1]) : 0;
    const end = m?.[2] ? Number(m[2]) : file.length - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'audio/mpeg', 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', ...(m && { 'Content-Range': `bytes ${start}-${end}/${file.length}` }) });
    res.end(file.subarray(start, end + 1));
  });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-fresh-'));
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const music = createMusic(store, url, { enrichAll: (data) => data, start() {} }, 'PC', null, { dataDir, log: () => {} });
  const app = express();
  app.use('/music', music.router);
  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}/music/jf/Audio/${id}/stream?static=true`;
  try {
    // Einmal ganz durch: Der Anfang landet im Speicher
    assert.equal((await (await fetch(base)).arrayBuffer()).byteLength, file.length);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(dataDir, 'heads')); i++) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 200));
    down = true;
    // Ohne fresh antwortet der Speicher (so soll es beim normalen Abspielen sein) …
    assert.equal((await fetch(base, { headers: { Range: 'bytes=0-0' } })).status, 206);
    // … mit fresh fragt der Server Jellyfin und meldet ehrlich, dass es weg ist
    assert.equal((await fetch(`${base}&fresh=x2`, { headers: { Range: 'bytes=0-0' } })).status, 502);
  } finally {
    stop(server);
    stop(upstream);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
