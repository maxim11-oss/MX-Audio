// Aufruf: node --test test/tracksOf.test.js
// Titel einer Sammlung (web/src/tracksOf.js): dieselben Abfragen, die das Herunterladen festhält
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

const { tracksOf } = await loadWith('tracksOf.js', {
  'offline.js': `
    export const loadAlbum = async (id) => [{ Id: id }, { Items: ['Album ' + id] }];
    export const loadPlaylist = async (id) => ({ Items: ['Playlist ' + id] });
    export const loadFavorites = async () => ({ Items: ['Favorit'] });`,
});

test('tracksOf: Titel von Album, Playlist und Favoriten', async () => {
  assert.deepEqual(await tracksOf({ type: 'album', id: 'a' }), ['Album a']);
  assert.deepEqual(await tracksOf({ type: 'playlist', id: 'p' }), ['Playlist p']);
  assert.deepEqual(await tracksOf({ type: 'favorites', id: 'favorites' }), ['Favorit']);
});

test('tracksOf: ein Fehler beim Laden kommt beim Aufrufer an', async () => {
  const broken = await loadWith('tracksOf.js', {
    'offline.js': "const fail = async () => { throw new Error('kein Netz'); }; export { fail as loadAlbum, fail as loadPlaylist, fail as loadFavorites };",
  });
  await assert.rejects(broken.tracksOf({ type: 'album', id: 'a' }), /kein Netz/);
});
