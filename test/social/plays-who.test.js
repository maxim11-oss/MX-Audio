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
