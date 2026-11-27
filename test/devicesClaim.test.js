import test from 'node:test';
import assert from 'node:assert/strict';
import { castWindow, createStartDetector, GAP } from '../web/src/devicesClaim.js';

test('erstes Abspielen zaehlt, laufende Wiedergabe nicht noch einmal', () => {
  const started = createStartDetector();
  assert.equal(started(false, 0), false);
  assert.equal(started(true, 1000), true);
  assert.equal(started(true, 2000), false);
});

test('kurze Luecke beim Titelwechsel zaehlt nicht', () => {
  const started = createStartDetector();
  started(true, 0);
  started(false, 10000);
  assert.equal(started(true, 10000 + GAP - 1), false);
});

test('nach laengerer Pause zaehlt Weiter wieder', () => {
  const started = createStartDetector();
  started(true, 0);
  started(false, 10000);
  assert.equal(started(false, 11000), false);
  assert.equal(started(true, 10000 + GAP), true);
});

test('Ausschnitt der Warteschlange behaelt den gewaehlten Titel', () => {
  const list = Array.from({ length: 300 }, (_, i) => i);
  const part = castWindow(list, 150, 100, (x) => x);
  assert.equal(part.queue.length, 100);
  assert.equal(part.queue[part.index], 150);
  assert.equal(castWindow(list, 299, 100, (x) => x).queue.at(-1), 299);
});

test('nicht uebertragbare Titel fallen weg, der gewaehlte darf keiner sein', () => {
  const map = (x) => (x % 2 ? x : null);
  assert.deepEqual(castWindow([0, 1, 2, 3], 3, 100, map), { queue: [1, 3], index: 1 });
  assert.equal(castWindow([0, 1, 2, 3], 2, 100, map), null);
});
