// Aufruf: node --test test/recentAlbums.test.js
// „Zuletzt gehört“ auf der Startseite: laufendes Album sofort vorn (web/src/recentAlbums.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { albumOfPlaying, mergeRecent, putFirst } from '../web/src/recentAlbums.js';

const album = (Id) => ({ Id, Name: Id, AlbumArtist: 'A', ImageTags: {} });

test('nur Jellyfin-Titel mit Album ergeben ein Album', () => {
  assert.equal(albumOfPlaying(null), null);
  assert.equal(albumOfPlaying({ albumId: null }), null);
  assert.equal(albumOfPlaying({ albumId: 'x', local: true }), null);
  assert.equal(albumOfPlaying({ albumId: 'x', spotify: true }), null);
  const mit = albumOfPlaying({ albumId: 'x', album: 'X', mainArtist: 'M', imageId: 'x' });
  assert.equal(mit.Id, 'x');
  assert.equal(mit.AlbumArtist, 'M');
  assert.ok(mit.ImageTags.Primary);
  // Cover gehört zum Titel, nicht zum Album: kein Albumbild behaupten
  assert.deepEqual(albumOfPlaying({ albumId: 'x', imageId: 'titel' }).ImageTags, {});
});

test('ein neues Album rückt nach vorn, ohne Doppelte und mit Höchstzahl', () => {
  const list = [album('a'), album('b')];
  assert.deepEqual(putFirst(list, album('b')).map((a) => a.Id), ['b', 'a']);
  assert.equal(putFirst(list, album('a')), list);
  assert.equal(putFirst(list, null), list);
  assert.deepEqual(putFirst(list, album('c'), 2).map((a) => a.Id), ['c', 'a']);
});

test('Sitzung steht vor dem Stand von Jellyfin, ohne Doppelte', () => {
  const server = [album('a'), album('b'), album('c')];
  assert.equal(mergeRecent([], server), server);
  assert.deepEqual(mergeRecent([album('c'), album('z')], server).map((a) => a.Id), ['c', 'z', 'a', 'b']);
});
