// Aufruf: node --test test/swipePen.test.js
// Wischen (Cover, Mini-Player, Listenzeilen) mit Finger und Stift, nicht mit der Maus, und das
// Zum-Schließen-Ziehen (swipe.js)
import test from 'node:test';
import assert from 'node:assert/strict';

// Ohne Browser: „weniger Bewegung“ an, dann setzt swipe.js sofort zurück und braucht keine Zeitgeber.
// Tests, die die Bewegung selbst prüfen, schalten es mit moving() ab.
let reduced = true;
globalThis.window = { matchMedia: () => ({ matches: reduced }) };
const { swipe, dragToClose } = await import('../web/src/swipe.js');

// Bewegung an, Zeitgeber von Hand
function moving(t) {
  reduced = false;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    reduced = true;
  });
}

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
    // Hereinkommen nach dem Hinausgleiten
    animate: () => ({ cancel() {} }),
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

// Mini-Player (exit: true): Finger bei x = 500 aufsetzen
function miniPlayer(element = fakeElement()) {
  const calls = { left: 0, right: 0 };
  const h = swipe({ onLeft: () => calls.left++, onRight: () => calls.right++, exit: true });
  const at = (x, time) => ({ pointerType: 'touch', clientX: 500 + x, clientY: 100, timeStamp: time, pointerId: 1, currentTarget: element });
  h.onPointerDown(at(0, 0));
  return { element, calls, move: (x, time) => h.onPointerMove(at(x, time)), up: (x, time) => h.onPointerUp(at(x, time)) };
}

test('Mini-Player: Die Breite wird je Geste höchstens einmal gemessen', (t) => {
  moving(t);
  const element = fakeElement();
  let reads = 0;
  Object.defineProperty(element, 'offsetWidth', {
    get() {
      reads += 1;
      return 300;
    },
  });
  const g = miniPlayer(element);
  for (let i = 1; i <= 10; i++) g.move(-12 * i, 10 * i);
  g.up(-120, 110);
  assert.ok(reads <= 1, `offsetWidth ${reads}-mal gelesen`);
});

test('Mini-Player: Nach weitem Wischen gleitet er beim Ausblenden nicht zurück', (t) => {
  for (const dir of [-1, 1]) {
    t.mock.timers.reset();
    moving(t);
    const g = miniPlayer();
    g.move(dir * 20, 10);
    g.move(dir * 250, 40);
    g.up(dir * 250, 50);
    const target = Number(/translate3d\((-?[\d.]+)px/.exec(g.element.style.transform)?.[1]);
    assert.ok(target * dir >= 250, `Ziel ${target}px liegt hinter dem Finger bei ${dir * 250}px`);
    assert.equal(g.element.style.opacity, '0');
    t.mock.timers.runAll();
    assert.deepEqual(g.calls, dir < 0 ? { left: 1, right: 0 } : { left: 0, right: 1 });
  }
});

test('Mini-Player: Ein kurzer Flick löst aus, nach einer Pause nicht mehr', (t) => {
  moving(t);
  const flick = (release) => {
    const g = miniPlayer();
    g.move(-12, 10);
    g.move(-40, 30);
    g.up(-40, release);
    t.mock.timers.runAll();
    return g.calls.left;
  };
  assert.equal(flick(40), 1, 'sofort losgelassen');
  assert.equal(flick(200), 0, 'erst nach 170 ms Stillstand losgelassen');
});

// Fläche, die sich nach unten zum Schließen ziehen lässt
function sheet(t) {
  moving(t);
  const before = {
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    style: globalThis.getComputedStyle,
    matrix: globalThis.DOMMatrixReadOnly,
  };
  globalThis.requestAnimationFrame = (paint) => {
    paint();
    return 0;
  };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.getComputedStyle = () => ({ transform: 'none' });
  globalThis.DOMMatrixReadOnly = class {
    m42 = 0;
  };
  t.after(() => {
    globalThis.requestAnimationFrame = before.raf;
    globalThis.cancelAnimationFrame = before.caf;
    globalThis.getComputedStyle = before.style;
    globalThis.DOMMatrixReadOnly = before.matrix;
  });
  const node = Object.assign(fakeElement(), { offsetHeight: 800, getAnimations: () => [] });
  const listeners = {};
  const host = {
    addEventListener: (type, listener) => (listeners[type] = listener),
    removeEventListener() {},
  };
  const calls = { close: 0 };
  dragToClose(host, { target: () => node, onClose: () => calls.close++ });
  const fire = (type, time, ...ys) =>
    listeners[type]({ type, timeStamp: time, cancelable: true, preventDefault() {}, target: node, touches: ys.map((y) => ({ clientX: 100, clientY: y })) });
  // Weit genug gezogen, dass Loslassen schließen würde
  fire('touchstart', 0, 100);
  fire('touchmove', 20, 120);
  fire('touchmove', 200, 500);
  assert.notEqual(node.style.transform, 'translate3d(0, 0, 0)');
  return { node, calls, fire };
}

function assertSprungBack(t, { node, calls }) {
  assert.equal(node.style.transform, 'translate3d(0, 0, 0)');
  t.mock.timers.runAll();
  assert.equal(node.style.transform, '');
  assert.equal(calls.close, 0);
}

test('Zum Schließen ziehen: Ein abgebrochener Touch lässt die Fläche zurückfedern', (t) => {
  const s = sheet(t);
  s.fire('touchcancel', 210);
  assertSprungBack(t, s);
});

test('Zum Schließen ziehen: Ein zweiter Finger lässt die Fläche zurückfedern', (t) => {
  const s = sheet(t);
  s.fire('touchstart', 210, 500, 600);
  s.fire('touchmove', 230, 700, 600);
  s.fire('touchend', 250);
  assertSprungBack(t, s);
});
