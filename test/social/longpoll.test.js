import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, befriend, assertNoPlayback, pause, USERS } from './helpers.js';

const { alice, bob, carol } = USERS;
// Auf dem Bau-Server (CI) dauert jede Anfrage unter Last ein Vielfaches: dort länger halten, die Prüfungen bleiben gleich
const HOLD = process.env.CI ? 5000 : 700;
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
  const service = await startService(mock, { env: { WAIT_MS: String(HOLD) } });
  services.push(service);
  await befriend(service, 'alice', 'bob');
  return service;
};
const timed = async (promise) => {
  const start = Date.now();
  const res = await promise;
  return { res, ms: Date.now() - start };
};

test('Long-Poll: gibt es schon Neues, kommt die Antwort sofort', async () => {
  const s = await fresh();
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'schon da' });
  const { res, ms } = await timed(s.get('bob', `/v1/threads/${alice.id}/wait?after=0`));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.messages.map((m) => m.text), ['schon da']);
  assert.equal(res.body.last, 1);
  assert.equal(ms < HOLD / 2, true, `dauerte ${ms} ms`);
});

test('Long-Poll: wartet und wacht auf, sobald der Freund schreibt', async () => {
  const s = await fresh();
  const waiting = timed(s.get('bob', `/v1/threads/${alice.id}/wait?after=0`));
  await pause(150);
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'hallo, wach?' });
  const { res, ms } = await waiting;
  assert.deepEqual(res.body.messages.map((m) => m.text), ['hallo, wach?']);
  assert.equal(ms >= 100 && ms < HOLD - 100, true, `dauerte ${ms} ms`);
  // Mit after hinter der letzten Nachricht wartet er wieder
  const next = timed(s.get('bob', `/v1/threads/${alice.id}/wait?after=1`));
  await pause(100);
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'noch eine' });
  assert.deepEqual((await next).res.body.messages.map((m) => [m.id, m.text]), [[2, 'noch eine']]);
});

test('Long-Poll: ohne Neues kommt nach der Haltezeit eine leere Antwort', async () => {
  const s = await fresh();
  const { res, ms } = await timed(s.get('alice', `/v1/threads/${bob.id}/wait?after=0`));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { messages: [], last: 0, hasMore: false });
  assert.equal(ms >= HOLD - 50 && ms < HOLD + 800, true, `dauerte ${ms} ms`);
});

test('Long-Poll: eigene Nachrichten wecken den Absender nicht', async () => {
  const s = await fresh();
  const waiting = timed(s.get('alice', `/v1/threads/${bob.id}/wait?after=0`));
  await pause(100);
  // Alice schreibt selbst: Sie bekommt ihre eigene Nachricht erst mit der nächsten Abfrage, nicht durch das Warten
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'ich' });
  const first = await waiting;
  assert.equal(first.ms >= HOLD - 50, true, `weckte zu früh nach ${first.ms} ms`);
});

test('Long-Poll: zwei Geräte eines Kontos warten nebeneinander und bekommen beide die Nachricht', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'carol');
  const phone = timed(s.get('alice', `/v1/threads/${bob.id}/wait?after=0`));
  await pause(100);
  const pc = timed(s.get('alice', `/v1/threads/${bob.id}/wait?after=0`));
  const other = timed(s.get('alice', `/v1/threads/${carol.id}/wait?after=0`));
  await pause(150);
  await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'an beide' });
  for (const { res, ms } of [await phone, await pc]) {
    assert.deepEqual(res.body.messages.map((m) => m.text), ['an beide']);
    assert.equal(ms >= 100 && ms < HOLD - 50, true, `dauerte ${ms} ms`);
  }
  assert.deepEqual((await other).res.body.messages, [], 'der andere Chat bleibt unberührt');
});

test('Long-Poll: höchstens acht Wartende je Konto, der älteste kommt leer zurück', async () => {
  const s = await fresh();
  const all = [];
  for (let i = 0; i < 9; i++) {
    all.push(timed(s.get('alice', `/v1/threads/${bob.id}/wait?after=0`)));
    await pause(20);
  }
  const done = await Promise.all(all);
  assert.equal(done[0].ms < HOLD - 200, true, `der älteste kam erst nach ${done[0].ms} ms`);
  assert.equal(done.slice(1).every(({ ms }) => ms >= HOLD - 50), true);
});

test('Long-Poll: Fremde, Nicht-Freunde und Entfernte bekommen sofort 404', async () => {
  const s = await fresh();
  const stranger = await timed(s.get('carol', `/v1/threads/${alice.id}/wait?after=0`));
  assert.equal(stranger.res.status, 404);
  assert.equal(stranger.ms < HOLD / 2, true);
  assert.equal((await s.get('carol', `/v1/threads/${bob.id}/wait`)).status, 404);
  await s.del('bob', `/v1/friends/${alice.id}`);
  assert.equal((await s.get('alice', `/v1/threads/${bob.id}/wait?after=0`)).status, 404);
});

test('Long-Poll: Entfernen weckt den Wartenden, danach 404', async () => {
  const s = await fresh();
  const waiting = timed(s.get('bob', `/v1/threads/${alice.id}/wait?after=0`));
  await pause(100);
  await s.del('alice', `/v1/friends/${bob.id}`);
  const { res, ms } = await waiting;
  assert.deepEqual(res.body.messages, []);
  assert.equal(ms < HOLD - 200, true, `dauerte ${ms} ms`);
  assert.equal((await s.get('bob', `/v1/threads/${alice.id}/wait?after=0`)).status, 404);
});

test('Long-Poll: ein abgebrochener Client hinterlässt keinen Wartenden', async () => {
  const s = await fresh();
  const controller = new AbortController();
  const dropped = s.get('bob', `/v1/threads/${alice.id}/wait?after=0`, { signal: controller.signal }).catch((err) => err.name);
  await pause(100);
  controller.abort();
  assert.equal(await dropped, 'AbortError');
  await pause(50);
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'ins Leere' });
  // Der Dienst läuft weiter und liefert die Nachricht ganz normal aus
  const after = await timed(s.get('bob', `/v1/threads/${alice.id}/wait?after=0`));
  assert.deepEqual(after.res.body.messages.map((m) => m.text), ['ins Leere']);
  assert.equal(after.ms < HOLD / 2, true);
});
