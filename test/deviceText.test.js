// Aufruf: node --test test/deviceText.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceText } from '../web/src/devicesClaim.js';

const track = { name: 'Sleeping Beauty Syndrome', artist: 'April Rain' };

test('das gewählte Gerät sagt, was dort läuft', () => {
  assert.equal(deviceText({ current: true, track, playing: true }), 'Sleeping Beauty Syndrome · April Rain');
  assert.equal(deviceText({ current: true, track, playing: false }), 'Pausiert · Sleeping Beauty Syndrome');
  assert.equal(deviceText({ current: true, track: { name: 'A' }, playing: true }), 'A');
  assert.equal(deviceText({ current: true, self: true }), 'Hier läuft gerade nichts');
  assert.equal(deviceText({ current: true, connected: true }), 'Verbunden. Wähle einen Titel.');
});

test('die anderen sagen, was ein Tipp bewirkt, und nennen keinen zweiten Titel', () => {
  for (const action of ['cast', 'pull', 'handoff']) assert.equal(deviceText({ current: false, track, action }), 'Hier weiterhören');
  assert.equal(deviceText({ current: false, action: 'connect' }), 'Hier hören');
  assert.equal(deviceText({ current: false, self: true, track, action: 'disconnect' }), 'Hier hören');
  // Nur verbinden: Dort geht dann genau dieser Titel weiter
  assert.equal(deviceText({ current: false, track, action: 'connect' }), 'Pausiert · Sleeping Beauty Syndrome');
});

test('Umzug und Spotify gehen vor', () => {
  assert.equal(deviceText({ current: false, moving: 'Wird gesendet …', action: 'cast', blocked: true }), 'Wird gesendet …');
  assert.equal(deviceText({ current: false, blocked: true, action: 'cast' }), 'Geht nicht mit Spotify-Titeln');
});

test('Musik, die nur auf diesem PC liegt: eigener Hinweis statt „Spotify“', () => {
  assert.equal(deviceText({ current: false, blocked: 'local', action: 'cast' }), 'Geht nicht mit Musik von diesem PC');
  assert.equal(deviceText({ current: false, blocked: 'spotify', action: 'cast' }), 'Geht nicht mit Spotify-Titeln');
});
