// Aufruf: node --test test/statsTops.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountText, groupTops, keyOf, myTops } from '../web/src/pages/stats/tops.js';
import { heroImage, namesIn, splitGroups, tasteOf } from '../web/src/pages/stats/statsMath.js';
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

test('Sammelnamen: „/“ trennt ab drei Namen oder wenn einer bekannt ist, „AC/DC“ bleibt ganz', () => {
  const known = new Set(['fakemink']);
  assert.deepEqual(namesIn('fakemink/Skepta', known), ['fakemink', 'Skepta']);
  assert.deepEqual(namesIn('A$AP Rocky/Imogen Heap/Clams Casino', known), ['A$AP Rocky', 'Imogen Heap', 'Clams Casino']);
  assert.deepEqual(namesIn('AC/DC', known), ['AC/DC']);
  assert.deepEqual(namesIn('Don Toliver Feat. Teezo Touchdown', known), ['Don Toliver', 'Teezo Touchdown']);
});

test('Gemeinsamer Geschmack: jeder Künstler einmal, Wiedergaben zusammengezählt', () => {
  const user = {
    shared: {
      artists: [{ id: '1', name: 'Don Toliver', mine: 5, theirs: 3 }, { id: '2', name: 'Don Toliver Feat. Teezo Touchdown', mine: 2, theirs: 4 }],
      tracks: [{ id: 't', name: 'Lied', artist: 'Don Toliver/Skepta', mine: 1, theirs: 1 }],
    },
    topArtists: [{ id: '1', name: 'Don Toliver', plays: 9 }, { id: '2', name: 'Don Toliver Feat. Teezo Touchdown', plays: 5 }, { id: '3', name: 'Joji', plays: 2 }, { id: '4', name: 'reezy', plays: 1 }],
  };
  const taste = tasteOf(user, { users: [user], group: { artists: [] } });
  assert.deepEqual(taste.artists, [{ id: '1', name: 'Don Toliver', mine: 7, theirs: 7 }, { id: null, name: 'Teezo Touchdown', mine: 2, theirs: 4 }]);
  assert.equal(taste.tracks[0].artist, 'Don Toliver, Skepta');
  assert.deepEqual(taste.top, ['Don Toliver', 'Teezo Touchdown', 'Joji']);
});

test('Top-Künstler der Freunde: Hörer eines Sammeleintrags zählen bei jedem Künstler, die Eingabe bleibt unberührt', () => {
  const list = [{ id: '1', name: 'Anna', plays: 5, listeners: [{ id: 'x', plays: 5 }] }, { id: '2', name: 'Anna/Ben', plays: 3, listeners: [{ id: 'x', plays: 1 }, { id: 'y', plays: 2 }] }];
  const [anna, ben] = splitGroups(list);
  assert.deepEqual([anna.plays, anna.listeners], [8, [{ id: 'x', plays: 6 }, { id: 'y', plays: 2 }]]);
  assert.deepEqual([ben.name, ben.plays], ['Ben', 3]);
  assert.equal(list[0].listeners[0].plays, 5);
});

test('Namen in jeder Schrift bleiben getrennt, Björk und Bjork zählen zusammen', () => {
  const data = {
    topArtists: [{ id: 'a', name: '宇多田ヒカル', plays: 10 }, { id: 'b', name: 'Björk', plays: 6 }, { id: 'c', name: '!!!', plays: 3 }],
    topTracks: [
      { item: { Id: 't', Name: 'カワキヲアメク', Artists: ['美波'] }, plays: 5 },
      { item: { Id: 'u', Name: '無能', Artists: ['美波'] }, plays: 4 },
    ],
  };
  const fm = { artists: [{ name: 'Bjork', plays: 9 }, { name: '방탄소년단', plays: 7 }, { name: '???', plays: 2 }] };
  const { artists, tracks } = myTops(data, fm);
  assert.equal(artists.length, 5);
  assert.deepEqual(Object.fromEntries(artists.map((a) => [a.name, a.plays])), { 宇多田ヒカル: 10, Björk: 9, 방탄소년단: 7, '!!!': 3, '???': 2 });
  assert.deepEqual(names(tracks), ['カワキヲアメク', '無能']);
});
