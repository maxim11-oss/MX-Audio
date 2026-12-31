import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, assertNoPlayback, USERS, TRACKS } from './helpers.js';

// Antippen der Zahl „Wiedergaben“: wer einen Song wie oft gehört hat (social/stats.js playsBy)
const { alice, bob } = USERS;
let mock;
let s;
before(async () => {
  mock = await startMock();
  s = await startService(mock);
});
after(async () => {
  await dispose(s);
  assertNoPlayback(mock, assert);
  await mock.close();
});

test('/plays/who: je Konto mit Namen, meistgehört zuerst, Summe stimmt', async () => {
  const res = await s.get('alice', `/plays/who?ids=${TRACKS.one.id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    total: 8,
    people: [
      { id: alice.id, plays: 5, name: 'Alice', me: true },
      { id: bob.id, plays: 3, name: 'Bob', me: false },
    ],
  });
  assert.equal((await s.get(null, `/plays/who?ids=${TRACKS.one.id}`)).status, 401, 'nur mit Anmeldung');
  assert.deepEqual((await s.get('alice', '/plays/who?ids=kaputt')).body, { total: 0, people: [] });
});

test('/plays/who: wer nicht teilt, fehlt bei den anderen, sieht sich selbst aber', async () => {
  assert.equal((await s.put('bob', '/sharing', { share: false })).status, 200);
  assert.deepEqual((await s.get('alice', `/plays/who?ids=${TRACKS.one.id}`)).body.people.map((p) => p.name), ['Alice']);
  assert.deepEqual((await s.get('bob', `/plays/who?ids=${TRACKS.one.id}`)).body.people.map((p) => p.name), ['Alice', 'Bob']);
  await s.put('bob', '/sharing', { share: true });
});

test('/plays/in: Künstler und Album im Zeitraum, je Konto', async () => {
  // Der Mock führt beide Titel unter Künstler hex('a',1) und Album hex('b',1); Alice 5, Bob 3 (helpers.js)
  const artist = 'a'.repeat(31) + '1';
  const album = 'b'.repeat(31) + '1';
  const byArtist = (await s.get('alice', `/plays/in?range=30&artist=${artist}`)).body;
  assert.deepEqual(byArtist.people.map((p) => [p.name, p.plays, p.me]), [['Alice', 5, true], ['Bob', 3, false]]);
  assert.equal(byArtist.total, 8);
  assert.deepEqual((await s.get('alice', `/plays/in?range=30&album=${album}`)).body.total, 8);
  assert.deepEqual((await s.get('alice', '/plays/in?range=30')).body, { total: 0, people: [] }, 'ohne Ziel');
  assert.deepEqual((await s.get('alice', `/plays/in?range=30&artist=${'f'.repeat(32)}`)).body, { total: 0, people: [] }, 'unbekannter Künstler');
});

test('Rückblick prüft Freigaben und beidseitige Sperren auch bei warmem Zwischenspeicher', async () => {
  const special = async (viewer) => (await s.get(viewer, '/special?range=year')).body.server;
  assert.equal((await special('alice')).people.length, 2);
  await s.put('bob', '/sharing', { share: false });
  assert.equal(await special('alice'), undefined);
  assert.equal((await special('bob')).seconds, 1400);
  await s.put('bob', '/sharing', { share: true });
  assert.equal((await special('alice')).seconds, 1400);
  await s.put('alice', `/v1/blocks/${bob.id}`);
  assert.equal(await special('bob'), undefined);
  assert.equal(await special('alice'), undefined);
  await s.del('alice', `/v1/blocks/${bob.id}`);
});
