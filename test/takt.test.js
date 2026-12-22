// Aufruf: node --test test/takt.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPause, createTakt, MIN_MS } from '../web/src/takt.js';

// Uhr von Hand: timers = [{ at, fn }]
function clock() {
  let now = 0;
  let timers = [];
  return {
    now: () => now,
    setTimer: (fn, ms) => {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => (timers = timers.filter((t) => t !== timer)),
    waiting: () => timers.length,
    run(until) {
      for (;;) {
        const next = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers = timers.filter((t) => t !== next);
        now = next.at;
        next.fn();
      }
      now = until;
    },
  };
}

test('weckt nur zu den Terminen, nicht dazwischen', () => {
  const c = clock();
  let due = 20000;
  const at = [];
  const takt = createTakt({ ...c, nextIn: () => due - c.now(), tick: () => (at.push(c.now()), (due += 20000)) });
  takt.plan();
  c.run(60000);
  assert.deepEqual(at, [20000, 40000, 60000]);
});

test('plan() zieht einen Termin vor, ohne Termin ruht der Takt', () => {
  const c = clock();
  let due = null;
  let ticks = 0;
  const takt = createTakt({ ...c, nextIn: () => (due === null ? null : due - c.now()), tick: () => (ticks++, (due = null)) });
  takt.plan();
  assert.equal(c.waiting(), 0);
  due = 5000;
  takt.plan();
  takt.plan();
  assert.equal(c.waiting(), 1, 'nie zwei Zeitgeber');
  c.run(5000);
  assert.equal(ticks, 1);
  assert.equal(c.waiting(), 0);
  due = Infinity;
  takt.plan();
  assert.equal(c.waiting(), 0);
});

test('ein überfälliger Termin dreht sich nicht im Kreis', () => {
  const c = clock();
  let ticks = 0;
  createTakt({ ...c, nextIn: () => -1000, tick: () => ticks++ }).plan();
  c.run(1000);
  assert.equal(ticks, 1000 / MIN_MS);
});

test('nach einem Fehler geht es weiter, nach stop() nicht mehr', () => {
  const c = clock();
  let ticks = 0;
  const takt = createTakt({ ...c, nextIn: () => 1000, tick: () => { ticks++; throw new Error('x'); } });
  takt.plan();
  assert.throws(() => c.run(1000));
  assert.throws(() => c.run(2000));
  assert.equal(ticks, 2);
  takt.stop();
  takt.plan();
  c.run(9000);
  assert.equal(ticks, 2);
});

test('eine Pause lässt sich vorzeitig beenden', async () => {
  const pause = createPause();
  pause.wake();
  const started = Date.now();
  const waiting = pause.wait(60000);
  pause.wake();
  await waiting;
  await pause.wait(20);
  assert.ok(Date.now() - started < 5000);
});
