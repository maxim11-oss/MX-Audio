// Aufruf: node --test test/autoTree.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOT, LIMIT, parseId, queryFor, holdsTracks, trackEntries, folderEntries, originFor } from '../web/src/autoTree.js';

test('parseId: root/recent/favorites/playlists/albums', () => {
  assert.deepStrictEqual(parseId('root'), { kind: 'root' });
  assert.deepStrictEqual(parseId('recent'), { kind: 'recent' });
  assert.deepStrictEqual(parseId('favorites'), { kind: 'favorites' });
  assert.deepStrictEqual(parseId('playlists'), { kind: 'playlists' });
  assert.deepStrictEqual(parseId('albums'), { kind: 'albums' });
});

test('parseId: playlist/<hex>', () => {
  const hex = 'a'.repeat(32);
  assert.deepStrictEqual(parseId(`playlist:${hex}`), { kind: 'playlist', target: hex });
});

test('parseId: album/<hex>', () => {
  const hex = 'b'.repeat(32);
  assert.deepStrictEqual(parseId(`album:${hex}`), { kind: 'album', target: hex });
});

test('parseId: play:recent:3', () => {
  assert.deepStrictEqual(parseId('play:recent:3'), { kind: 'play', list: 'recent', index: 3 });
});

test('parseId: play:playlist:<hex>:12', () => {
  const hex = 'c'.repeat(32);
  assert.deepStrictEqual(parseId(`play:playlist:${hex}:12`), { kind: 'play', list: `playlist:${hex}`, index: 12 });
});

test('parseId: ungültig', () => {
  assert.strictEqual(parseId('play:playlists:1'), null);
  assert.strictEqual(parseId('playlist:xyz'), null);
  assert.strictEqual(parseId(123), null);
});

test('queryFor: playlist', () => {
  const hex = 'd'.repeat(32);
  assert.deepStrictEqual(queryFor(`playlist:${hex}`), [`Playlists/${hex}/Items`, { limit: LIMIT }]);
});

test('queryFor: root', () => {
  assert.strictEqual(queryFor('root'), null);
});

test('holdsTracks: true', () => {
  assert.strictEqual(holdsTracks('recent'), true);
  assert.strictEqual(holdsTracks('favorites'), true);
  const hex = 'e'.repeat(32);
  assert.strictEqual(holdsTracks(`playlist:${hex}`), true);
  assert.strictEqual(holdsTracks(`album:${hex}`), true);
});

test('holdsTracks: false', () => {
  assert.strictEqual(holdsTracks('root'), false);
  assert.strictEqual(holdsTracks('playlists'), false);
  assert.strictEqual(holdsTracks('albums'), false);
});

test('trackEntries', () => {
  const tracks = [
    { name: 'Song 1', artist: 'Artist 1' },
    { name: 'Song 2', artist: 'Artist 2' }
  ];
  const result = trackEntries('playlist:abc123', tracks);
  assert.deepStrictEqual(result, [
    { id: 'play:playlist:abc123:0', title: 'Song 1', subtitle: 'Artist 1', playable: true },
    { id: 'play:playlist:abc123:1', title: 'Song 2', subtitle: 'Artist 2', playable: true }
  ]);
});

test('folderEntries: playlist', () => {
  const items = [
    { Id: 'a'.repeat(32), Name: 'Playlist 1', ChildCount: 5 },
    { Id: 'b'.repeat(32), Name: 'Playlist 2' }
  ];
  const result = folderEntries('playlist', items);
  assert.deepStrictEqual(result, [
    { id: `playlist:${'a'.repeat(32)}`, title: 'Playlist 1', subtitle: '5 Titel', browsable: true },
    { id: `playlist:${'b'.repeat(32)}`, title: 'Playlist 2', subtitle: '', browsable: true }
  ]);
});

test('folderEntries: album', () => {
  const items = [
    { Id: 'a'.repeat(32), Name: 'Album 1', AlbumArtist: 'Artist 1' },
    { Id: 'b'.repeat(32), Name: 'Album 2', AlbumArtist: 'Artist 2' }
  ];
  const result = folderEntries('album', items);
  assert.deepStrictEqual(result, [
    { id: `album:${'a'.repeat(32)}`, title: 'Album 1', subtitle: 'Artist 1', browsable: true },
    { id: `album:${'b'.repeat(32)}`, title: 'Album 2', subtitle: 'Artist 2', browsable: true }
  ]);
});

test('originFor: recent', () => {
  assert.deepStrictEqual(originFor('recent', ''), { label: 'Zuletzt gehört', name: 'Android Auto' });
});

test('originFor: favorites', () => {
  assert.deepStrictEqual(originFor('favorites', ''), { label: 'Playlist', name: 'Lieblingssongs' });
});

test('originFor: playlist', () => {
  assert.deepStrictEqual(originFor(`playlist:${'a'.repeat(32)}`, 'Test Playlist'), { label: 'Playlist', name: 'Test Playlist' });
});

test('originFor: album', () => {
  assert.deepStrictEqual(originFor(`album:${'b'.repeat(32)}`, 'Test Album'), { label: 'Album', name: 'Test Album' });
});

test('ROOT: vier Ordner zum Blättern', () => {
  assert.deepStrictEqual(ROOT.map((e) => e.id), ['recent', 'favorites', 'playlists', 'albums']);
  assert.ok(ROOT.every((e) => e.browsable));
});

test('folderEntries: Einträge ohne gültige Id fallen weg, höchstens LIMIT', () => {
  const items = [{ Id: 'kaputt', Name: 'X' }, { Name: 'ohne Id' }, null, ...Array.from({ length: LIMIT + 5 }, (_, i) => ({ Id: i.toString(16).padStart(32, '0'), Name: `P${i}` }))];
  const result = folderEntries('playlist', items);
  assert.equal(result.length, LIMIT);
  assert.equal(result[0].title, 'P0');
});

test('trackEntries: höchstens LIMIT Titel', () => {
  const tracks = Array.from({ length: LIMIT + 1 }, (_, i) => ({ name: `T${i}`, artist: 'A' }));
  assert.equal(trackEntries('recent', tracks).length, LIMIT);
});

test('parseId: play mit unbekannter oder Ordner-Liste ist ungültig', () => {
  assert.strictEqual(parseId('play:albums:2'), null);
  assert.strictEqual(parseId('play:root:0'), null);
  assert.strictEqual(parseId('play:recent:x'), null);
});

test('originFor: unbekannt -> null', () => {
  assert.strictEqual(originFor('playlists'), null);
});
