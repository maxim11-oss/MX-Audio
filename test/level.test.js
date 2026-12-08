// Aufruf: node --test test/level.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { levelFactor, albumInOrder } from '../web/src/level.js';

const db = (factor) => 20 * Math.log10(factor);

test('Angleichen aus: Faktor 1; ohne Messwert ebenfalls', () => {
  assert.equal(levelFactor({ gainDb: -10 }, false), 1);
  assert.equal(levelFactor({}, true), 1);
  assert.equal(levelFactor(null, true), 1);
});

test('Titelwert mit Aufschlag, nie angehoben', () => {
  assert.ok(Math.abs(db(levelFactor({ gainDb: -10 }, true)) - -4) < 1e-9);
  assert.equal(levelFactor({ gainDb: 3 }, true), 1);
});

test('Albumwert nur im Albummodus und wenn er da ist', () => {
  const track = { gainDb: -12, albumGainDb: -6 };
  assert.ok(Math.abs(db(levelFactor(track, true, false)) - -6) < 1e-9);
  assert.ok(Math.abs(db(levelFactor(track, true, true)) - 0) < 1e-9);
  assert.ok(Math.abs(db(levelFactor({ gainDb: -12 }, true, true)) - -6) < 1e-9);
});

test('Album in Reihenfolge: Nachbarn aus demselben Album, ohne Zufall', () => {
  const q = [{ albumId: 'a' }, { albumId: 'a' }, { albumId: 'b' }, { albumId: 'c' }, {}];
  assert.equal(albumInOrder(q, 0, false), true);
  assert.equal(albumInOrder(q, 1, false), true);
  assert.equal(albumInOrder(q, 2, false), false);
  assert.equal(albumInOrder(q, 3, false), false);
  assert.equal(albumInOrder(q, 4, false), false);
  assert.equal(albumInOrder(q, 0, true), false);
});

test('ohne Titelwert gilt der Albumwert, auch außerhalb des Albummodus', () => {
  const f = levelFactor({ gainDb: null, albumGainDb: -8.2 }, true, false);
  assert.ok(Math.abs(f - Math.pow(10, -2.2 / 20)) < 1e-9);
  assert.equal(levelFactor({ gainDb: null, albumGainDb: null }, true, true), 1);
});
