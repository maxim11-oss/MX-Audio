// Aufruf: node --test test/jellyfinTrouble.test.js
// Jellyfin startet neu, hängt oder antwortet mit Fehlern: Was der eigene Server (server/music.js) daraus macht.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createMusic } from '../server/music.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const SONG = 'b'.repeat(32);
const IMAGE = `/music/jf/Items/${SONG}/Images/Primary?tag=1`;

// jellyfin(req, res) spielt den Server; run(url, seen) fragt den eigenen Server
async function stage(jellyfin, options, run) {
  const seen = [];
  const upstream = await listen((req, res) => {
    seen.push(req.url);
    jellyfin(req, res);
  });
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const music = createMusic(store, url, { enrichAll: (data) => data, start() {} }, 'PC', null, { log() {}, ...options });
  const app = express();
  app.use('/music', music.router);
  const server = await listen(app);
  try {
    await run(`http://127.0.0.1:${server.address().port}`, seen);
  } finally {
    for (const one of [server, upstream]) {
      one.close();
      one.closeAllConnections();
    }
  }
}

test('Cover: nur ein echtes Bild wird lange gemerkt, „kein Cover“ eine Stunde, eine Störung nie', async () => {
  for (const status of [200, 404, 500, 503]) {
    const answer = (req, res) => res.writeHead(status, { 'Content-Type': status === 200 ? 'image/png' : 'text/plain' }).end('x');
    await stage(answer, {}, async (url) => {
      const res = await fetch(url + IMAGE);
      await res.text();
      assert.equal(res.status, status);
      assert.equal(res.headers.get('cache-control'), { 200: 'private, max-age=31536000, immutable', 404: 'private, max-age=3600' }[status] || 'no-store', String(status));
      // Ohne Kennung (tag) kann unter derselben Adresse später ein anderes Bild stehen
      const plain = await fetch(url + IMAGE.split('?')[0]);
      await plain.text();
      if (status === 200) assert.equal(plain.headers.get('cache-control'), 'private, max-age=604800');
    });
  }
});

test('Cover: antwortet Jellyfin nie, kommt bald ein Fehler, und Jellyfin wird nur einmal gefragt', { timeout: 5000 }, async () => {
  await stage(() => {}, { imageMs: 200 }, async (url, seen) => {
    const res = await fetch(url + IMAGE);
    assert.equal(res.status, 502);
    assert.equal(seen.length, 1);
  });
});

test('Cover: verstummt Jellyfin mitten im Bild, endet die Antwort', { timeout: 5000 }, async () => {
  const half = (req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': 1000 });
    res.write('halb');
  };
  await stage(half, { imageMs: 200 }, async (url) => {
    const res = await fetch(url + IMAGE);
    await assert.rejects(res.arrayBuffer());
  });
});

test('Liste: Eine hängende Anfrage gibt auf, die nächste fragt neu und klappt', { timeout: 5000 }, async () => {
  let n = 0;
  const once = (req, res) => {
    if (++n === 1) return undefined;
    // Beim zweiten Mal kommen die Kopfzeilen, aber der Inhalt bleibt stecken
    if (n === 2) return res.writeHead(200, { 'Content-Type': 'application/json' }).write('{"Items":');
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"Items":[]}');
  };
  await stage(once, { listMs: 150 }, async (url) => {
    const ask = async () => {
      const res = await fetch(`${url}/music/jf/Items?userId=me`);
      return [res.status, await res.json()];
    };
    const down = [502, { error: 'Jellyfin ist nicht erreichbar.' }];
    assert.deepEqual(await ask(), down);
    assert.deepEqual(await ask(), down);
    assert.deepEqual(await ask(), [200, { Items: [] }]);
  });
});

test('Song: Ein 503 beim Neustart wirft den gemerkten Anfang nicht weg, eine geänderte Datei schon', async () => {
  const size = 600 * 1024;
  const file = Buffer.alloc(size, 1);
  for (const [second, kept] of [[503, true], [404, false]]) {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jf-trouble-'));
    let status = 206;
    const audio = (req, res) => {
      if (!req.url.startsWith('/Audio/')) return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
      if (status !== 206) return res.writeHead(status).end();
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0);
      res.writeHead(req.headers.range ? 206 : 200, { 'Content-Type': 'audio/mpeg', 'Content-Length': size - from, ...(req.headers.range ? { 'Content-Range': `bytes ${from}-${size - 1}/${size}` } : {}) });
      return res.end(file.subarray(from));
    };
    await stage(audio, { dataDir }, async (url) => {
      const song = `${url}/music/jf/Audio/${SONG}/stream?static=true`;
      const head = path.join(dataDir, 'heads', `${SONG}.head`);
      await (await fetch(song)).arrayBuffer();
      for (let i = 0; i < 100 && !fs.existsSync(head); i++) await new Promise((r) => setTimeout(r, 10));
      assert.ok(fs.existsSync(head));
      status = second;
      await fetch(song).then((res) => res.arrayBuffer()).catch(() => null);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(fs.existsSync(head), kept, String(second));
    });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
