import test from 'node:test';
import assert from 'node:assert/strict';
import { heardEnough } from '../web/src/heard.js';

test('zählt ab 90 % der Länge', () => {
  assert.equal(heardEnough(179, 200), false);
  assert.equal(heardEnough(180, 200), true);
  // Ganz durchgelaufen, die Stelle liegt knapp vor dem Ende
  assert.equal(heardEnough(199.9, 200), true);
  assert.equal(heardEnough(30, 200), false);
});

test('mindestens 20 Sekunden, kurze Titel müssen ganz laufen', () => {
  assert.equal(heardEnough(19, 21), false);
  assert.equal(heardEnough(20, 21), true);
  assert.equal(heardEnough(13, 15), false);
  assert.equal(heardEnough(14.2, 15), true);
});

test('Länge unbekannt: ab 20 Sekunden', () => {
  assert.equal(heardEnough(19, 0), false);
  assert.equal(heardEnough(20, 0), true);
});
