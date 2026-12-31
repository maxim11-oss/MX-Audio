// Loslassen am Warteschlangen-Blatt (queueSheet in web/src/queueGestures.js): Rastpunkte, Tempo, Abbruch und Aufräumen.
// Höhe 600: ganz oben 0, halb 200, zu 600.
// Aufruf: node --test test/queueSheetSnap.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

let resting = 0;
globalThis.window = { innerHeight: 600, matchMedia: () => ({ matches: false }) };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.getComputedStyle = () => ({ transform: '' });
globalThis.DOMMatrixReadOnly = class {
  m42 = resting;
};

const { queueSheet } = await loadWith('queueGestures.js', {
  'haptics.js': 'export const tap = () => {};',
  'react-dom': 'export const flushSync = (fn) => fn();',
});

// Blatt in der Lage snap; drag([Zeit, y], …) setzt den Finger auf und zieht, up(Zeit) lässt los
function open(t, snap, { grab = true, scrollTop = 0 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  resting = snap === 'full' ? 0 : 200;
  const listeners = {};
  const s = { closed: 0, prevented: 0, swallows: 0 };
  const sheet = {
    dataset: {},
    isConnected: false,
    offsetHeight: 600,
    style: { setProperty() {}, removeProperty() {} },
    addEventListener: (type, fn) => (type === 'click' ? s.swallows++ : (listeners[type] = fn)),
    removeEventListener: (type) => type !== 'click' && delete listeners[type],
  };
  const target = { closest: (selector) => (selector === '.head' && grab ? sheet : null) };
  const fire = (type, timeStamp, ...points) =>
    listeners[type]({ type, timeStamp, target, touches: points.map(([y, x = 100]) => ({ clientX: x, clientY: y })), cancelable: true, preventDefault: () => s.prevented++ });
  const ctl = queueSheet(sheet, { snap, animateIn: false, head: '.head', scroller: () => ({ scrollTop }), onClose: () => s.closed++ });
  return Object.assign(s, {
    sheet, ctl, fire, listeners,
    drag([time, y], ...rest) {
      fire('touchstart', time, [y]);
      for (const [at, to] of rest) fire('touchmove', at, [to]);
    },
    up(time) {
      fire('touchend', time);
      t.mock.timers.runAll();
      return s.closed ? 'closed' : sheet.dataset.snap;
    },
  });
}

// Langsam bis zur Lage `to` gezogen (10 px gehen für die Richtungsentscheidung ab) und dort stehen geblieben
function dropAt(t, snap, to) {
  const s = open(t, snap);
  const way = to - (snap === 'full' ? 0 : 200);
  const dir = Math.sign(way);
  s.drag([0, 300], [20, 300 + dir * 10], [400, 300 + dir * 10 + way]);
  const end = s.up(600);
  t.mock.timers.reset();
  return end;
}

test('Loslassen ohne Tempo: Der Ort entscheidet über den Rastpunkt', (t) => {
  assert.equal(dropAt(t, 'half', 119), 'full');
  assert.equal(dropAt(t, 'half', 121), 'half');
  assert.equal(dropAt(t, 'half', 319), 'half');
  assert.equal(dropAt(t, 'half', 321), 'closed');
  assert.equal(dropAt(t, 'full', 119), 'full');
  assert.equal(dropAt(t, 'full', 121), 'half');
});

test('Aus „full“ geht es höchstens bis „half“', (t) => {
  assert.equal(dropAt(t, 'full', 590), 'half');
});

test('Loslassen mit Tempo: 160 ms werden hochgerechnet, nach 100 ms Stillstand nicht mehr', (t) => {
  // 40 px in 40 ms: 1 px/ms, also Lage 230 + 160 = 390
  const flick = (release, dir = 1) => {
    const s = open(t, 'half');
    s.drag([0, 300], [20, 300 + dir * 10], [40, 300 + dir * 40]);
    const end = s.up(release);
    t.mock.timers.reset();
    return end;
  };
  assert.equal(flick(50), 'closed');
  assert.equal(flick(140), 'closed');
  assert.equal(flick(141), 'half');
  assert.equal(flick(50, -1), 'full');
  assert.equal(flick(141, -1), 'half');
});

test('Fürs Tempo zählen nur die letzten 100 ms', (t) => {
  const s = open(t, 'half');
  // Erst schnell hinunter, dann langsam: 230 → 300 → 304 → 308
  s.drag([0, 300], [10, 310], [20, 410], [120, 414], [200, 418]);
  assert.equal(s.up(210), 'half');
});

test('Abbruch und zweiter Finger führen auf die Ausgangslage zurück', (t) => {
  for (const snap of ['half', 'full']) {
    for (const second of [false, true]) {
      const s = open(t, snap);
      s.drag([0, 100], [20, 110], [40, 400]);
      if (second) {
        s.fire('touchstart', 50, [400], [450]);
        s.fire('touchmove', 60, [590], [450]);
        s.fire('touchend', 70);
      } else s.fire('touchcancel', 50);
      assert.equal(s.sheet.style.transform, `translate3d(0, ${snap === 'half' ? 200 : 0}px, 0)`);
      t.mock.timers.runAll();
      assert.equal(s.sheet.dataset.snap, snap);
      assert.equal(s.closed, 0);
      assert.equal(s.swallows, 0);
      t.mock.timers.reset();
    }
  }
});

test('In der Liste zieht nur Herunterziehen von ganz oben, waagerecht gehört den Zeilen', (t) => {
  const taken = (options, [y, x]) => {
    const s = open(t, 'half', options);
    s.fire('touchstart', 0, [300]);
    s.fire('touchmove', 20, [y, x]);
    s.fire('touchmove', 40, [340]);
    t.mock.timers.reset();
    return s.prevented > 0;
  };
  assert.equal(taken({ grab: false }, [312, 100]), true);
  assert.equal(taken({ grab: false }, [288, 100]), false);
  assert.equal(taken({ grab: false, scrollTop: 5 }, [312, 100]), false);
  assert.equal(taken({ grab: true, scrollTop: 5 }, [288, 100]), true);
  assert.equal(taken({ grab: true }, [305, 120]), false);
  assert.equal(taken({ grab: true }, [309, 100]), true, 'entscheidet erst die nächste Bewegung');
});

test('Nach dem Ziehen wird der Klick geschluckt, nach einem Tippen nicht', (t) => {
  const s = open(t, 'half');
  s.fire('touchstart', 0, [300]);
  s.fire('touchend', 20);
  assert.equal(s.swallows, 0);
  s.drag([100, 300], [120, 320]);
  s.up(130);
  assert.equal(s.swallows, 1);
});

test('Ein Knopf während des Ziehens gewinnt: Der Finger bewegt das Blatt nicht mehr', (t) => {
  const s = open(t, 'half');
  s.drag([0, 300], [20, 310], [40, 330]);
  s.ctl.toggle();
  s.fire('touchmove', 60, [500]);
  s.fire('touchend', 70);
  assert.equal(s.sheet.style.transform, 'translate3d(0, 0px, 0)');
  t.mock.timers.runAll();
  assert.equal(s.sheet.dataset.snap, 'full');
});

test('Abbau mitten im Ziehen: will-change und alle Listener sind weg', (t) => {
  const s = open(t, 'half');
  s.drag([0, 300], [20, 310], [40, 330]);
  assert.equal(s.sheet.style.willChange, 'transform');
  s.ctl.destroy();
  assert.equal(s.sheet.style.willChange, '');
  assert.deepEqual(Object.keys(s.listeners), []);
});
