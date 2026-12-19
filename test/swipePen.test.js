// Aufruf: node --test test/swipePen.test.js
// Wischen (Cover, Mini-Player, Listenzeilen) mit Finger und Stift, nicht mit der Maus (swipe.js)
import test from 'node:test';
import assert from 'node:assert/strict';

// Ohne Browser: „weniger Bewegung“ an, dann setzt swipe.js sofort zurück und braucht keine Zeitgeber
globalThis.window = { matchMedia: () => ({ matches: true }) };
const { swipe } = await import('../web/src/swipe.js');

function fakeElement() {
  const names = new Set();
  return {
    style: {},
    offsetWidth: 300,
    classList: {
      add: (c) => names.add(c),
      remove: (...c) => c.forEach((x) => names.delete(x)),
      contains: (c) => names.has(c),
      toggle: (c, on) => (on ? names.add(c) : names.delete(c)),
    },
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
  };
}

function wipeLeft(pointerType) {
  const element = fakeElement();
  let left = 0;
  const h = swipe({ onLeft: () => left++ });
  const at = (x, t) => ({ pointerType, clientX: x, clientY: 100, timeStamp: t, pointerId: 1, currentTarget: element });
  h.onPointerDown(at(200, 0));
  h.onPointerMove(at(190, 10));
  h.onPointerMove(at(120, 20));
  h.onPointerMove(at(50, 30));
  h.onPointerUp(at(50, 40));
  return left;
}

test('Wischen: Der Stift löst aus wie der Finger', () => {
  assert.equal(wipeLeft('pen'), 1);
  assert.equal(wipeLeft('touch'), 1);
});

test('Wischen: Mit der Maus wird nicht gewischt', () => {
  assert.equal(wipeLeft('mouse'), 0);
});
