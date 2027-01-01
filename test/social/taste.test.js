import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, assertNoPlayback, TRACKS, USERS } from './helpers.js';

// Gedächtnis der Empfehlungen je Konto (social/taste.js)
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
const event = (key, type = 'skip', extra = {}) => ({ key: `ereignis-${key}`, id: TRACKS.one.id, type, at: Date.now(), ...extra });
const one = (res) => res.body.tracks[TRACKS.one.id];

test('/taste: zählt über alle Geräte des Kontos, jedes Ereignis nur einmal, andere Konten sehen nichts', async () => {
  assert.equal((await s.get(null, '/taste')).status, 401);
  assert.deepEqual((await s.get('alice', '/taste')).body, { user: USERS.alice.id, tracks: {} });
  await s.post('alice', '/taste', { events: [event(1)] });
  await s.post('alice', '/taste', { events: [event(1)] });
  const res = await s.post('alice', '/taste', { events: [event(2), event(3, 'quiet', { artist: 'Band A' })] });
  assert.ok(one(res).s > 1.99 && one(res).s <= 2);
  assert.deepEqual([one(res).n, one(res).a], [1, 'Band A']);
  assert.deepEqual((await s.get('bob', '/taste')).body.tracks, {});
  assert.equal(s.readJson('taste.json')[USERS.alice.id].keys.length, 3);
});

test('/taste: Unbrauchbares fällt weg, falsche Uhren zählen ab jetzt', async () => {
  const res = await s.post('bob', '/taste', { events: [null, event(1, 'unsinn'), event(2, 'skip', { id: '__proto__' }), event(3, 'skip', { at: 'x' }), { ...event(4), key: 5 }, event(5, 'skip', { at: Date.now() + 1e10 })] });
  assert.equal(Object.keys(res.body.tracks).length, 1);
  assert.ok(one(res).at <= Date.now());
  assert.equal((await s.post('bob', '/taste', { events: 'x' })).status, 400);
  assert.equal((await s.post('bob', '/taste', { events: Array(201).fill(event(9)) })).status, 400);
});
