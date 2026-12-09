import test from 'node:test';
import assert from 'node:assert/strict';
import { tabStop } from '../web/src/rovingKeys.js';

test('Pfeiltasten: der gewählte Eintrag ist per Tab erreichbar, die anderen nicht', () => {
  assert.equal(tabStop(true, 2, true), 0);
  assert.equal(tabStop(false, 0, true), -1);
  assert.equal(tabStop(false, 3, true), -1);
});

test('Pfeiltasten: ohne Auswahl (eigene Akzentfarbe) nimmt der erste Eintrag den Platz', () => {
  assert.equal(tabStop(false, 0, false), 0);
  assert.equal(tabStop(false, 1, false), -1);
});
