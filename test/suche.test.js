// Aufruf: node --test test/suche.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldText, fuzzySearchScore, matchScore } from '../web/src/searchText.js';
import { topResult } from '../web/src/searchRank.js';
import { singleArtists } from '../web/src/artistNames.js';
import { compareNames, initialOfName, sortKey } from '../web/src/sortName.js';
import { fetchAllPages } from '../web/src/jfPages.js';
import { albumKind, isVariousArtists } from '../web/src/albumKind.js';
import { orderArtistTracks } from '../web/src/artistPlay.js';

test('foldText: Akzente und Sonderbuchstaben', () => {
  assert.equal(foldText('Beyoncé'), 'beyonce');
  assert.equal(foldText('Sigur Rós'), 'sigur ros');
  assert.equal(foldText('Straße'), 'strasse');
  assert.equal(foldText('Mötley Crüe'), 'motley crue');
  assert.equal(foldText('Bjørk'), 'bjork');
  assert.equal(foldText('Æon Œuvre Łódź Đorđe'), 'aeon oeuvre lodz dorde');
});

test('matchScore: genau, Anfang, enthält', () => {
  assert.equal(matchScore('Beyoncé', 'beyonce'), 0);
  assert.equal(matchScore('Beyonce Tribute Band', 'beyonce'), 1);
  assert.equal(matchScore('Best of Beyoncé', 'beyonce'), 2);
  assert.equal(matchScore('Adele', 'beyonce'), null);
  assert.equal(matchScore('Adele', ''), null);
});

test('Fehlertoleranz normalisiert Akzente und Zeichen und erlaubt einen Tippfehler', () => {
  for (const [name, query] of [['Beyoncé', 'beyonce'], ['Mötley Crüe', 'motley crue'], ['AC/DC', 'acdc'], ['Blink-182', 'blink 182']]) {
    assert.equal(fuzzySearchScore(name, query), 0);
  }
  for (const [name, query] of [['Kanye West', 'Kayne West'], ['Stronger', 'Stronnger'], ['Graduation', 'Graduaton'], ['Everlong', 'Ewerlong']]) {
    assert.equal(fuzzySearchScore(name, query), 3);
  }
  assert.equal(fuzzySearchScore('Best of Beyoncé', 'beyonce'), 2);
  assert.equal(fuzzySearchScore('Beyoncé Tribute Band', 'beyonce'), 1);
  assert.equal(fuzzySearchScore('The Best of Kanye West', 'Kayne West'), 4);
  assert.equal(fuzzySearchScore('Adele', 'Kayne West'), null);
  assert.equal(fuzzySearchScore('ABBA', 'ABA'), null);
  assert.equal(fuzzySearchScore('1989', '1988'), null);
  assert.equal(fuzzySearchScore('Beyoncé', '...'), null);
});

test('Unscharfes Top-Ergebnis verwendet die beste Rangstufe über alle Arten hinweg', () => {
  const artist = { Id: 'artist', Name: 'Kanye West' };
  const songs = [{ Id: 'song', Name: 'A Tribute to Kanye West' }];
  const groups = { artists: [artist], albums: [], songs, playlists: [] };
  assert.deepEqual(topResult('Kayne West', groups, true), { kind: 'artist', item: artist });
  assert.equal(topResult('Kayne West', groups).kind, 'song');
});

test('topResult: Akzente zählen als genauer Treffer', () => {
  const none = { albums: [], songs: [], playlists: [] };
  const hit = topResult('sigur ros', { ...none, artists: [{ Id: 'a', Name: 'Sigur Rós' }], songs: [{ Id: 's', Name: 'Sigur Ros Medley' }] });
  assert.deepEqual([hit.kind, hit.item.Id], ['artist', 'a']);
  const song = topResult('sigur ros', { ...none, artists: [{ Id: 'a', Name: 'Sigur Rós' }], songs: [{ Id: 's', Name: 'Sigur Rós' }] });
  assert.equal(song.kind, 'artist');
  const prefix = topResult('beyonce', { ...none, artists: [{ Id: 'a', Name: 'Beyoncé' }], songs: [{ Id: 's', Name: 'Beyonce Tribute' }] });
  assert.equal(prefix.item.Id, 'a');
});

test('Rangfolge der Künstlersuche: Beyoncé vor Beyonce Tribute Band', async () => {
  const artists = [
    { Id: '1', Name: 'Beyonce Tribute Band' },
    { Id: '2', Name: 'Beyoncé' },
  ];
  const { artists: row } = await singleArtists({ term: 'beyonce', artists, lookup: async () => ({ Items: [] }), maxSuggestions: 0 });
  assert.deepEqual(row.map((a) => a.Id), ['2', '1']);
});

test('sortKey und compareNames: SortName, Artikel, Zahlen, Akzente', () => {
  assert.equal(sortKey('The Beatles'), 'Beatles');
  assert.equal(sortKey('Die Ärzte'), 'Ärzte');
  assert.equal(sortKey('A Tribe Called Quest'), 'Tribe Called Quest');
  assert.equal(sortKey('The'), 'The');
  assert.equal(sortKey({ Name: 'The Who', SortName: 'who, the' }), 'who, the');
  const sorted = ['Zaz', 'The Beatles', 'Album 10', 'Album 2', 'Édith Piaf', 'Die Ärzte', 'ABBA'].sort(compareNames);
  assert.deepEqual(sorted, ['ABBA', 'Album 2', 'Album 10', 'Die Ärzte', 'The Beatles', 'Édith Piaf', 'Zaz']);
  assert.equal(compareNames('ä', 'A'), 0);
});

test('Buchstabenleiste nach demselben Schlüssel', () => {
  assert.equal(initialOfName('The Beatles'), 'B');
  assert.equal(initialOfName('Die Ärzte'), 'A');
  assert.equal(initialOfName('Édith Piaf'), 'E');
  assert.equal(initialOfName('2Pac'), '#');
  assert.equal(initialOfName({ name: 'x', sortName: 'Zeta' }), 'Z');
  assert.equal(initialOfName(''), '#');
});

test('fetchAllPages: holt alle Seiten und die echte Zahl', async () => {
  const all = Array.from({ length: 1234 }, (_, i) => ({ Id: String(i) }));
  const calls = [];
  const fetchPage = async ({ startIndex, limit }) => {
    calls.push([startIndex, limit]);
    return { Items: all.slice(startIndex, startIndex + limit), TotalRecordCount: all.length };
  };
  const out = await fetchAllPages(fetchPage, { sortBy: 'SortName' }, 500);
  assert.equal(out.Items.length, 1234);
  assert.equal(out.TotalRecordCount, 1234);
  assert.deepEqual(calls, [[0, 500], [500, 500], [1000, 500]]);
  // ohne TotalRecordCount: endet bei der ersten leeren Seite
  let n = 0;
  const bare = await fetchAllPages(async () => ({ Items: n++ < 2 ? [{ Id: 'x' }] : [] }), {}, 1);
  assert.equal(bare.Items.length, 2);
});

test('albumKind: Feld, sonst Titelzahl und Laufzeit', () => {
  const min = (m) => m * 600000000;
  assert.equal(albumKind({ AlbumType: 'Single', ChildCount: 12 }), 'single');
  assert.equal(albumKind({ ChildCount: 1, RunTimeTicks: min(4) }), 'single');
  assert.equal(albumKind({ ChildCount: 3, RunTimeTicks: min(40) }), 'album');
  assert.equal(albumKind({ ChildCount: 3, RunTimeTicks: min(20) }), 'ep');
  assert.equal(albumKind({ ChildCount: 5, RunTimeTicks: min(22) }), 'ep');
  assert.equal(albumKind({ ChildCount: 6, RunTimeTicks: min(45) }), 'album');
  assert.equal(albumKind({ ChildCount: 8, RunTimeTicks: min(20) }), 'album');
  assert.equal(albumKind({ ChildCount: 2 }), 'single');
  assert.equal(albumKind({}), 'album');
});

test('Various Artists sind kein Künstler', () => {
  for (const n of ['Various Artists', 'various artist', 'Verschiedene Interpreten', 'Verschiedene Künstler', 'VA']) assert.equal(isVariousArtists(n), true, n);
  for (const n of ['Vanessa', 'Various Cruelties', 'Diverse Kollektiv X', '']) assert.equal(isVariousArtists(n), false, n);
});

test('orderArtistTracks: Jahr, dann Disc, dann Titelnummer', () => {
  const t = (AlbumId, Album, ParentIndexNumber, IndexNumber, ProductionYear) => ({ AlbumId, Album, ParentIndexNumber, IndexNumber, ProductionYear, id: `${AlbumId}-${ParentIndexNumber}-${IndexNumber}` });
  const tracks = [t('b', 'Alpha', 1, 1, 2010), t('a', 'Zulu', 2, 1, 2001), t('a', 'Zulu', 1, 2, 2001), t('a', 'Zulu', 1, 1, 2001), t('c', 'Ohne', 1, 1, undefined), t('b', 'Alpha', 1, 2, 2010)];
  assert.deepEqual(orderArtistTracks(tracks).map((x) => x.id), ['a-1-1', 'a-1-2', 'a-2-1', 'b-1-1', 'b-1-2', 'c-1-1']);
  // Jahr aus der Albumliste hat Vorrang
  assert.deepEqual(orderArtistTracks(tracks, new Map([['b', 1999]])).map((x) => x.AlbumId)[0], 'b');
});
