import assert from 'node:assert/strict';
import test from 'node:test';
import { pickPlaylistTracks, playlistCandidates, similarArtists } from '../web/src/recommendations.js';

const rap = { Id: 'rap', Name: 'Hip-Hop / Rap' };
const trap = { Id: 'trap', Name: 'Trap' };
const pop = { Id: 'pop', Name: 'Pop' };
const artist = (Id, Name, ...GenreItems) => ({ Id, Name, GenreItems });
const seed = artist('seed', 'Main Artist', rap, trap);
const guest = artist('guest', 'Guest Artist', rap);
const other = artist('other', 'Other Artist', trap);
const track = (Id, Name, credits, genres, AlbumId = Id) => ({
  Id, Name, Type: 'Audio', ArtistItems: credits, Artists: credits.map((credit) => credit.Name), GenreItems: genres, AlbumId, RunTimeTicks: 2100000000,
});

test('Playlist: vertraute Künstler und passender Stil, ohne vorhandene Aufnahmen', async () => {
  const have = [track('original', 'Original', [seed], undefined)];
  const own = track('own', 'New Track', [seed], [rap, trap], 'same-album');
  const twin = track('deluxe', 'Original', [seed], [rap, trap]);
  const second = track('second', 'Another Track', [seed], [rap, trap], 'same-album');
  const newArtist = track('related', 'Discovery', [other], [trap]);
  const weak = track('weak', 'Pop Track', [guest], [rap, pop]);
  const choices = await playlistCandidates(have, async (path, params) => {
    assert.equal(path, 'Items');
    if (params.ids) return { Items: [{ ...have[0], GenreItems: [rap, trap] }] };
    if (params.artistIds) return { Items: [own, twin, second] };
    assert.equal(params.genreIds, trap.Id);
    return { Items: [weak, newArtist] };
  });
  assert.deepEqual(pickPlaylistTracks(choices, have).map(({ Id }) => Id), ['own', 'second', 'related']);
  assert.deepEqual(pickPlaylistTracks(choices, have, { recent: [[own, second]] }).map(({ Id }) => Id), ['related', 'own', 'second']);
});

test('Playlist: Aktualisieren erkennt schon gezeigte Fassungen und wiederholt nur so viele wie nötig', () => {
  const recent = track('old', 'Same Song', [seed], []);
  const alternate = { ...recent, Id: 'single' };
  const fresh = track('fresh', 'Fresh Song', [other], []);
  const candidates = [recent, alternate, fresh].map((item) => ({ item, score: item === fresh ? 1 : 2 }));
  assert.deepEqual(pickPlaylistTracks(candidates, [], { recent: [[recent]], limit: 3 }).map(({ Id }) => Id), ['fresh', 'old']);
});

test('Künstler: gemeinsame Aufnahmen und Subgenres schlagen einen breiten Genre-Treffer', async () => {
  const weak = artist('weak', 'Pop Artist', rap, pop);
  const duplicate = artist('duplicate', ' MAIN ARTIST ', trap);
  const matching = artist('matching', 'Matching Artist', trap);
  const song = track('collab', 'Together', [seed, guest], [trap]);
  const recommendations = await similarArtists(seed, [song], async (path, params) => {
    if (path.endsWith('/Similar')) return { Items: [weak, duplicate, matching] };
    if (path === 'Artists/AlbumArtists') {
      assert.equal(params.genreIds, trap.Id);
      return { Items: [seed, other, matching] };
    }
    if (params.ids) {
      assert.equal(params.ids, guest.Id);
      return { Items: [guest] };
    }
    return { Items: [song] };
  });
  assert.deepEqual(recommendations.map(({ Id }) => Id), ['guest', 'matching', 'other']);
});

test('Künstler: bekannte Zusammenarbeit bleibt bei Ausfall der Stil- und Ähnlichkeitsabfragen', async () => {
  const song = track('collab', 'Together', [seed, guest], []);
  const recommendations = await similarArtists(seed, [song], async (_path, params) => {
    if (params.ids) return { Items: [guest] };
    throw new Error('Nicht erreichbar');
  });
  assert.deepEqual(recommendations.map(({ Id }) => Id), ['guest']);
});

test('Playlist: keine andere Fassung eines vorhandenen oder schon gewählten Titels', () => {
  const have = [track('have', 'Halo', [seed], [])];
  const rows = [track('live', 'Halo (Live)', [seed], []), track('remix', 'New Song - Club Remix', [other], []), track('new', 'New Song', [other], []), track('same', 'Halo', [other], [])];
  rows[0].RunTimeTicks = 2900000000;
  const picks = pickPlaylistTracks(rows.map((item, i) => ({ item, score: 4 - i })), have);
  assert.deepEqual(picks.map(({ Id }) => Id), ['remix', 'same']);
});

test('Playlist: nie drei Titel desselben Künstlers hintereinander, solange ein anderer da ist', () => {
  const candidates = [
    ...Array.from({ length: 6 }, (_, i) => ({ item: track(`s${i}`, `Seed ${i}`, [seed], []), score: 9, artist: 'main artist', album: `s${i}` })),
    ...Array.from({ length: 3 }, (_, i) => ({ item: track(`o${i}`, `Other ${i}`, [other], []), score: 1, artist: 'other artist', album: `o${i}` })),
  ];
  const picks = pickPlaylistTracks(candidates, [], { limit: 9 }).map(({ Id }) => Id[0]).join('');
  assert.equal(picks.length, 9);
  assert.ok(!picks.includes('sss'), picks);
  // Nur ein Künstler: trotzdem voll
  assert.equal(pickPlaylistTracks(candidates.slice(0, 6), [], { limit: 6 }).length, 6);
});

test('Playlist: Künstlerwechsel nur unter Kandidaten mit gleichem Anzeigevorrang', () => {
  const own = ['a', 'b', 'c'].map((id) => ({ item: track(id, id, [seed], []), artist: seed.Id, score: 9 }));
  const alternative = { item: track('other', 'Anderer Titel', [other], []), artist: other.Id, score: 1 };
  const candidates = [...own, alternative];
  const ids = (recent) => pickPlaylistTracks(candidates, [], { recent }).map(({ Id }) => Id);
  assert.deepEqual(ids([]), ['a', 'b', 'other', 'c']);
  assert.deepEqual(ids([[alternative.item]]), ['a', 'b', 'c', 'other']);
});
