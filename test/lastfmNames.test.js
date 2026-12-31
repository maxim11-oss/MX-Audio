// Aufruf: node --test test/lastfmNames.test.js
// Empfehlungen aus Last.fm vergleichen Künstlernamen (server/lastfm.js, normalize): Jede Schrift zählt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize } from '../server/lastfm.js';

test('Lateinische und kyrillische Namen wie bisher', () => {
  for (const [name, wanted] of [['The Weeknd', 'weeknd'], ['Travi$ Scott', 'travis scott'], ['Beyoncé', 'beyonce'], ['Simon & Garfunkel', 'simon and garfunkel'], ['Кино', 'кино'], ['AC/DC', 'ac dc'], ['', ''], [null, '']]) assert.equal(normalize(name), wanted);
});

test('Japanische, koreanische und griechische Namen bleiben verschieden und nie leer', () => {
  const names = ['宇多田ヒカル', '방탄소년단', 'ガガ', 'カカ', 'Σταύρος'].map(normalize);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every(Boolean));
  assert.equal(names[1], '방탄소년단');
});
