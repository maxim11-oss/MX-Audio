// Stand einer Anfrage (social/requestState.js). Aufruf: node --test test/requestState.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_MS, NO_SOURCE_MS, albumKey, pickAlbum, reasonText, sameArtist, stateOf } from '../social/requestState.js';

const ID = '11111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2027-01-10T12:00:00Z');
const entry = (extra) => ({ id: ID, kind: 'album', title: 'Neu', artist: 'Band', at: NOW - 1000, before: 0, ...extra });
const load = (extra) => ({ album: { foreignAlbumId: ID }, status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'ok', size: 100, sizeleft: 30, ...extra });
const album = (files = 0, total = 10, extra) => ({ monitored: true, statistics: { trackFileCount: files, totalTrackCount: total }, ...extra });
const state = (facts, extra) => stateOf(entry(extra), { found: null, album: album(), queue: [], ...facts }, NOW);

test('Stand: angefragt, lädt mit Fortschritt über alle Teile, wird einsortiert', () => {
  assert.equal(state({}).state, 'requested');
  const loading = state({ queue: [load(), load({ sizeleft: 50 })] });
  assert.equal(loading.state, 'loading');
  assert.equal(Math.round(loading.progress * 100), 60);
  assert.equal(state({ queue: [load({ size: 0, sizeleft: 0 })] }).progress, null);
  assert.equal(state({ queue: [load({ status: 'completed', trackedDownloadState: 'importPending' })] }).state, 'importing');
  assert.equal(state({ queue: [load({ status: 'queued' })] }).state, 'requested');
  // Ein fremder Download zählt nicht
  assert.equal(state({ queue: [load({ album: { foreignAlbumId: 'anderes' } })] }).state, 'requested');
});

test('Stand: „da“ erst, wenn Jellyfin das Album zeigt, nicht schon nach dem Download', () => {
  assert.equal(state({ album: album(10) }).state, 'importing');
  assert.equal(state({ album: album(10), found: { id: 'a', tracks: 4 } }).state, 'importing');
  assert.deepEqual(state({ album: album(10), found: { id: 'a', tracks: 10 } }), { state: 'here', itemId: 'a', text: '' });
  assert.equal(state({ album: album(8), found: { id: 'a', tracks: 8 } }).text, '8 von 10 Titeln');
  // Titel, die schon vorher da lagen, sind keine Ankunft
  assert.equal(state({ album: album(3), found: { id: 'a', tracks: 3 } }, { before: 3 }).state, 'requested');
  // Auch ohne jede Auskunft von Lidarr gilt Jellyfin
  assert.equal(state({ album: undefined, queue: undefined, found: { id: 'a', tracks: 5 } }).state, 'here');
});

test('Stand: Ohne Warteschlange wird nie „lädt“ oder „keine Quelle“ behauptet', () => {
  for (const at of [NOW - 1000, NOW - 2 * NO_SOURCE_MS]) {
    const out = state({ queue: undefined }, { at });
    assert.equal(out.state, 'requested');
    assert.match(out.text, /nicht zu erfahren/);
  }
  assert.equal(state({ queue: undefined, album: album(10) }).state, 'importing');
});

test('Stand: Probleme in verständlichen Worten', () => {
  const bad = state({ queue: [load({ trackedDownloadStatus: 'warning', statusMessages: [{ title: 'x', messages: ['No files found are eligible for import'] }] })] });
  assert.deepEqual(bad, { state: 'problem', text: 'Die Musik ist geladen, aber Lidarr kann sie nicht zuordnen.' });
  assert.equal(reasonText({ errorMessage: 'The download is stalled with no connections' }), 'Der Download steht, weil ihn gerade niemand anbietet.');
  assert.equal(reasonText({ errorMessage: 'Not enough space on disk' }), 'Auf dem Server ist kein Platz mehr.');
  assert.match(reasonText({ errorMessage: 'Xyzzy 42' }), /^Der Download hängt/);
  assert.equal(state({}, { at: NOW - NO_SOURCE_MS - 1 }).state, 'problem');
  assert.equal(state({ album: null }).state, 'problem');
  assert.equal(state({ album: album(0, 10, { monitored: false }) }).state, 'problem');
  assert.equal(state({ album: album(10) }, { filesAt: NOW - IMPORT_MS - 1 }).state, 'problem');
  // Antwortet Jellyfin nicht, heißt das nicht „nicht aufgetaucht“
  assert.equal(state({ album: album(10), found: undefined }, { filesAt: NOW - IMPORT_MS - 1 }).state, 'importing');
  assert.match(state({ album: album(0, 10, { releaseDate: '2027-02-05' }) }, { at: NOW - 2 * NO_SOURCE_MS }).text, /^Erscheint am 5\. Februar/);
});

test('Namen: Ausgaben sind dasselbe Album, eine Liveplatte nicht; kein Treffer, der nur ähnlich heißt', () => {
  assert.equal(albumKey('Neu (Deluxe Edition)'), albumKey('Neu - Single'));
  assert.notEqual(albumKey('Neu (Live Version)'), albumKey('Neu'));
  assert.notEqual(albumKey('新しい'), albumKey('古い'));
  assert.ok(sameArtist('Band feat. Gast', 'Gast'));
  const hit = (title, artistName) => ({ album: { foreignAlbumId: title, title, artist: { artistName } } });
  assert.equal(pickAlbum([hit('Neu', 'Andere'), hit('Neu (Deluxe)', 'Band'), hit('Neu', 'Band')], { artist: 'Band', title: 'Neu' }).title, 'Neu');
  assert.equal(pickAlbum([hit('Neuland', 'Band'), hit('Neu', 'Andere'), { artist: {} }], { artist: 'Band', title: 'Neu' }), null);
});
