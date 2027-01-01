// Anfragen aus den Regalen (POST /requests/wish) und der Text bei defekter Warteschlange, mit Lidarr als Attrappe.
// Aufruf: node --test test/requestWish.test.js
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createRequests } from '../server/requests.js';

const ID = '11111111-1111-4111-8111-111111111111';
const posted = [];
const neu = { id: 7, foreignAlbumId: ID, title: 'Neu', monitored: true, releaseDate: '2026-12-18T00:00:00Z', artist: { artistName: 'Band' }, images: [], statistics: { trackFileCount: 0, totalTrackCount: 9 } };
const lidarr = http.createServer((req, res) => {
  const send = (status, body) => (res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' }), res.end(JSON.stringify(body)));
  const route = req.url.replace('/api/v1/', '');
  req.resume();
  if (req.method !== 'GET') return posted.push(`${req.method} ${route}`), send(200, {});
  if (route.startsWith('search')) return send(200, [{ album: { ...neu, title: 'Neuland', foreignAlbumId: 'falsch' } }, { album: neu }]);
  if (route.startsWith('album?')) return send(200, [neu]);
  if (route.startsWith('queue')) return send(500, { message: 'Object reference not set to an instance of an object' });
  return send(200, [{ id: 1, path: '/musik', name: 'x' }]);
});
await new Promise((resolve) => lidarr.listen(0, '127.0.0.1', resolve));
const store = { data: { jellyfin: { userId: 'ich' } }, save() {} };
const app = express();
app.use(express.json());
app.use('/', createRequests(store, { url: `http://127.0.0.1:${lidarr.address().port}`, apiKey: 'test' }, { call: async () => null }, async () => ({ Items: [], TotalRecordCount: 0 })).router);
const server = await new Promise((resolve) => {
  const started = app.listen(0, '127.0.0.1', () => resolve(started));
});
after(() => [server, lidarr].forEach((one) => (one.close(), one.closeAllConnections())));
const call = async (route, body, method = body ? 'POST' : 'GET') => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method, headers: { 'Content-Type': 'application/json', Connection: 'close' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test('Anfragen aus dem Regal: nur das gemeinte Album, und es steht danach in der eigenen Liste', async () => {
  const miss = await call('/wish', { artist: 'Andere', title: 'Neu' });
  assert.equal(miss.status, 404);
  assert.match(miss.body.error, /kennt das Album noch nicht/);
  assert.deepEqual(posted, []);
  assert.equal((await call('/wish', { artist: 'Band' })).status, 400);

  const done = await call('/wish', { artist: 'Band', title: 'Neu', image: 'https://bild/neu.jpg' });
  assert.deepEqual(done.body, { ok: true, id: ID, title: 'Neu' });
  assert.deepEqual(posted, ['PUT album/monitor', 'POST command']);
  const [entry] = (await call('/mine')).body.requests;
  assert.deepEqual([entry.title, entry.state, entry.image], ['Neu', 'requested', 'https://bild/neu.jpg']);
  assert.match(entry.text, /nicht zu erfahren/);

  await call(`/mine/${ID}`, null, 'DELETE');
  assert.deepEqual((await call('/mine')).body.requests, []);
});

test('Defekte Warteschlange: verständlicher Text statt Lidarrs Fehler', async () => {
  const { status, body } = await call('/queue');
  assert.equal(status, 502);
  assert.equal(body.error, 'Lidarr kann gerade nicht sagen, was lädt. Anfragen geht trotzdem.');
});
