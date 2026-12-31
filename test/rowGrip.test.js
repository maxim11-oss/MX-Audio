// Umsortieren am Griff (Warteschlange und „Playlist bearbeiten“): greifen, ziehen, loslassen, abbrechen, schnell nachgreifen.
// Die Bewegung selbst (dragSort.js) ist nachgebaut. Aufruf: node --test test/rowGrip.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

const stubs = {
  'haptics.js': 'export const tap = (ms) => globalThis.__taps.push(ms);',
  'react-dom': 'export const flushSync = (fn) => fn();',
  'dragSort.js': `
    export const scrollerOf = (row, fallback) => ['scroller', fallback];
    export const liftItem = (options) => {
      const lift = { options, moves: [], move: (x, y) => lift.moves.push([x, y]), drop: (commit, cancelled) => { lift.cancelled = cancelled; lift.land = (to) => commit(options.from, to); }, finish: () => lift.land(lift.goal) };
      globalThis.__lifts.push(lift);
      return lift;
    };`,
};
const { useQueueGestures } = await loadWith('queueGestures.js', stubs);
const { useRowGrip } = await loadWith('rowGrip.js', stubs);

function list(names, places, use = (actions) => useQueueGestures({ ...actions, remove() {} }).grip()) {
  globalThis.__taps = [];
  globalThis.__lifts = [];
  const ul = { children: [] };
  ul.children = names.map((name, i) => ({ name, parentElement: ul, dataset: places ? { q: String(places[i]) } : {} }));
  const calls = [];
  const grip = use({ move: (from, to) => calls.push([from, to]), setDragging: (at) => calls.push(at) });
  const event = (row, more) => ({
    clientX: 5, clientY: 50, pointerId: 1, pointerType: 'touch', button: 0, stopped: 0,
    stopPropagation() { this.stopped++; },
    currentTarget: { closest: () => row, setPointerCapture() {} },
    ...more,
  });
  return { ul, calls, grip, event, lifts: globalThis.__lifts, taps: globalThis.__taps };
}

test('Ziehen und Ankommen: erst abgelegt, dann verschoben, mit Vibrieren', () => {
  const s = list(['a', 'b', 'c', 'd']);
  const row = s.ul.children[1];
  s.grip.onPointerDown(s.event(row));
  assert.deepEqual(s.calls, [1]);
  assert.equal(s.lifts[0].options.from, 1);
  assert.equal(s.lifts[0].options.vertical, true);
  assert.deepEqual(s.lifts[0].options.scroller, ['scroller', s.ul]);
  s.lifts[0].options.onSlot();
  s.grip.onPointerMove(s.event(row, { clientY: 90 }));
  assert.deepEqual(s.lifts[0].moves, [[5, 90]]);
  s.grip.onPointerUp(s.event(row));
  // Nach dem Loslassen meldet der Browser noch das Ende der Zeiger-Erfassung: kein Abbruch
  s.grip.onLostPointerCapture(s.event(row));
  assert.equal(s.lifts[0].cancelled, false);
  assert.equal(row.dataset.landet, '');
  s.lifts[0].land(3);
  assert.deepEqual(s.calls, [1, null, [1, 3]]);
  assert.deepEqual(s.taps, [10, 6, 15]);
  assert.equal('landet' in row.dataset, false);
});

test('Trägt die Zeile data-q, gilt dieser Platz', () => {
  const s = list(['a', 'b', 'c'], [7, 8, 9]);
  s.grip.onPointerDown(s.event(s.ul.children[0]));
  s.grip.onPointerUp(s.event(s.ul.children[0]));
  s.lifts[0].land(2);
  assert.deepEqual(s.calls, [7, null, [7, 9]]);
});

test('Rückt die Liste während des Ziehens weiter, zählt der jetzige Platz', () => {
  const s = list(['a', 'b', 'c', 'd']);
  const row = s.ul.children[2];
  s.grip.onPointerDown(s.event(row));
  s.ul.children.shift();
  s.grip.onPointerUp(s.event(row));
  s.lifts[0].land(3);
  assert.deepEqual(s.calls, [2, null, [1, 2]]);
});

test('Abbruch und gleicher Platz verschieben nichts', () => {
  for (const stop of ['onPointerCancel', 'onLostPointerCapture']) {
    const s = list(['a', 'b']);
    s.grip.onPointerDown(s.event(s.ul.children[0]));
    s.grip[stop](s.event(s.ul.children[0]));
    assert.equal(s.lifts[0].cancelled, true);
    s.lifts[0].land(0);
    assert.deepEqual(s.calls, [0, null]);
    assert.deepEqual(s.taps, [10]);
  }
});

test('Schnell nachgreifen: Die vorige Zeile ist sofort da; ein zweiter Zeiger beim Ziehen zählt nicht', () => {
  const s = list(['a', 'b', 'c']);
  s.grip.onPointerDown(s.event(s.ul.children[0]));
  s.grip.onPointerDown(s.event(s.ul.children[2]));
  assert.equal(s.lifts.length, 1);
  s.grip.onPointerUp(s.event(s.ul.children[0]));
  s.lifts[0].goal = 1;
  s.grip.onPointerDown(s.event(s.ul.children[2]));
  assert.equal(s.lifts.length, 2);
  assert.deepEqual(s.calls, [0, null, [0, 1], 2]);
});

test('Rechte Maustaste greift nicht; das Wischen der Zeile bekommt vom Griff nichts mit', () => {
  const s = list(['a', 'b']);
  const right = s.event(s.ul.children[0], { pointerType: 'mouse', button: 2 });
  s.grip.onPointerDown(right);
  assert.equal(s.lifts.length, 0);
  assert.equal(right.stopped, 1);
});

test('„Playlist bearbeiten“: Scrollt nichts, zählt das ganze Bild statt der Liste', () => {
  const s = list(['a', 'b'], null, (actions) => useRowGrip(actions)());
  s.grip.onPointerDown(s.event(s.ul.children[0]));
  assert.deepEqual(s.lifts[0].options.scroller, ['scroller', undefined]);
  s.grip.onPointerUp(s.event(s.ul.children[0]));
  s.lifts[0].land(1);
  assert.deepEqual(s.calls, [0, null, [0, 1]]);
});
