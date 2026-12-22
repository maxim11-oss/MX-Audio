// Aufruf: node --test test/newReleases.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEW_DAYS, MAX_ARTISTS, PER_ARTIST, followedArtists, newFromArtists } from '../web/src/newReleases.js';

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

test('followedArtists: doppelte Künstler nur einmal', () => {
  assert.deepEqual(followedArtists([{ type: 'artist', id: a, addedAt: 2 }, { type: 'artist', id: a, addedAt: 1 }, { type: 'artist', id: b }]), [a, b]);
});

const album = (Name, artist, hour, extra = {}) => ({ Id: `${artist[0]}-${Name}`, Name, AlbumArtists: [{ Id: artist }], DateCreated: new Date(NOW - hour * 60 * 60 * 1000).toISOString(), ...extra });
const shown = (albums) => newFromArtists(albums, [a, b], NOW).map((x) => x.Name);

test('newFromArtists: andere Ausgabe desselben Albums steht nur einmal da, die neueste bleibt', () => {
  assert.deepEqual(shown([album('Views (Deluxe Edition)', a, 1), album('Views', a, 2), album('Views [Explicit]', a, 3)]), ['Views (Deluxe Edition)']);
  // Live-Album, Teil 2 und das gleichnamige Album eines anderen Künstlers sind etwas anderes
  assert.deepEqual(shown([album('Views', a, 1), album('Views (Live)', a, 2), album('Views (Part 2)', a, 3), album('Views', b, 4)]), ['Views', 'Views (Live)', 'Views (Part 2)', 'Views']);
});

test('newFromArtists: Live Edition und Live Deluxe bleiben eigene Alben', () => {
  const names = ['Views (Deluxe Edition)', 'Views', 'Views (Live Edition)', 'Views (Live Deluxe)'];
  assert.deepEqual(shown(names.map((name, i) => album(name, a, i + 1))), [names[0], names[2], names[3]]);
});

test('newFromArtists: eine ganze Diskografie verdrängt die anderen Künstler nicht', () => {
  const many = Array.from({ length: 15 }, (_, i) => album(`Album ${i}`, a, i + 1));
  const list = shown([...many, album('Neu von B', b, 100)]);
  assert.equal(list.indexOf('Neu von B'), PER_ARTIST);
  assert.equal(list.length, 16);
});

test('newFromArtists: Alben ohne Namen gelten nie als dasselbe', () => {
  assert.equal(newFromArtists([album('', a, 1, { Id: 'x' }), album(undefined, a, 2, { Id: 'y' })], [a], NOW).length, 2);
});

test('followedArtists: doppelte IDs verbrauchen keinen Platz im Abfragelimit', () => {
  const others = Array.from({ length: MAX_ARTISTS }, (_, i) => i.toString(16).padStart(32, '0'));
  const ids = followedArtists([
    { type: 'artist', id: a, addedAt: 3 },
    { type: 'artist', id: a, addedAt: 2 },
    ...others.map((id) => ({ type: 'artist', id })),
  ]);
  assert.deepEqual(ids, [a, ...others.slice(0, MAX_ARTISTS - 1)]);
});

test('newFromArtists: Ausgaben mit fehlender Albumkünstler-ID belegen zusammen nur einen Platz', () => {
  const credited = (name, hour, AlbumArtist) => album(name, a, hour, {
    AlbumArtists: [], ArtistItems: [{ Id: a }], AlbumArtist,
  });
  const list = shown([
    credited('Début [Expanded Edition]', 1, 'Beyoncé'),
    credited('Debut', 2, 'Beyonce'),
    credited('Zwei', 3, 'Beyoncé'),
    credited('Drei', 4, 'Beyoncé'),
    album('Neu von B', b, 5),
  ]);
  assert.deepEqual(list, ['Début [Expanded Edition]', 'Zwei', 'Drei', 'Neu von B']);
});
