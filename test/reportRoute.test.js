// Aufruf: node --test test/reportRoute.test.js
// Die Meldung an Jellyfin (Start, Stand, Ende): Die Route sagt ehrlich, ob Jellyfin sie angenommen hat. Davon hängt ab,
// ob der Player einen Titel zählt oder nachmeldet.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });

// jellyfin: Status, mit dem Jellyfin auf Sessions/Playing antwortet (0 = Verbindung kappen, null = Jellyfin gar nicht da)
async function report(jellyfin, event = 'stop') {
  const seen = [];
  const upstream = jellyfin === null ? null : await listen((req, res) => {
    seen.push(req.url);
    req.resume();
    if (!jellyfin) return req.socket.destroy();
    res.writeHead(jellyfin, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  // Ohne Jellyfin: eine Adresse, unter der nichts lauscht
  const dead = await listen(() => {});
  const deadUrl = `http://127.0.0.1:${dead.address().port}`;
  dead.close();
  const url = upstream ? `http://127.0.0.1:${upstream.address().port}` : deadUrl;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const music = createMusic(store, url, { enrichAll: (data) => data, start() {} });
  const app = express();
  app.use(express.json());
  app.use('/music', music.router);
  const server = await listen(app);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/music/report/${event}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'b'.repeat(32), positionMs: 1000, paused: false }),
    });
    return { status: res.status, body: await res.json(), seen };
  } finally {
    server.close();
    upstream?.close();
    upstream?.closeAllConnections();
  }
}

test('Jellyfin nimmt an: ok', async () => {
  const got = await report(204);
  assert.equal(got.status, 200);
  assert.deepEqual(got.body, { ok: true });
  assert.deepEqual(got.seen, ['/Sessions/Playing/Stopped']);
});

test('Jellyfin antwortet 500: 502 statt ok, damit der Player nachmeldet', async () => {
  const got = await report(500);
  assert.equal(got.status, 502);
  assert.equal(got.body.ok, false);
});

test('Jellyfin ist weg: 502 statt ok', async () => {
  assert.equal((await report(null)).status, 502);
  assert.equal((await report(0)).status, 502);
});

test('Zugang kurz abgelehnt oder zu viele Anfragen: auch später nochmal', async () => {
  for (const status of [401, 403, 429]) assert.equal((await report(status)).status, 502, String(status));
});

test('Titel gelöscht (404): endgültig, kein Nachmelden', async () => {
  const got = await report(404, 'start');
  assert.equal(got.status, 404);
  assert.equal(got.body.ok, false);
});
