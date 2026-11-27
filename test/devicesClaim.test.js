import test from 'node:test';
import assert from 'node:assert/strict';
import { createStartDetector, GAP } from '../web/src/devicesClaim.js';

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
