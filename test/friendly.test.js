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
test('deutsche Servermeldungen ohne Umlaut und Stoppwort gehen durch', () => {
  for (const text of ['Verbinde zuerst Spotify (Einstellungen → Spotify).', 'Zu viele offene Anfragen.', 'Diese Datei gibt es schon.', 'Spotify hat keinen dauerhaften Zugang ausgestellt.']) {
    assert.equal(friendly(new Error(text), 'x'), text);
  }
  assert.equal(friendly(new Error('Verbinde zuerst Spotify.'), 'x'), 'Verbinde zuerst Spotify.');
});
test('Technik-Texte werden ersetzt', () => {
  for (const text of ['Unauthorized', 'social_unavailable', 'Internal Server Error', 'HTTP 502', 'Unexpected token < in JSON at position 0', 'TypeError: x is undefined', 'Not Found']) {
    assert.equal(friendly(new Error(text), 'Ersatz'), 'Ersatz', text);
  }
});
