// Aufruf: node --test test/logout.test.js
// Abmelden (POST /music/disconnect): Der Zugang wird auch bei Jellyfin ungültig, und die App wartet nie darauf.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });

// jellyfin(req, res) spielt den Server; null: Unter der Adresse antwortet niemand
async function stage(jellyfin, run, session = { token: 'geheim', userId: 'a'.repeat(32), userName: 'x' }) {
  const seen = [];
  const upstream = await listen((req, res) => {
    seen.push({ line: `${req.method} ${req.url}`, auth: req.headers.authorization });
    jellyfin?.(req, res);
  });
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const stop = (server) => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  if (!jellyfin) await stop(upstream);
  const saved = [];
  const store = { data: { server: url, jellyfin: session, deviceId: 'd' }, save: () => saved.push(JSON.stringify(store.data)) };
  const app = express();
  app.use('/music', createMusic(store, url, { enrichAll: (data) => data, start() {} }).router);
  const server = await listen(app);
  const logout = async () => {
    const started = Date.now();
    const res = await fetch(`http://127.0.0.1:${server.address().port}/music/disconnect`, { method: 'POST' });
    assert.deepEqual([res.status, await res.json()], [200, { connected: false }]);
    assert.ok(Date.now() - started < 1000, `${Date.now() - started} ms`);
    // Hier ist der Zugang in jedem Fall weg, auch auf der Platte
    assert.equal(store.data.jellyfin, null);
    assert.ok(!saved.at(-1).includes('geheim'));
  };
  try {
    await run(logout, seen);
  } finally {
    await stop(server);
    if (jellyfin) await stop(upstream);
  }
}
const settle = async (done) => {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
};

test('Abmelden macht den Zugang bei Jellyfin ungültig, genau einmal', async () => {
  await stage((req, res) => res.writeHead(204).end(), async (logout, seen) => {
    await logout();
    await settle(() => seen.length);
    // Zweites Abmelden: kein Zugang mehr da, also auch keine Anfrage
    await logout();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(seen.map((one) => one.line), ['POST /Sessions/Logout']);
    assert.match(seen[0].auth, /DeviceId="d".*Token="geheim"/);
  });
});

test('Abmelden klappt sofort, auch wenn Jellyfin weg ist, hängt oder ablehnt', async () => {
  const cases = [null, () => {}, (req, res) => res.writeHead(500).end('kaputt'), (req, res) => res.writeHead(401).end()];
  for (const jellyfin of cases) {
    await stage(jellyfin, async (logout, seen) => {
      await logout();
      if (jellyfin) await settle(() => seen.length);
      if (jellyfin) assert.equal(seen.length, 1);
      // Ein unbehandelter Fehler aus dem Hintergrund ließe den Test hier scheitern
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  }
});
