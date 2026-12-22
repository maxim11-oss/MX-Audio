import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { startMock, startService, dispose, befriend, assertNoPlayback, pause, USERS, TRACKS } from './helpers.js';
import { createJam, nowChanged } from '../../social/jam.js';

const { alice, bob } = USERS;
let mock;
const services = [];
before(async () => {
  mock = await startMock();
});
after(async () => {
  for (const service of services) await dispose(service);
  if (mock) {
    assertNoPlayback(mock, assert);
    await mock.close();
  }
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

test('Jam: wer beim Warten entfernt wird, bekommt keinen Stand mehr', async () => {
  const { s, id } = await jamWithBob();
  const { version } = (await s.get('bob', '/v1/jam')).body.jam;
  const waiting = s.get('bob', `/v1/jams/${id}/wait?v=${version}`);
  await pause(50); // das Warten muss vor dem Rauswurf ankommen
  await s.del('alice', `/v1/friends/${bob.id}`);
  assert.deepEqual((await waiting).body, { jam: null, ended: true });
});

test('Jam: von mehreren Geräten des Gastgebers zählt nur das zuletzt spielende', async () => {
  const { s, id } = await jamWithBob();
  const report = async (device, positionMs, more) => (await s.put('alice', `/v1/jams/${id}/now`, { device, now: { track, positionMs, playing: true }, ...more })).body.jam;
  assert.equal((await report('pc', 1000)).device, 'pc');
  const ignored = await report('handy', 90000);
  assert.deepEqual([ignored.device, ignored.now.positionMs], ['pc', 1000], 'das Handy meldet ohne claim und überschreibt nichts');
  const moved = await report('handy', 90000, { claim: true });
  assert.deepEqual([moved.device, moved.now.positionMs], ['handy', 90000]);
  assert.equal((await report('pc', 2000)).now.positionMs, 90000, 'der PC führt nicht mehr');
  assert.equal((await report(undefined, 5000)).now.positionMs, 5000, 'ältere App ohne Gerätekennung');
  assert.equal('device' in (await s.get('bob', '/v1/jam')).body.jam, false, 'Gäste sehen das Gerät nicht');
});

// Ohne Netz und mit eigener Uhr
const ALICE = { id: 'a', name: 'Alice' };
const BOB = { id: 'b', name: 'Bob' };
const notFound = (err) => err.status === 404;
function direct() {
  const clock = { t: 1_000_000 };
  return { clock, open: () => createJam({ friends: { isFriends: () => true }, holdMs: 5, now: () => clock.t }) };
}

test('Jam: Warten antwortet bei alter Version sofort, sonst bei Änderung oder nach der Wartezeit (ohne Netz)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const jams = direct().open();
  const { id } = jams.start(ALICE).jam;
  const { version } = jams.join(BOB, id).jam;
  assert.equal((await jams.wait(BOB, id, version - 1, () => assert.fail('alte Version wartet'))).jam.version, version);

  let answered = false;
  const unchanged = jams.wait(BOB, id, version, () => {}).then((result) => {
    answered = true;
    return result;
  });
  t.mock.timers.tick(4);
  await setImmediate();
  assert.equal(answered, false);
  t.mock.timers.tick(1);
  assert.equal((await unchanged).jam.version, version);

  const waiting = jams.wait(BOB, id, version, () => {});
  jams.add(ALICE, id, { track });
  const woke = await waiting;
  assert.ok(woke.jam.version > version);
  assert.equal(woke.jam.queue[0].track.id, track.id);
});

test('Jam: wer beim Warten entfernt wird, bekommt keinen Stand mehr (ohne Netz)', async () => {
  const jams = direct().open();
  const { id } = jams.start(ALICE).jam;
  const { version } = jams.join(BOB, id).jam;
  let registered = false;
  const waiting = jams.wait(BOB, id, version, () => { registered = true; });
  assert.equal(registered, true);
  jams.unfriended(ALICE.id, BOB.id);
  assert.deepEqual(await waiting, { jam: null, ended: true });
  assert.equal(jams.overview(ALICE).jam.id, id);
});

test('Jam: claim ohne Wiedergabemeldung wechselt das Gerät und erhöht die Version', () => {
  const jams = direct().open();
  const { id } = jams.start(ALICE).jam;
  const first = jams.report(ALICE, id, { device: 'pc', now: { track, positionMs: 1000, playing: true } }).jam;
  const ignored = jams.report(ALICE, id, { device: 'handy', claim: 'true', now: null }).jam;
  assert.deepEqual(ignored, first);

  const moved = jams.report(ALICE, id, { device: 'handy', claim: true }).jam;
  assert.equal(moved.device, 'handy');
  assert.ok(moved.version > first.version);
  assert.deepEqual(moved.now, first.now);
  assert.deepEqual(jams.report(ALICE, id, { device: 'pc', now: null }).jam, moved);
});

test('Jam: nach einem Neustart des Dienstes öffnet der Gastgeber sie unter derselben Kennung', () => {
  const { clock, open } = direct();
  const before = open();
  const { id } = before.start(ALICE).jam;
  const old = before.join(BOB, id).jam;
  clock.t += 5000;

  const after = open();
  assert.throws(() => after.join(BOB, old.id), notFound);
  assert.throws(() => after.report(ALICE, old.id, { now: null }), notFound, 'nur mit resume');
  const { jam } = after.report(ALICE, old.id, { resume: true });
  assert.equal(jam.id, old.id);
  assert.equal(jam.isHost, true);
  assert.deepEqual(jam.members, []);
  assert.ok(jam.version > old.version, 'sonst hielte die App den neuen Stand für veraltet');
  assert.equal(after.join(BOB, old.id).jam.members.length, 1);
  assert.throws(() => after.report(BOB, old.id, { resume: true }), (err) => err.status === 403, 'ein Gast übernimmt sie nicht');
});

test('Jam: innerhalb der Sperrzeit öffnet kein anderes Gerät eine selbst beendete Jam (ohne Netz)', async () => {
  const { clock, open } = direct();
  const jams = open();
  const { id } = jams.start(ALICE).jam;
  jams.report(ALICE, id, { device: 'pc' });
  const { version } = jams.join(BOB, id).jam;
  const waiting = jams.wait(BOB, id, version, () => {});
  jams.leave(ALICE);
  assert.deepEqual(await waiting, { jam: null, ended: true });
  assert.throws(() => jams.report(ALICE, id, { device: 'handy', resume: true }), notFound);
  assert.equal(jams.overview(ALICE).jam, null);

  // Nach Ablauf der Sperre greift derselbe resume-Aufruf.
  clock.t += 600_001;
  assert.equal(jams.report(ALICE, id, { device: 'handy', resume: true }).jam.id, id);
});

test('Jam: 3-Minuten-Regel für Gäste und Gastgeber', async () => {
  const { clock, open } = direct();
  const jams = open();
  const { id } = jams.start(ALICE).jam;
  jams.join(BOB, id);
  const keep = async () => jams.wait(ALICE, id, 0, () => {}); // veraltete Version: antwortet sofort
  clock.t += 170_000;
  await keep();
  clock.t += 10_000;
  assert.equal(jams.overview(ALICE).jam.members.length, 1);
  clock.t += 1;
  assert.deepEqual(jams.overview(ALICE).jam.members, []);
  assert.equal(jams.overview(BOB).jam, null);
  clock.t += 169_999;
  assert.equal(jams.overview(BOB).open[0].id, id);
  clock.t += 1;
  assert.equal(jams.overview(BOB).open.length, 0, 'Alice zu lange weg');
  assert.equal(jams.overview(ALICE).jam, null);
});

test('Jam: mehr als zwölf Gäste passen nicht hinein, und der Abgewiesene behält seine eigene Jam', () => {
  const jams = direct().open();
  const { id } = jams.start(ALICE).jam;
  for (let i = 0; i < 12; i += 1) jams.join({ id: `g${i}`, name: `Gast ${i}` }, id);
  const own = jams.start(BOB).jam.id;
  assert.throws(() => jams.join(BOB, id), (err) => err.status === 409);
  assert.equal(jams.overview(BOB).jam.id, own);
  assert.equal(jams.join({ id: 'g3', name: 'Gast 3' }, id).jam.members.length, 12, 'wer schon dabei ist, kommt wieder hinein');
});

test('nowChanged: Titelwechsel, Pause und Sprünge wecken, normales Weiterlaufen nicht', () => {
  const a = { track: { id: 'x' }, positionMs: 0, playing: true, at: 0 };
  assert.equal(nowChanged(null, null), false);
  assert.equal(nowChanged(null, a), true);
  assert.equal(nowChanged(a, { ...a, track: { id: 'y' }, at: 1000 }), true);
  assert.equal(nowChanged(a, { ...a, playing: false, positionMs: 1000, at: 1000 }), true);
  assert.equal(nowChanged(a, { ...a, positionMs: 10000, at: 10000 }), false);
  assert.equal(nowChanged(a, { ...a, positionMs: 60000, at: 10000 }), true);
  assert.equal(nowChanged(a, { ...a, positionMs: 12400, at: 10000 }), true, 'auch ein kleiner Sprung');
  assert.equal(nowChanged(a, { ...a, next: { id: 'z' }, positionMs: 1000, at: 1000 }), true, 'neuer nächster Titel');
});
