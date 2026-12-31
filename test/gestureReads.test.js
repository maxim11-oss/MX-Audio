// Erst messen, dann bewegen: mitlaufender Songtext (useLyricsFollow.js) und Wischen in der Story (useStorySwipe.js) fragen
// den Browser nicht zwischen zwei Schreibungen nach Maßen. Aufruf: node --test test/gestureReads.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
};

test('Songtext: Alle Zeilen sind gemessen, bevor die erste gleitet', async () => {
  globalThis.__log = [];
  const { useLyricsFollow } = await loadWith('nowplaying/useLyricsFollow.js', {
    'glide.js': 'export const glideFrom = (line, shift, options) => globalThis.__log.push(["gleiten", line.i, shift, options.delay]);',
  });
  const children = Array.from({ length: 30 }, (_, i) => ({
    i,
    get offsetTop() {
      globalThis.__log.push(['messen']);
      return i * 40;
    },
    offsetHeight: 40,
  }));
  const box = { children, clientHeight: 200, scrollTop: 0, dataset: {}, addEventListener() {}, removeEventListener() {} };
  globalThis.__effects = [];
  const pick = useLyricsFollow({ current: box }, { active: 5, anchor: 0.5, playing: true, ready: true });
  // Antippen der laufenden Zeile richtet weich aus: 0 → 5 * 40 - 100 + 20 = 120
  pick(5);
  assert.equal(box.scrollTop, 120);
  const kinds = globalThis.__log.map(([kind]) => kind);
  assert.ok(kinds.includes('gleiten'));
  assert.equal(kinds.lastIndexOf('messen') < kinds.indexOf('gleiten'), true);
  const moves = globalThis.__log.filter(([kind]) => kind === 'gleiten');
  // Von knapp über dem Feld bis 160 px darunter; ab der Zeile unter der laufenden je 18 ms später, höchstens siebenmal
  assert.deepEqual(moves.map(([, i]) => i), Array.from({ length: 13 }, (_, i) => i));
  assert.deepEqual(moves.map(([, , , delay]) => delay), [0, 0, 0, 0, 0, 0, 18, 36, 54, 72, 90, 108, 126]);
  assert.ok(moves.every(([, , shift]) => shift === 120));
});

test('Story: Die Breite wird je Geste einmal gemessen', async () => {
  const { useStorySwipe } = await loadWith('wrapped/useStorySwipe.js');
  let reads = 0;
  const el = {
    style: {},
    get clientWidth() {
      reads++;
      return 400;
    },
    setPointerCapture() {},
    animate: () => ({ cancel() {}, finished: Promise.resolve() }),
  };
  const ghost = { current: { style: {}, animate: (frames) => ((ghost.frames = frames), { cancel() {}, finished: Promise.resolve() }) } };
  const s = useStorySwipe({ index: 1, last: 3, reduced: false, hold() {}, peek: () => true, ghost, step() {}, back() {}, close() {} });
  const event = (x, type) => ({ type, isPrimary: true, button: 0, pointerId: 1, clientX: x, clientY: 100, currentTarget: el, target: { closest: () => null } });
  s.onPointerDown(event(300));
  for (let x = 290; x >= 270; x -= 5) s.onPointerMove(event(x));
  assert.equal(el.style.transform, 'translateX(-30px)');
  assert.equal(ghost.current.style.transform, 'translate3d(370px, 0px, 0)');
  // Zu kurz: Karte und Nachbar gleiten zurück
  s.onPointerUp(event(270, 'pointerup'));
  assert.deepEqual(ghost.frames, [{ transform: 'translate3d(370px, 0px, 0)' }, { transform: 'translate3d(400px, 0px, 0)' }]);
  assert.equal(reads, 1);
});
