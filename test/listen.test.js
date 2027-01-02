// Aufruf: node --test test/listen.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createListened, playedSeconds, reportOnClose } from '../web/src/listen.js';
import { heardEnough } from '../web/src/heard.js';

// Läuft einen Titel ab: Stellen alle 0,25 s
function run(listened, from, to, clock = { now: 1000 }) {
  for (let t = from; t <= to + 1e-9; t += 0.25) {
    listened.tick(t, clock.now);
    clock.now += 250;
  }
}

test('zählt die gelaufene Zeit', () => {
  const l = createListened();
  run(l, 0, 60);
  assert.ok(Math.abs(l.seconds - 60) < 0.01);
});

test('Spulen auf 95 % zählt nicht als gehört', () => {
  const l = createListened();
  const clock = { now: 1000 };
  run(l, 0, 10, clock);
  l.jump();
  run(l, 190, 200, clock);
  assert.ok(l.seconds < 21);
  assert.equal(heardEnough(playedSeconds({ listened: l.seconds, position: 200, length: 200, finished: false }), 200), false);
});

test('Sprung ohne jump() (zwei Meldungen mit großem Abstand, Uhr kaum vergangen) zählt nicht', () => {
  const l = createListened();
  l.tick(10, 1000);
  l.tick(11, 1250);
  l.tick(100, 1500);
  assert.ok(Math.abs(l.seconds - 1) < 1e-9);
});

test('gedrosselter Hintergrund: seltene Meldungen zählen, wenn die Uhr genauso viel verging', () => {
  const l = createListened();
  l.tick(10, 1000);
  l.tick(15, 6000);
  assert.ok(Math.abs(l.seconds - 5) < 1e-9);
});

test('Rückwärts springen zählt nichts, danach läuft die Zählung weiter', () => {
  const l = createListened();
  const clock = { now: 1000 };
  run(l, 100, 110, clock);
  l.tick(5, clock.now);
  run(l, 5, 15, clock);
  assert.ok(Math.abs(l.seconds - 20) < 0.6);
});

test('Pause: die Zeit danach setzt am gleichen Punkt wieder an', () => {
  const l = createListened();
  const clock = { now: 1000 };
  run(l, 0, 30, clock);
  l.jump();
  clock.now += 120000;
  run(l, 30, 60, clock);
  assert.ok(Math.abs(l.seconds - 59.75) < 0.5);
});

test('ausgeblendet am Ende: der fehlende Rest zählt, vorn gespult nicht', () => {
  // 200 s, Überblenden 8 s vor Ende, durchgehört
  assert.equal(heardEnough(playedSeconds({ listened: 192, position: 192, length: 200, finished: true }), 200), true);
  // bei 190 s eingestiegen, nur 10 s gehört, Rest läuft von selbst
  assert.equal(heardEnough(playedSeconds({ listened: 10, position: 192, length: 200, finished: true }), 200), false);
  assert.equal(playedSeconds({ listened: 30, position: 50, length: 0, finished: true }), 30);
});

test('Fenster zu: Web sendet mit keepalive, Handy merkt sich die Meldung', () => {
  const body = { itemId: 'a'.repeat(32), positionMs: 1000, paused: false };
  const sent = [];
  const later = [];
  reportOnClose(body, { native: false, send: (...args) => (sent.push(args), Promise.resolve()), later: (b) => later.push(b) });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '/api/music/report/stop');
  assert.equal(sent[0][1].keepalive, true);
  assert.deepEqual(JSON.parse(sent[0][1].body), body);
  assert.equal(later.length, 0);
  reportOnClose(body, { native: true, send: () => assert.fail('kein Netz beim Schließen'), later: (b) => later.push(b) });
  assert.deepEqual(later, [body]);
  // fetch wirft sofort: nicht verloren geben
  reportOnClose(body, { native: false, send: () => { throw new Error('x'); }, later: (b) => later.push(b) });
  assert.equal(later.length, 2);
});

test('Offline-Warteschlange behält Wiederholungen und setzt nach 502 beim Ende fort', async (t) => {
  const { flushReports } = await import('../web/src/player/offlineReports.js');
  const { ACCOUNT_KEY, laterReport, LATER_KEY } = await import('../web/src/player/storage.js');
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const db = new Map([[ACCOUNT_KEY, 'x|a']]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => db.get(key) ?? null, setItem: (key, value) => db.set(key, value),
  } });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else delete globalThis.localStorage;
  });
  const song = { itemId: 'a'.repeat(32), positionMs: 180000, paused: false };
  laterReport({ ...song, positionMs: 0 });
  laterReport(song);
  laterReport(song);
  const calls = [];
  const heard = [];
  const send = async (event, body) => {
    calls.push(event);
    assert.equal(body.positionMs, event === 'start' ? 0 : song.positionMs);
    if (calls.length === 2) throw Object.assign(new Error('Aussetzer'), { status: 502 });
  };
  const drain = (online) => flushReports(send, (id) => heard.push(id), () => online);
  await drain(false);
  assert.deepEqual(calls, []);
  await Promise.all([drain(true), drain(true)]);
  assert.equal(JSON.parse(db.get(LATER_KEY)).length, 2);
  assert.deepEqual(heard, []);
  await drain(true);
  assert.deepEqual(calls, ['start', 'stop', 'stop', 'start', 'stop']);
  assert.deepEqual(heard, [song.itemId, song.itemId]);
  assert.equal(db.get(LATER_KEY), '[]');
});

test('Beim Schließen fehlgeschlagene Übertragung nachholen', async () => {
  const body = { itemId: 'b'.repeat(32), positionMs: 45000 };
  const saved = [];
  for (const send of [async () => ({ status: 503 }), async () => { throw new Error('offline'); }, async () => ({ status: 404 })]) {
    reportOnClose(body, { native: false, send, later: (entry) => saved.push(entry) });
    await Promise.resolve();
  }
  assert.deepEqual(saved, [body, body]);
});
