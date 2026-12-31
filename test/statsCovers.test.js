// Aufruf: node --test test/statsCovers.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { coverKey } from '../web/src/pages/stats/coverKey.js';
import { playsText } from '../web/src/format.js';

test('Zwei Titel gleichen Namens von verschiedenen Künstlern haben verschiedene Schlüssel', () => {
  const a = coverKey('tracks', { name: 'Intro', artist: 'The xx' });
  const b = coverKey('tracks', { name: 'Intro', artist: 'M83' });
  assert.notEqual(a, b);
});

test('Schreibweise des Namens ändert den Schlüssel nicht', () => {
  assert.equal(coverKey('tracks', { name: 'Intro', artist: 'The XX' }), coverKey('tracks', { name: 'intro', artist: 'xx' }));
});

test('Künstler in japanischer und koreanischer Schrift teilen kein Bild', () => {
  assert.notEqual(coverKey('artists', { name: '宇多田ヒカル' }), coverKey('artists', { name: '방탄소년단' }));
  assert.equal(coverKey('artists', { name: 'A$AP Rocky' }), coverKey('artists', { name: 'ASAP Rocky' }));
});

test('Album „Queen“ und Künstler „Queen“ teilen kein Bild', () => {
  assert.notEqual(coverKey('albums', { name: 'Queen', artist: 'Queen' }), coverKey('artists', { name: 'Queen' }));
});

test('Mit Bibliotheks-Id gilt die Id, der Name nur ohne', () => {
  assert.equal(coverKey('albums', { id: 'abc', name: 'Home', artist: 'A' }), coverKey('albums', { id: 'abc', name: 'Heim', artist: 'B' }));
  assert.notEqual(coverKey('albums', { id: 'abc', name: 'Home' }), coverKey('albums', { id: 'abd', name: 'Home' }));
  assert.equal(coverKey('tracks', { name: 'x', item: { Id: '7' } }), coverKey('tracks', { name: 'y', item: { Id: '7' } }));
});

test('playsText: Einzahl nur bei genau 1', () => {
  assert.equal(playsText(1), '1 Wiedergabe');
  assert.equal(playsText(0), '0 Wiedergaben');
  assert.equal(playsText(2), '2 Wiedergaben');
  assert.equal(playsText(1234), '1.234 Wiedergaben');
});
