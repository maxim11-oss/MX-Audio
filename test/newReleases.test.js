// Aufruf: node --test test/newReleases.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEW_DAYS, MAX_ARTISTS, followedArtists, newFromArtists } from '../web/src/newReleases.js';

const a = 'a'.repeat(32);
const b = 'b'.repeat(32);
const NOW = Date.parse('2023-01-10T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

test('followedArtists: nimmt nur Künstler mit 32-Hex-Kennung, neueste zuerst, höchstens MAX_ARTISTS', () => {
  const entries = [
    { type: 'artist', id: a, addedAt: 100 },
    { type: 'artist', id: 'invalid', addedAt: 200 },
    { type: 'artist', id: b, addedAt: 50 },
    { type: 'album', id: a, addedAt: 300 }
  ];
  assert.deepEqual(followedArtists(entries), [a, b]);
});

test('followedArtists: sortiert nach addedAt absteigend', () => {
  const entries = [
    { type: 'artist', id: a, addedAt: 50 },
    { type: 'artist', id: b, addedAt: 100 }
  ];
  assert.deepEqual(followedArtists(entries), [b, a]);
});

test('followedArtists: begrenzt auf MAX_ARTISTS', () => {
  const entries = Array.from({ length: MAX_ARTISTS + 10 }, (_, i) => ({
    type: 'artist',
    id: `${String(i).padStart(32, '0')}`,
    addedAt: i
  }));
  const result = followedArtists(entries);
  assert.strictEqual(result.length, MAX_ARTISTS);
});

test('newFromArtists: filtert nach gefolgtem Künstler', () => {
  const albums = [
    {
      DateCreated: '2023-01-01T00:00:00Z',
      AlbumArtists: [{ Id: a }],
      Name: 'Album 1'
    },
    {
      DateCreated: '2023-01-02T00:00:00Z',
      ArtistItems: [{ Id: b }],
      Name: 'Album 2'
    }
  ];
  const artistIds = [a];
  const result = newFromArtists(albums, artistIds, NOW);
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].Name, 'Album 1');
});

test('newFromArtists: sortiert neueste zuerst', () => {
  const albums = [
    {
      DateCreated: '2023-01-01T00:00:00Z',
      AlbumArtists: [{ Id: a }],
      Name: 'Album 1'
    },
    {
      DateCreated: '2023-01-02T00:00:00Z',
      AlbumArtists: [{ Id: a }],
      Name: 'Album 2'
    }
  ];
  const artistIds = [a];
  const result = newFromArtists(albums, artistIds, NOW);
  assert.strictEqual(result[0].Name, 'Album 2');
  assert.strictEqual(result[1].Name, 'Album 1');
});

test('newFromArtists: leere Liste ohne Künstler', () => {
  const albums = [
    {
      DateCreated: '2023-01-01T00:00:00Z',
      AlbumArtists: [{ Id: a }],
      Name: 'Album 1'
    }
  ];
  const result = newFromArtists(albums, [], NOW);
  assert.deepEqual(result, []);
});

test('newFromArtists: ungültiges Datum fliegt raus', () => {
  const albums = [
    {
      DateCreated: 'invalid',
      AlbumArtists: [{ Id: a }],
      Name: 'Album 1'
    },
    {
      DateCreated: '2023-01-01T00:00:00Z',
      AlbumArtists: [{ Id: a }],
      Name: 'Album 2'
    }
  ];
  const artistIds = [a];
  const result = newFromArtists(albums, artistIds, NOW);
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].Name, 'Album 2');
});

test('newFromArtists: älter als NEW_DAYS fliegt raus, genau an der Grenze bleibt', () => {
  const albums = [
    { DateCreated: new Date(NOW - NEW_DAYS * DAY).toISOString(), AlbumArtists: [{ Id: a }], Name: 'Grenze' },
    { DateCreated: new Date(NOW - (NEW_DAYS + 1) * DAY).toISOString(), AlbumArtists: [{ Id: a }], Name: 'Zu alt' },
  ];
  assert.deepEqual(newFromArtists(albums, [a], NOW).map((album) => album.Name), ['Grenze']);
});
