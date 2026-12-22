// Verbindungen offen halten, Cover nachfragen statt neu laden, Stand des Einlesens ohne Titel.
// Aufruf: node --test test/serverTakt.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { keepConnections } from '../server/keepAlive.js';
import { createLocalMusic } from '../server/localMusic.js';
import { createMusic } from '../server/music.js';

const ID = 'b'.repeat(32);
const close = (server) => {
  server.close();
  server.closeAllConnections?.();
};

test('eine ruhende Verbindung zu Jellyfin bleibt über die 4 s von fetch hinaus offen', async () => {
  let connections = 0;
  const sockets = new Set();
  // Wie Jellyfin: hält die Verbindung, nennt aber keine Frist (Nodes eigener Server täte das)
  const server = net.createServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('data', () => socket.write('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}'));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  assert.equal(keepConnections(), true);
  await (await fetch(url)).text();
  await new Promise((resolve) => setTimeout(resolve, 6000));
  await (await fetch(url)).text();
  assert.equal(connections, 1);
  sockets.forEach((socket) => socket.destroy());
  server.close();
});

test('Verbindungen: greift auch vor der ersten Anfrage', () => {
  const file = new URL('../server/keepAlive.js', import.meta.url).href;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `import(${JSON.stringify(file)}).then((m) => console.log(m.keepConnections()))`], { encoding: 'utf8' });
  assert.equal(out.trim(), 'true');
});

test('Cover: Nachfrage mit Kennung geht an Jellyfin, 304 kommt ohne Inhalt zurück', async () => {
  let status = 200;
  const asked = [];
  const jellyfin = http.createServer((req, res) => {
    asked.push(req.headers);
    if (status !== 200) return res.writeHead(status).end();
    if (req.headers['if-none-match'] === '"v1"') return res.writeHead(304, { ETag: '"v1"' }).end();
    res.writeHead(200, { 'Content-Type': 'image/jpeg', ETag: '"v1"' }).end('bild');
  });
  await new Promise((resolve) => jellyfin.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${jellyfin.address().port}`;
  const store = { data: { server: base, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const app = express();
  app.use('/music', createMusic(store, base, { enrichAll: (data) => data, start() {} }).router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const get = async (query, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/music/jf/Items/${ID}/Images/Primary?${query}`, { headers });
    return { status: res.status, cache: res.headers.get('cache-control'), body: await res.text() };
  };
  try {
    assert.deepEqual(await get('quality=80'), { status: 200, cache: 'private, max-age=604800', body: 'bild' });
    assert.deepEqual(await get('quality=80&tag=x'), { status: 200, cache: 'private, max-age=31536000, immutable', body: 'bild' });
    assert.deepEqual(await get('quality=80', { 'If-None-Match': '"v1"' }), { status: 304, cache: 'private, max-age=604800', body: '' });
    assert.equal(asked.at(-1)['if-none-match'], '"v1"');
    status = 404;
    assert.equal((await get('quality=80')).cache, 'private, max-age=3600');
    status = 500;
    assert.equal((await get('quality=80&tag=x')).cache, 'no-store');
  } finally {
    close(server);
    close(jellyfin);
  }
});

test('Lokale Musik: der Stand des Einlesens kommt ohne Titel', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'takt-'));
  const app = express();
  app.use('/local', createLocalMusic({ data: {}, save() {} }, dir).router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/local/status`);
    assert.deepEqual(await res.json(), { scanning: false, scannedAt: null });
  } finally {
    close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
