// Aufruf: node --test test/statsTops.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountText, groupTops, keyOf, myTops } from '../web/src/pages/stats/tops.js';
import { heroImage } from '../web/src/pages/stats/statsMath.js';
import { byLastMessage, previewOf } from '../web/src/threadText.js';

const names = (list) => list.map((entry) => entry.name);

test('Titel stehen nach Wiedergaben, auch wenn Last.fm mehr gezählt hat', () => {
  const data = {
    topTracks: [
      { item: { Id: 'a', Name: 'Erster', Artists: ['Anna'] }, plays: 10 },
      { item: { Id: 'b', Name: 'Zweiter', Artists: ['Ben'] }, plays: 8 },
    ],
  };
  assert.deepEqual(names(myTops(data).tracks), ['Erster', 'Zweiter']);
  const both = myTops(data, { tracks: [{ name: 'Zweiter', artist: 'Ben', plays: 12 }] }).tracks;
  assert.deepEqual(both.map((t) => [t.name, t.plays]), [['Zweiter', 12], ['Erster', 10]]);
});

test('Künstler und Alben stehen nach Hörzeit, nicht nach Wiedergaben', () => {
  const data = {
    topArtists: [{ id: '1', name: 'Oft', plays: 30, seconds: 600 }, { id: '2', name: 'Lange', plays: 10, seconds: 1200 }],
    topAlbums: [{ id: '3', name: 'Oft', artist: 'X', plays: 30, seconds: 600 }, { id: '4', name: 'Lange', artist: 'Y', plays: 10, seconds: 1200 }],
  };
  const tops = myTops(data);
  assert.deepEqual(names(tops.artists), ['Lange', 'Oft']);
  assert.deepEqual(names(tops.albums), ['Lange', 'Oft']);
});

test('Freunde: mit Hörzeit nach Minuten, ein älterer Dienst ohne Hörzeit behält Reihenfolge und Wiedergaben', () => {
  const list = [{ id: '1', name: 'Oft', plays: 30 }, { id: '2', name: 'Lange', plays: 10 }];
  const old = groupTops({ users: [], group: { top: [], artists: list, albums: [] } }).artists;
  assert.deepEqual(names(old), ['Oft', 'Lange']);
  assert.equal(amountText('artists', old[0]), '30\u00a0Mal');
  const timed = list.map((entry, i) => ({ ...entry, seconds: [600, 1200][i] }));
  const now = groupTops({ users: [], group: { top: [], artists: timed, albums: [] } }).artists;
  assert.deepEqual(names(now), ['Lange', 'Oft']);
  assert.equal(amountText('artists', now[0]), '20\u00a0Min.');
});

test('Zahl am Platz: „11 Mal“ bei Titeln, Minuten bei Künstlern, mindestens eine, nie ein Malzeichen', () => {
  assert.equal(amountText('tracks', { plays: 11, time: 900 }), '11\u00a0Mal');
  assert.equal(amountText('artists', { plays: 40, time: 8880 }), '148\u00a0Min.');
  assert.equal(amountText('albums', { plays: 1, time: 20 }), '1\u00a0Min.');
});

test('Schlüssel eines Platzes: Kennung, sonst Künstler und Name', () => {
  assert.equal(keyOf({ id: 'abc' }), 'abc');
  assert.equal(keyOf({ item: { Id: 'def' } }), 'def');
  assert.equal(keyOf({ artist: 'A', name: 'B' }), 'A-B');
});

test('Kopffarbe: Cover des Top-Titels, sonst Album, sonst Künstler, sonst keine', () => {
  const tracks = [{ item: { AlbumPrimaryImageTag: 'x', AlbumId: 'titel' } }];
  const albums = [{ id: 'album', hasImage: true }];
  const artist = { id: 'kuenstler', hasImage: true };
  assert.equal(heroImage({ tracks, albums, artist }), 'titel');
  assert.equal(heroImage({ tracks: [{ item: { AlbumId: 'ohne' } }], albums, artist }), 'album');
  assert.equal(heroImage({ tracks: [], albums: [{ image: 'https://bild' }], artist }), 'https://bild');
  assert.equal(heroImage({ tracks: [], albums: [], artist }), 'kuenstler');
  assert.equal(heroImage({ tracks: [], albums: [], artist: undefined }), null);
});

test('Vorschau eines Chats: „Du:“ nur bei eigenen Nachrichten, Titel benannt', () => {
  assert.equal(previewOf({ friendId: 'f', last: { type: 'track', from: 'f', preview: 'Intro' } }), 'Titel: Intro');
  assert.equal(previewOf({ friendId: 'f', last: { type: 'text', from: 'ich', preview: 'Hallo' } }), 'Du: Hallo');
  assert.equal(previewOf(undefined), 'Noch keine Nachrichten');
});

test('Freunde nach jüngster Nachricht, ohne Nachricht nach Namen', () => {
  const friends = ['Dora', 'Ben', 'Anna', 'Cara'].map((name) => ({ id: name, name }));
  const threads = [{ friendId: 'Ben', last: { at: 100 } }, { friendId: 'Cara', last: { at: 200 } }];
  assert.deepEqual(byLastMessage(friends, threads).map(({ friend }) => friend.name), ['Cara', 'Ben', 'Anna', 'Dora']);
});
