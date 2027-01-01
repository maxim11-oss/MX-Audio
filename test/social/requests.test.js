// Anfragen mit Stand im Dienst (social/requestBook.js) über seine Routen, mit Lidarr und Jellyfin als Attrappe.
// Aufruf: node --test test/social/requests.test.js
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { dispose, startMock, startService } from './helpers.js';

const id = (n) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
const wish = (n, extra) => ({ id: id(n), title: `Album ${n}`, artist: 'Band', ...extra });
let mock;
let service;
let queue = [];
const lidarr = http.createServer((req, res) => {
  const send = (status, body) => (res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' }), res.end(JSON.stringify(body)));
  if (req.url.startsWith('/api/v1/queue')) return queue ? send(200, { records: queue }) : send(500, { message: 'kaputt' });
  const wanted = /foreignAlbumId=([0-9a-f-]+)/.exec(req.url)?.[1];
  return send(200, wanted ? [{ foreignAlbumId: wanted, monitored: true, statistics: { trackFileCount: 0, totalTrackCount: 9 } }] : []);
});
const start = (dir) => startService(mock, { dir, env: { LIDARR_URL: `http://127.0.0.1:${lidarr.address().port}`, LIDARR_API_KEY: 'ab'.repeat(16) } });
const states = async (who) => Object.fromEntries((await service.get(who, '/requests')).body.requests.map((one) => [one.title, one.state]));

before(async () => {
  await new Promise((resolve) => lidarr.listen(0, '127.0.0.1', resolve));
  mock = await startMock();
  service = await start();
});
after(async () => {
  await dispose(service);
  await mock.close();
  lidarr.close();
});

test('Anfragen: angefragt, lädt, Problem, nach dem Ankommen da und gesehen; jedes Konto nur seine', async () => {
  queue = [
    { album: { foreignAlbumId: id(2) }, status: 'downloading', size: 10, sizeleft: 4 },
    { album: { foreignAlbumId: id(3) }, status: 'completed', trackedDownloadStatus: 'warning', statusMessages: [{ messages: ['No files found are eligible for import'] }] },
  ];
  const added = await service.post('alice', '/requests', { requests: [wish(1), wish(2), wish(3), { id: 'quatsch' }] });
  assert.deepEqual([added.status, added.body], [200, { added: 3 }]);
  assert.deepEqual(await states('alice'), { 'Album 1': 'requested', 'Album 2': 'loading', 'Album 3': 'problem' });
  assert.deepEqual(await states('bob'), {});
  assert.equal((await service.get(null, '/requests')).status, 401);

  // Neustart: Die Liste bleibt, und die zwischengespeicherten Antworten sind weg. Die Warteschlange ist jetzt defekt
  await service.stop();
  queue = null;
  mock.state.albums = [{ Id: 'j1', Name: 'Album 1', AlbumArtist: 'Band', ChildCount: 9 }, { Id: 'j2', Name: 'Anders', AlbumArtist: 'Band', ChildCount: 9, ProviderIds: { MusicBrainzReleaseGroup: id(2) } }];
  service = await start(service.dir);
  assert.deepEqual(await states('alice'), { 'Album 1': 'here', 'Album 2': 'here', 'Album 3': 'requested' });

  await service.del('bob', `/requests/${id(1)}`);
  await service.post('bob', '/requests/seen', { ids: [id(1)] });
  await service.post('alice', '/requests/seen', { ids: [id(2), id(3)] });
  const list = (await service.get('alice', '/requests')).body.requests;
  assert.deepEqual(Object.fromEntries(list.map((one) => [one.title, one.seen])), { 'Album 1': false, 'Album 2': true, 'Album 3': false });
  await service.del('alice', `/requests/${id(3)}`);
  assert.equal(Object.keys(await states('alice')).length, 2);
});
