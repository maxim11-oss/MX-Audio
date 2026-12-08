// Aufruf: node --test test/friendly.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { friendly } from '../web/src/friendly.js';

test('Netzfehler werden zu einem deutschen Satz', () => {
  assert.equal(friendly(new TypeError('Failed to fetch'), 'x'), 'Keine Verbindung. Versuch es gleich noch einmal.');
  assert.equal(friendly(new Error('Load failed'), 'x'), 'Keine Verbindung. Versuch es gleich noch einmal.');
});
test('deutsche Texte gehen durch, englische und Kennungen nicht', () => {
  assert.equal(friendly(new Error('Das Gerät ist nicht erreichbar.'), 'x'), 'Das Gerät ist nicht erreichbar.');
  assert.equal(friendly(new Error('Unauthorized'), 'Ersatz'), 'Ersatz');
  assert.equal(friendly(new Error('social_unavailable'), 'Ersatz'), 'Ersatz');
  assert.equal(friendly(new Error('Cannot read properties of undefined'), 'Ersatz'), 'Ersatz');
  assert.equal(friendly(undefined, 'Ersatz'), 'Ersatz');
});
