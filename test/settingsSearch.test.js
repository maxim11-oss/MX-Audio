// Aufruf: node --test test/settingsSearch.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { findEntries } from '../web/src/pages/settings/sections.js';

const entry = { section: 'playback', id: 'crossfade', title: 'Überblenden', hint: 'Aus heißt lückenlos, ohne Pause.', words: 'gapless' };
const other = { section: 'look', id: 'theme', title: 'Farbschema', hint: '' };
const entries = [entry, other];

test('Suche in den Einstellungen: Umlaute, Akzente und Großschreibung zählen nicht', () => {
  assert.deepEqual(findEntries(entries, 'uberblenden'), [entry]);
  assert.deepEqual(findEntries(entries, 'ÜBERBLENDEN'), [entry]);
  assert.deepEqual(findEntries(entries, 'heisst'), [entry]);
});

test('Suche in den Einstellungen: jedes Wort muss vorkommen, auch im Namen des Bereichs', () => {
  assert.deepEqual(findEntries(entries, 'gapless klang'), [entry]);
  assert.deepEqual(findEntries(entries, 'gapless farbschema'), []);
  assert.equal(findEntries(entries, '  '), null);
});
