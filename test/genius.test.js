import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSong, pickHit, roleFromLabel } from '../server/genius.js';
import { mergeExtras } from '../server/dna.js';

test('Genius: Produzenten, Autoren und Samples aus einem Song', () => {
  const view = parseSong({
    producer_artists: [{ name: 'Hit-Boy' }, { name: 'Hit-Boy' }],
    writer_artists: [{ name: 'Don Toliver' }, { name: 'Hit-Boy' }],
    custom_performances: [{ label: 'Label', artists: [{ name: 'Cactus Jack' }] }],
    song_relationships: [
      { relationship_type: 'samples', songs: [{ title: 'Old Song', primary_artist: { name: 'Old Band' } }] },
      { relationship_type: 'sampled_in', songs: [{ title: 'New Song', artist_names: 'Neu' }] },
      { relationship_type: 'covered_by', songs: [{ title: 'Cover' }] },
    ],
  });
  assert.deepEqual(view.people, [
    ['Hit-Boy', 'Produzent'],
    ['Don Toliver', 'Autor'],
    ['Hit-Boy', 'Autor'],
  ]);
  assert.deepEqual(view.uses, [{ title: 'Old Song', artist: 'Old Band' }]);
  assert.deepEqual(view.usedIn, [{ title: 'New Song', artist: 'Neu' }]);
});

test('Genius: eigene Fassungen sind keine Samples', () => {
  const view = parseSong({
    title: 'Crème Brûlée',
    song_relationships: [{ relationship_type: 'samples', songs: [{ title: 'Crème Brûlée (Physical Version)', primary_artist: { name: 'Don Toliver' } }] }],
  });
  assert.deepEqual(view.uses, []);
});

test('Genius: Firmen und Orte sind keine Mitwirkenden', () => {
  for (const label of ['Label', 'Copyright ©', 'Phonographic Copyright ℗', 'Distributor', 'Recorded At', 'Publisher']) {
    assert.equal(roleFromLabel(label), null, label);
  }
});

test('Genius: Rollen aus freien Bezeichnungen', () => {
  const cases = {
    'Mixing Engineer': 'Mix',
    'Mastering Engineer': 'Mastering',
    'Recording Engineer': 'Technik',
    'Assistant Mixing Engineer': 'Mix',
    'Additional Production': 'Produzent',
    'Co-Producer': 'Produzent',
    Remixer: 'Remix',
    Vocals: 'Gesang',
    'Background Vocals': 'Gesang',
    Programming: 'Programmierung',
    Composer: 'Komponist',
  };
  for (const [label, role] of Object.entries(cases)) assert.equal(roleFromLabel(label), role, label);
});

test('Genius: nur ein Treffer mit gleichem Titel und Künstler zählt', () => {
  const hits = [
    { type: 'song', result: { id: 1, title: 'DONCHELLA (Remix)', primary_artist: { name: 'Don Toliver' } } },
    { type: 'song', result: { id: 2, title: 'DONCHELLA', primary_artist: { name: 'Genius Romanizations' } } },
    { type: 'song', result: { id: 3, title: 'DONCHELLA', primary_artist: { name: 'Don Toliver' } } },
  ];
  assert.equal(pickHit(hits, 'DONCHELLA', 'Don Toliver'), 3);
  assert.equal(pickHit(hits, 'Anderer Titel', 'Don Toliver'), null);
});

test('SongDNA: Genius füllt nur Titel, bei denen MusicBrainz keine Personen hat', () => {
  const albums = { A: { at: 1, found: true, tracks: { t1: { people: [], uses: [], usedIn: [] }, t2: { people: [['MB', 'Mix']], uses: [], usedIn: [] } } } };
  const songs = {
    t1: { at: 2, albumId: 'A', people: [['Hit-Boy', 'Produzent']], uses: [], usedIn: [] },
    t2: { at: 2, albumId: 'A', people: [['Genius', 'Produzent']], uses: [], usedIn: [] },
    t3: { at: 2, albumId: 'B', people: [['Neu', 'Autor']], uses: [], usedIn: [] },
  };
  const merged = mergeExtras(albums, songs);
  assert.deepEqual(merged.A.tracks.t1.people, [['Hit-Boy', 'Produzent']]);
  assert.deepEqual(merged.A.tracks.t2.people, [['MB', 'Mix']]);
  assert.deepEqual(merged.B.tracks.t3.people, [['Neu', 'Autor']]);
  // das Original bleibt unverändert (wird so gespeichert)
  assert.deepEqual(albums.A.tracks.t1.people, []);
});
