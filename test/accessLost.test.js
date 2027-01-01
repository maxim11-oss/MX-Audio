// Aufruf: node --test test/accessLost.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });

// items: Antwort auf die Liste, me: Antwort auf die Nachfrage, ob der Zugang noch gilt (0 = Verbindung kappen)
async function ask({ items, me, info = 200 }) {
  const jellyfin = await listen((req, res) => {
    const status = req.url.startsWith('/Users/Me') ? me : req.url.startsWith('/System/Info/Public') ? info : items;
    if (!status) return req.socket.destroy();
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end('{"Items":[],"Version":"10.11.0"}');
  });
  const url = `http://127.0.0.1:${jellyfin.address().port}`;
  let saves = 0;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save: () => (saves += 1) };
  const music = createMusic(store, url, { enrichAll: (data) => data, start() {} });
  const app = express();
  app.use('/music', music.router);
  const server = await listen(app);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/music/jf/Items?userId=me`);
    await res.text();
    return { status: res.status, signedIn: Boolean(store.data.jellyfin), saves };
  } finally {
    server.close();
    jellyfin.close();
    jellyfin.closeAllConnections();
  }
}

test('ein einzelnes 401 meldet nicht ab, wenn der Zugang noch gilt', async () => {
  assert.deepEqual(await ask({ items: 401, me: 200 }), { status: 503, signedIn: true, saves: 0 });
});

test('Nachfrage ohne klare Antwort: angemeldet bleiben', async () => {
  for (const me of [0, 500, 503]) assert.deepEqual(await ask({ items: 401, me }), { status: 503, signedIn: true, saves: 0 }, String(me));
});

test('lehnt Jellyfin den Zugang ausdrücklich ab, kommt das Anmeldeformular', async () => {
  assert.deepEqual(await ask({ items: 401, me: 401 }), { status: 401, signedIn: false, saves: 1 });
});

test('ein Proxy, der alles mit 401 beantwortet, meldet nicht ab', async () => {
  for (const info of [0, 401, 503]) assert.deepEqual(await ask({ items: 401, me: 401, info }), { status: 503, signedIn: true, saves: 0 }, String(info));
});

test('normale Antworten gehen durch', async () => {
  assert.deepEqual(await ask({ items: 200, me: 401 }), { status: 200, signedIn: true, saves: 0 });
});
