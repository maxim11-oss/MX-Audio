import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, befriend, assertNoPlayback, pause, USERS, TRACKS } from './helpers.js';
import { nowChanged } from '../../social/jam.js';

const { alice, bob } = USERS;
let mock;
const services = [];
before(async () => {
  mock = await startMock();
});
after(async () => {
  for (const service of services) await dispose(service);
  assertNoPlayback(mock, assert);
  await mock.close();
});
const fresh = async () => {
  const service = await startService(mock, { env: { WAIT_MS: '300' } });
  services.push(service);
  return service;
};
const track = { ...TRACKS.one, durationMs: 180000 };

// alice startet, bob (Freund) tritt bei
async function jamWithBob() {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const started = await s.post('alice', '/v1/jam');
  assert.equal(started.status, 200);
  const id = started.body.jam.id;
  assert.equal((await s.post('bob', `/v1/jams/${id}/join`)).status, 200);
  return { s, id };
}

test('Jam: starten, nur Freunde sehen und betreten sie', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const { jam } = (await s.post('alice', '/v1/jam')).body;
  assert.equal(jam.host.id, alice.id);
  assert.equal(jam.isHost, true);
  assert.deepEqual(jam.members, []);
  assert.deepEqual(jam.queue, []);
  assert.equal(jam.now, null);
  // Nochmal starten ändert nichts
  assert.equal((await s.post('alice', '/v1/jam')).body.jam.id, jam.id);

  const bobView = (await s.get('bob', '/v1/jam')).body;
  assert.equal(bobView.jam, null);
  assert.deepEqual(bobView.open.map((o) => [o.id, o.host.id, o.members]), [[jam.id, alice.id, 0]]);

  const carolView = (await s.get('carol', '/v1/jam')).body;
  assert.deepEqual(carolView.open, [], 'Carol ist keine Freundin');
  assert.equal((await s.post('carol', `/v1/jams/${jam.id}/join`)).status, 404);
  assert.equal((await s.post('bob', '/v1/jams/kaputt/join')).status, 404);

  const joined = (await s.post('bob', `/v1/jams/${jam.id}/join`)).body.jam;
  assert.equal(joined.isHost, false);
  assert.deepEqual(joined.members, [{ id: bob.id, name: 'Bob' }]);
  assert.equal((await s.get('bob', '/v1/jam')).body.jam.id, jam.id);
});

test('Jam: Wunsch, Gastgeber übernimmt ihn und meldet die Wiedergabe', async () => {
  const { s, id } = await jamWithBob();
  const added = await s.post('bob', `/v1/jams/${id}/queue`, { track });
  assert.equal(added.status, 200);
  const { queue } = (await s.get('alice', '/v1/jam')).body.jam;
  assert.equal(queue.length, 1);
  assert.equal(queue[0].track.id, TRACKS.one.id);
  assert.deepEqual(queue[0].by, { id: bob.id, name: 'Bob' });

  const reported = await s.put('alice', `/v1/jams/${id}/now`, { taken: [queue[0].key], now: { track, positionMs: 1000, playing: true } });
  assert.equal(reported.status, 200);
  const seen = (await s.get('bob', '/v1/jam')).body.jam;
  assert.deepEqual(seen.queue, []);
  assert.equal(seen.now.track.id, TRACKS.one.id);
  assert.equal(seen.now.playing, true);
  assert.equal(seen.now.positionMs, 1000);
  assert.equal(seen.now.next, null);
  assert.equal(typeof seen.serverTime, 'number');
});

test('Jam: Gäste melden keine Wiedergabe, ungültige Titel werden abgelehnt', async () => {
  const { s, id } = await jamWithBob();
  assert.equal((await s.put('bob', `/v1/jams/${id}/now`, { now: { track, positionMs: 0, playing: true } })).status, 403);
  assert.equal((await s.post('bob', `/v1/jams/${id}/queue`, { track: { id: 'kaputt' } })).status, 400);
  assert.equal((await s.post('bob', `/v1/jams/${id}/queue`, {})).status, 400);
  assert.equal((await s.post('carol', `/v1/jams/${id}/queue`, { track })).status, 404, 'nicht dabei');
});

test('Jam: Warten kehrt bei einer Änderung zurück, sonst nach WAIT_MS', async () => {
  const { s, id } = await jamWithBob();
  const { version } = (await s.get('bob', '/v1/jam')).body.jam;
  // Veraltete Version: sofort
  assert.equal((await s.get('bob', `/v1/jams/${id}/wait?v=${version - 1}`)).body.jam.version, version);
  // Ohne Änderung: nach WAIT_MS mit gleicher Version
  assert.equal((await s.get('bob', `/v1/jams/${id}/wait?v=${version}`)).body.jam.version, version);

  const waiting = s.get('bob', `/v1/jams/${id}/wait?v=${version}`);
  await s.post('alice', `/v1/jams/${id}/queue`, { track });
  const woke = await waiting;
  assert.equal(woke.status, 200);
  assert.ok(woke.body.jam.version > version);
  assert.equal(woke.body.jam.queue.length, 1);
});

test('Jam: verlässt der Gastgeber sie, ist sie für alle vorbei', async () => {
  const { s, id } = await jamWithBob();
  const { version } = (await s.get('bob', '/v1/jam')).body.jam;
  const waiting = s.get('bob', `/v1/jams/${id}/wait?v=${version}`);
  await pause(50); // das Warten muss vor dem Ende ankommen
  assert.deepEqual((await s.del('alice', '/v1/jam')).body, { jam: null });
  assert.deepEqual((await waiting).body, { jam: null, ended: true });
  assert.deepEqual((await s.get('bob', '/v1/jam')).body, { jam: null, open: [] });
});

test('Jam: ein Gast geht, die Jam läuft weiter', async () => {
  const { s, id } = await jamWithBob();
  await s.del('bob', '/v1/jam');
  const jam = (await s.get('alice', '/v1/jam')).body.jam;
  assert.equal(jam.id, id);
  assert.deepEqual(jam.members, []);
  assert.equal((await s.get('bob', '/v1/jam')).body.open.length, 1, 'Bob kann wieder beitreten');
});

test('Jam: nach beendeter Freundschaft fliegt der Gast raus', async () => {
  const { s, id } = await jamWithBob();
  assert.equal((await s.del('alice', `/v1/friends/${bob.id}`)).status, 200);
  assert.deepEqual((await s.get('alice', '/v1/jam')).body.jam.members, []);
  assert.equal((await s.get('bob', '/v1/jam')).body.jam, null);
  assert.equal((await s.post('bob', `/v1/jams/${id}/join`)).status, 404);
});

test('nowChanged: Titelwechsel, Pause und Sprünge wecken, normales Weiterlaufen nicht', () => {
  const a = { track: { id: 'x' }, positionMs: 0, playing: true, at: 0 };
  assert.equal(nowChanged(null, null), false);
  assert.equal(nowChanged(null, a), true);
  assert.equal(nowChanged(a, { ...a, track: { id: 'y' }, at: 1000 }), true);
  assert.equal(nowChanged(a, { ...a, playing: false, positionMs: 1000, at: 1000 }), true);
  assert.equal(nowChanged(a, { ...a, positionMs: 10000, at: 10000 }), false);
  assert.equal(nowChanged(a, { ...a, positionMs: 60000, at: 10000 }), true);
  assert.equal(nowChanged(a, { ...a, next: { id: 'z' }, positionMs: 1000, at: 1000 }), true, 'neuer nächster Titel');
});
