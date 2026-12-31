// Aufruf: node --test test/playlistSort.test.js
// Gemerkte Sortierung von Playlists und Favoriten (web/src/pages/music/playlistSort.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

const saved = new Map();
globalThis.localStorage = {
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: (key) => saved.delete(key),
};
const { usePlaylistSort } = await loadWith('pages/music/playlistSort.js');

// Der nachgebaute useState merkt sich nichts: Jeder Aufruf ist ein neues Öffnen der Seite
const sortOf = (id, fallback) => {
  const [{ by, desc }] = usePlaylistSort(id, fallback);
  return { by, desc };
};
const choose = (id, by, fallback) => usePlaylistSort(id, fallback)[1](by);
test.beforeEach(() => saved.clear());

test('Playlist: ohne Wahl die eigene Reihenfolge, sonst die gemerkte je Playlist', () => {
  assert.deepEqual(sortOf('p'), { by: 'custom', desc: false });
  choose('p', 'artist');
  assert.equal(saved.get('musikapp.playlistSort.p'), '{"by":"artist","desc":false}');
  assert.deepEqual(sortOf('p'), { by: 'artist', desc: false });
  assert.deepEqual(sortOf('q'), { by: 'custom', desc: false });
});

test('Playlist: dieselbe Wahl dreht die Richtung, die eigene Reihenfolge löscht die Wahl', () => {
  choose('p', 'title');
  choose('p', 'title');
  assert.deepEqual(sortOf('p'), { by: 'title', desc: true });
  choose('p', 'album');
  assert.deepEqual(sortOf('p'), { by: 'album', desc: false });
  choose('p', 'custom');
  assert.equal(saved.size, 0);
  choose('p', 'custom');
  assert.deepEqual(sortOf('p'), { by: 'custom', desc: false });
});

test('Favoriten: Vorgabe ist „Titel“ aufsteigend, absteigend bleibt gemerkt', () => {
  assert.deepEqual(sortOf('favorites', 'title'), { by: 'title', desc: false });
  choose('favorites', 'title', 'title');
  assert.deepEqual(sortOf('favorites', 'title'), { by: 'title', desc: true });
  choose('favorites', 'title', 'title');
  assert.deepEqual(sortOf('favorites', 'title'), { by: 'title', desc: false });
});

test('Kaputte oder unbekannte Werte: die Vorgabe', () => {
  for (const value of ['{kaputt', 'null', '{"by":"farbe"}', '{"by":"custom","desc":true}']) {
    saved.set('musikapp.playlistSort.p', value);
    assert.deepEqual(sortOf('p'), { by: 'custom', desc: false });
    assert.deepEqual(sortOf('p', 'title'), { by: 'title', desc: false });
  }
});
