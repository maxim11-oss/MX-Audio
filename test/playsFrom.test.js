import test from 'node:test';
import assert from 'node:assert/strict';
import { DOWNLOADS_FROM, FAVORITES_FROM, fromAlbum, fromArtist, fromEntry, fromPlaylist, playsFrom } from '../web/src/playsFrom.js';

test('dieselbe Playlist, dasselbe Album, derselbe Künstler', () => {
  assert.equal(playsFrom(fromPlaylist('p1', 'RAP'), fromPlaylist('p1', 'RAP')), true);
  assert.equal(playsFrom(fromAlbum('a1', 'X'), fromAlbum('a1', 'X')), true);
  assert.equal(playsFrom(fromArtist('k1', 'X'), fromArtist('k1', 'X')), true);
});

test('gleicher Name, andere Kennung: läuft nicht', () => {
  assert.equal(playsFrom(fromPlaylist('p2', 'RAP'), fromPlaylist('p1', 'RAP')), false);
  // Album und Künstler gleichen Namens
  assert.equal(playsFrom(fromArtist('k1', 'Metallica'), fromAlbum('a1', 'Metallica')), false);
  // Eine eigene Playlist namens „Favoriten“ ist nicht die Favoriten
  assert.equal(playsFrom(FAVORITES_FROM, fromPlaylist('p9', 'Favoriten')), false);
});

test('umbenannte Playlist läuft weiter', () => {
  assert.equal(playsFrom(fromPlaylist('p1', 'Neuer Name'), fromPlaylist('p1', 'RAP')), true);
});

test('Album leuchtet nicht, wenn sein Titel aus einer Playlist läuft', () => {
  assert.equal(playsFrom(fromAlbum('a1', 'X'), fromPlaylist('p1', 'RAP'), 'a1'), false);
});

test('Herkunft unbekannt: das Album des Titels', () => {
  assert.equal(playsFrom(fromAlbum('a1', 'X'), null, 'a1'), true);
  assert.equal(playsFrom(fromAlbum('a2', 'X'), null, 'a1'), false);
  assert.equal(playsFrom(fromPlaylist('p1', 'RAP'), null, 'a1'), false);
  assert.equal(playsFrom(fromAlbum('a1', 'X'), null, undefined), false);
});

test('Seiten ohne Kennung: Art und Name', () => {
  const genre = (name) => ({ label: 'Aus dem Genre', name });
  assert.equal(playsFrom(genre('Rap'), genre('Rap')), true);
  assert.equal(playsFrom(genre('Rap'), genre('Rock')), false);
  assert.equal(playsFrom(fromPlaylist('p1', 'Rap'), genre('Rap')), false);
  assert.equal(playsFrom(undefined, genre('Rap')), false);
});

test('Einträge der Bibliothek', () => {
  assert.deepEqual(fromEntry({ type: 'album', id: 'a1', name: 'X' }), fromAlbum('a1', 'X'));
  assert.equal(fromEntry({ type: 'favorites', id: 'favorites' }), FAVORITES_FROM);
  assert.equal(fromEntry({ type: 'downloads' }), DOWNLOADS_FROM);
  assert.equal(fromEntry({ type: 'genre', id: 'g' }), null);
});
