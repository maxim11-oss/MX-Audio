import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, assertNoPlayback, USERS, PLAYLISTS } from './helpers.js';

const { alice, bob } = USERS;
const [P1] = PLAYLISTS;
const ITEMS = [
  { title: 'Da', artist: 'Band A', album: 'Eins', id: '7'.repeat(32) },
  { title: 'Fehlt', artist: 'Band B', album: 'Zwei', id: null },
];
let mock;
let service;
before(async () => {
  mock = await startMock();
  mock.addPlaylist(P1, alice, 'Alices Liste');
  service = await startService(mock);
});
after(async () => {
  await dispose(service);
  assertNoPlayback(mock, assert);
  await mock.close();
});

test('Wunschliste: Eigentümer schreibt, Freund mit Freigabe liest nur, Fremde sehen nichts', async () => {
  const route = `/wishlists/${P1}`;
  mock.state.playlists.get(P1).shares.set(bob.id, false);

  assert.deepEqual((await service.get('alice', route)).body, { at: 0, items: [], canEdit: true });
  const written = await service.put('alice', route, { at: 1000, items: ITEMS });
  assert.equal(written.status, 200);
  assert.deepEqual(written.body.items, ITEMS);

  const friend = await service.get('bob', route);
  assert.deepEqual([friend.status, friend.body.canEdit, friend.body.items], [200, false, ITEMS]);
  assert.equal((await service.put('bob', route, { at: 2000, items: [] })).status, 403);
  assert.equal((await service.get('carol', route)).status, 404);
  assert.equal((await service.put('carol', route, { at: 2000, items: [] })).status, 404);
  assert.deepEqual(service.readJson('wishlists.json')[P1].items, ITEMS);
});

test('Wunschliste: der neuere Stand gewinnt, ein leerer oder älterer nie', async () => {
  const route = `/wishlists/${P1}`;
  const send = async (at, items) => (await service.put('alice', route, { at, items })).body;
  const [first, second] = [[ITEMS[0]], [ITEMS[1]]];
  await send(5000, first);
  assert.deepEqual((await send(6000, second)).items, second);
  assert.deepEqual((await send(4000, first)).items, second);
  assert.deepEqual(await send(7000, []), { at: 6000, items: second, canEdit: true });
});

test('Wunschliste: ungültige Anfragen und Anfragen ohne Anmeldung', async () => {
  assert.equal((await service.put('alice', `/wishlists/${P1}`, { items: ITEMS })).status, 400);
  assert.equal((await service.put('alice', `/wishlists/${P1}`, { at: 5, items: 'x' })).status, 400);
  assert.equal((await service.get('alice', '/wishlists/kaputt')).status, 404);
  assert.equal((await service.get(null, `/wishlists/${P1}`)).status, 401);
});
