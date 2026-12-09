// Aufruf: node --test test/nowplayingKeys.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { positionText, sliderKey, volumeText } from '../web/src/nowplaying/sliderKeys.js';
import { friendly as friendlyError } from '../web/src/friendly.js';
import { canSaveQueue } from '../web/src/nowplaying/queueSave.js';

const pos = { min: 0, max: 225, small: 5, big: 30 };
const key = (k, extra = {}) => ({ key: k, ...extra });

test('Pfeile spulen 5 s, Bild hoch/runter 30 s, begrenzt auf die Länge', () => {
  assert.equal(sliderKey(key('ArrowRight'), { ...pos, value: 10 }), 15);
  assert.equal(sliderKey(key('ArrowLeft'), { ...pos, value: 10 }), 5);
  assert.equal(sliderKey(key('ArrowLeft'), { ...pos, value: 3 }), 0);
  assert.equal(sliderKey(key('PageUp'), { ...pos, value: 200 }), 225);
  assert.equal(sliderKey(key('PageDown'), { ...pos, value: 100 }), 70);
});

test('andere Tasten und Tastenkürzel bleiben dem Browser', () => {
  assert.equal(sliderKey(key('Home'), { ...pos, value: 10 }), null);
  assert.equal(sliderKey(key('a'), { ...pos, value: 10 }), null);
  assert.equal(sliderKey(key('ArrowRight', { ctrlKey: true }), { ...pos, value: 10 }), null);
  assert.equal(sliderKey(key('ArrowRight', { shiftKey: true }), { ...pos, value: 10 }), null);
});

test('Lautstärke in 5-%-Schritten', () => {
  const vol = { min: 0, max: 1, small: 0.05, big: 0.2 };
  assert.equal(Math.round(sliderKey(key('ArrowUp'), { ...vol, value: 0.37 }) * 100), 42);
  assert.equal(sliderKey(key('ArrowUp'), { ...vol, value: 0.98 }), 1);
});

test('Werte für Screenreader', () => {
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  assert.equal(positionText(83, 225, clock), '1:23 von 3:45');
  assert.equal(volumeText(0.374), '37 Prozent');
});

test('friendlyError: rohe Netz- und Serverfehler werden verständlich', () => {
  assert.equal(friendlyError(new TypeError('Failed to fetch')), 'Keine Verbindung. Versuch es gleich noch einmal.');
  assert.equal(friendlyError(Object.assign(new Error('x'), { name: 'AbortError' })), 'Keine Verbindung. Versuch es gleich noch einmal.');
  assert.equal(friendlyError(new Error('Unauthorized'), 'Das Gerät antwortet nicht.'), 'Das Gerät antwortet nicht.');
  assert.equal(friendlyError(new Error('TypeError: x is undefined'), 'Nicht geklappt.'), 'Nicht geklappt.');
  assert.equal(friendlyError(new Error('Das andere Gerät ist nicht mehr da.')), 'Das andere Gerät ist nicht mehr da.');
  assert.equal(friendlyError(null, 'Nicht geklappt.'), 'Nicht geklappt.');
  assert.equal(friendlyError(new Error('Verbinde zuerst Spotify.')), 'Verbinde zuerst Spotify.');
  assert.equal(friendlyError(new Error('Zu viele offene Anfragen.')), 'Zu viele offene Anfragen.');
  assert.equal(friendlyError(new Error('Failed to fetch')), 'Keine Verbindung. Versuch es gleich noch einmal.');
  assert.equal(friendlyError(new Error('social_unavailable'), 'Ersatz'), 'Ersatz');
});

test('canSaveQueue: nur Jellyfin-Titel ab dem laufenden zählen', () => {
  const q = [{ id: 'a' }, { id: 'b', spotify: true }, { id: 'c', local: true }];
  assert.equal(canSaveQueue(q, 0), true);
  assert.equal(canSaveQueue(q, 1), false);
});
