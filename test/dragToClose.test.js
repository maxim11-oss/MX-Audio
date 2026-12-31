// Zum Schließen ziehen (dragToClose in web/src/swipe.js): wann es schließt, wann es zurückfedert, was dem Scrollen gehört.
// Abbruch und zweiter Finger: test/swipePen.test.js. Aufruf: node --test test/dragToClose.test.js
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { innerHeight: 800, matchMedia: () => ({ matches: false }) };
globalThis.requestAnimationFrame = (paint) => (paint(), 0);
globalThis.cancelAnimationFrame = () => {};
globalThis.getComputedStyle = () => ({ transform: 'none' });
let resting = 0;
globalThis.DOMMatrixReadOnly = class {
  m42 = resting;
};
const { dragToClose } = await import('../web/src/swipe.js');

function surface(t, options = {}) {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listeners = {};
  const host = { addEventListener: (type, fn) => (listeners[type] = fn), removeEventListener: (type) => delete listeners[type] };
  const node = { style: {}, offsetHeight: 800, getAnimations: () => [], classList: { remove() {} } };
  const s = { node, listeners, close: 0, leave: 0, up: 0, prevented: 0 };
  s.off = dragToClose(host, { target: () => node, onClose: () => s.close++, onLeave: () => s.leave++, onUp: () => s.up++, ...options });
  s.fire = (type, timeStamp, y, x = 100) =>
    listeners[type]({ type, timeStamp, target: { closest: () => null }, touches: y === undefined ? [] : [{ clientX: x, clientY: y }], cancelable: true, preventDefault: () => s.prevented++ });
  // Aufsetzen bei 300, 10 px bis zur Entscheidung, dann way Pixel; Bewegung bei [Zeit], losgelassen bei release
  s.pull = (way, at, release) => {
    const dir = Math.sign(way);
    s.fire('touchstart', 0, 300);
    s.fire('touchmove', 5, 300 + dir * 10);
    s.fire('touchmove', at, 300 + dir * 10 + way);
    s.fire('touchend', release);
    return s;
  };
  return s;
}

test('Ab einem Viertel der Höhe schließt es auch ohne Tempo, darunter federt es zurück', (t) => {
  const near = surface(t).pull(200, 400, 600);
  assert.equal(near.node.style.transform, 'translate3d(0, 0, 0)');
  t.mock.timers.runAll();
  assert.deepEqual([near.close, near.leave], [0, 0]);
  assert.equal(near.node.style.willChange, '');

  const far = surface(t).pull(201, 400, 600);
  assert.equal(far.node.style.transform, 'translate3d(0, 800px, 0)');
  assert.match(far.node.style.transition, /^transform 220ms cubic-bezier\(0\.3, 0, 1, 1\)$/);
  assert.deepEqual([far.close, far.leave], [0, 1]);
  t.mock.timers.runAll();
  assert.equal(far.close, 1);
});

test('Ein Flick schließt, nach 100 ms Stillstand oder unter 24 px nicht', (t) => {
  const closes = (...pull) => {
    const s = surface(t).pull(...pull);
    t.mock.timers.runAll();
    return s.close;
  };
  assert.equal(closes(60, 60, 160), 1);
  assert.equal(closes(60, 60, 161), 0);
  assert.equal(closes(24, 20, 30), 0);
  assert.equal(closes(40, 105, 110), 0, '50 px in 105 ms sind zu langsam');
});

test('Schneller Finger, kürzere Zeit, mindestens 120 ms', (t) => {
  assert.match(surface(t).pull(400, 100, 110).node.style.transition, /^transform 120ms /);
});

test('Nach oben gibt es nur Widerstand; deutliches Hochwischen meldet onUp', (t) => {
  const s = surface(t);
  s.fire('touchstart', 0, 300);
  s.fire('touchmove', 10, 290);
  s.fire('touchmove', 20, 230);
  assert.equal(s.node.style.transform, 'translate3d(0, -10px, 0)');
  s.fire('touchmove', 30, 0);
  assert.equal(s.node.style.transform, 'translate3d(0, -28px, 0)');
  s.fire('touchend', 40);
  assert.deepEqual([s.up, s.close], [1, 0]);
  assert.equal(surface(t).pull(-50, 400, 600).up, 0);
  assert.equal(surface(t).pull(-51, 400, 600).up, 1);
});

test('Waagerecht, Hochwischen in scrollbarem Inhalt, gesperrt oder ohne Ziel: Die Geste gehört nicht dem Ziehen', (t) => {
  const scroller = { scrollHeight: 900, clientHeight: 400 };
  const taken = (options, y, x) => {
    const s = surface(t, options);
    s.fire('touchstart', 0, 300);
    s.fire('touchmove', 10, y, x);
    s.fire('touchmove', 20, 500);
    return s.prevented > 0;
  };
  assert.equal(taken({}, 305, 120), false);
  assert.equal(taken({ scroller }, 285), false);
  assert.equal(taken({ scroller: () => scroller }, 285), false);
  assert.equal(taken({ scroller }, 315), true);
  assert.equal(taken({ enabled: () => false }, 315), false);
  assert.equal(taken({ target: () => null }, 315), false);
});

test('Greift der Finger die zurückfedernde Fläche, geht es von ihrer Stelle weiter', (t) => {
  t.after(() => (resting = 0));
  const s = surface(t).pull(100, 400, 600);
  resting = 60;
  s.fire('touchstart', 700, 300);
  s.fire('touchmove', 710, 312);
  assert.equal(s.node.style.transform, 'translate3d(0, 60px, 0)');
  s.fire('touchmove', 720, 322);
  assert.equal(s.node.style.transform, 'translate3d(0, 70px, 0)');
  // Das Aufräumen der ersten Geste läuft nicht mehr dazwischen
  t.mock.timers.runAll();
  assert.equal(s.node.style.transform, 'translate3d(0, 70px, 0)');
});

test('Abbau beim Zurückfedern oder mitten im Ziehen lässt kein will-change stehen', (t) => {
  const back = surface(t).pull(100, 400, 600);
  assert.equal(back.node.style.willChange, 'transform');
  back.off();
  assert.equal(back.node.style.willChange, '');
  assert.deepEqual(Object.keys(back.listeners), []);

  const held = surface(t);
  held.fire('touchstart', 0, 300);
  held.fire('touchmove', 10, 320);
  held.off();
  assert.equal(held.node.style.willChange, '');
});
