import assert from 'node:assert/strict';
import test from 'node:test';
import { matchingTracks, pickPlaylistTracks, playlistCandidates, similarArtists } from '../web/src/recommendations.js';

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

// ── Was nach dem Ende der Warteschlange kommt ──
// Eine Bibliothek, in der alle nur „Hip-Hop / Rap“ sind, wie in Jellyfin. names: Künstler mit je sechs Titeln
function rapLibrary(names) {
  const artists = names.map((name) => artist(`id-${name}`, name, rap));
  const tracks = artists.flatMap((one) => Array.from({ length: 6 }, (_, i) => track(`${one.Name}-${i}`, `${one.Name} Song ${i}`, [one], [rap])));
  return async (path, params) => {
    if (path === 'Artists/AlbumArtists') return { Items: artists };
    if (params.ids) return { Items: tracks.filter(({ Id }) => params.ids.split(',').includes(Id)) };
    if (params.artistIds) return { Items: tracks.filter((item) => params.artistIds.split(',').includes(item.ArtistItems[0].Id)) };
    if (params.genreIds) return { Items: tracks };
    throw new Error(`Unerwartet: ${path}`);
  };
}
const playing = (name, i, more) => ({ id: `${name}-${i}`, name: `${name} Song ${i}`, mainArtist: name, artists: [{ id: `id-${name}`, name }], albumId: 'album', durationMs: 210000, ...more });
const artistsOf = (picks) => [...new Set(picks.map((item) => item.Artists[0]))].sort();
const relatedTo = (map, asked = []) => async (names) => {
  asked.push(...names);
  return names.map((name) => map[name] || []);
};

test('Weiterspielen: nach fakemink kommen fakemink und verwandte Künstler, nicht irgendein Rap', async () => {
  const queue = [playing('fakemink', 0), playing('fakemink', 1)];
  const picks = await matchingTracks(queue, rapLibrary(['fakemink', 'Feng', 'Nettspend', 'reezy']), relatedTo({ fakemink: ['Feng', 'Nettspend', 'Nicht in der Bibliothek'] }));
  assert.deepEqual(artistsOf(picks), ['Feng', 'Nettspend', 'fakemink']);
  assert.ok(!picks.some(({ Id }) => Id === 'fakemink-0' || Id === 'fakemink-1'), 'nichts, was gerade lief');
  assert.ok(picks.slice(0, 4).some((item) => item.Artists[0] !== 'fakemink'), 'nicht erst alles vom selben Künstler');
});

test('Weiterspielen: Die ganze Playlist zählt, nicht nur ihr letzter Titel und nichts Angehängtes', async () => {
  const asked = [];
  const queue = [playing('fakemink', 0), playing('fakemink', 1), playing('fakemink', 2), playing('Gast', 0), playing('reezy', 0, { radioFrom: 'x' })];
  const picks = await matchingTracks(queue, rapLibrary(['fakemink', 'Feng', 'Gast', 'reezy']), relatedTo({ fakemink: ['Feng'] }, asked));
  assert.equal(asked[0], 'fakemink');
  assert.ok(!asked.includes('reezy'));
  assert.ok(!artistsOf(picks).includes('reezy'));
  assert.equal(picks[0].Artists[0], 'fakemink');
});

test('Weiterspielen: kaum Verwandte in der Bibliothek, dann auch deren Verwandte', async () => {
  const map = { fakemink: ['Fremd'], Fremd: ['Yeat', 'fakemink'] };
  const picks = await matchingTracks([playing('fakemink', 0)], rapLibrary(['fakemink', 'Yeat', 'reezy']), relatedTo(map));
  assert.deepEqual(artistsOf(picks), ['Yeat', 'fakemink']);
});

test('Weiterspielen: Ohne Auskunft über Verwandte lieber derselbe Künstler als nur dasselbe breite Genre', async () => {
  const picks = await matchingTracks([playing('fakemink', 0)], rapLibrary(['fakemink', 'reezy']), async () => {
    throw new Error('offline');
  });
  assert.deepEqual(artistsOf(picks), ['fakemink']);
});

test('Weiterspielen: Titel ohne Jellyfin (Spotify, lokal) geben mit ihrem Künstlernamen die Richtung vor', async () => {
  const picks = await matchingTracks([playing('fakemink', 'sp', { spotify: true, artists: [{ id: 'spotify-id', name: 'fakemink' }] })], rapLibrary(['fakemink', 'reezy']), relatedTo({}));
  assert.deepEqual(artistsOf(picks), ['fakemink']);
});
