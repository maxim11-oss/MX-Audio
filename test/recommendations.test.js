import assert from 'node:assert/strict';
import test from 'node:test';
import { askRelated, matchingTracks, pickPlaylistTracks, playlistCandidates, radioTracks, similarArtists, smartSuggestions } from '../web/src/recommendations.js';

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

// ── Radio und Smart Shuffle ──
function withRadio(lib, seedItem, mix, asked = []) {
  return async (path, params) => {
    asked.push(path);
    if (path === `Items/${seedItem.Id}`) return seedItem;
    if (path === `Items/${seedItem.Id}/InstantMix`) return { Items: mix };
    return lib(path, params);
  };
}

test('Titelradio beginnt mit dem gewählten Titel und spielt danach verwandte Künstler', async () => {
  const opening = track('fakemink-0', 'fakemink Song 0', [artist('id-fakemink', 'fakemink', rap)], [rap]);
  const asked = [];
  const lookup = withRadio(rapLibrary(['fakemink', 'Feng', 'Nettspend', 'reezy']), opening, [], asked);
  const related = relatedTo({ fakemink: ['Feng', 'Nettspend'] });

  const picks = await radioTracks(opening.Id, lookup, related);

  assert.equal(picks[0]?.Id, opening.Id);
  assert.equal(picks.filter(({ Id }) => Id === opening.Id).length, 1);
  assert.deepEqual(artistsOf(picks), ['Feng', 'Nettspend', 'fakemink']);
  assert.ok(picks.slice(1, 4).some(({ Artists }) => ['Feng', 'Nettspend'].includes(Artists[0])));
  assert.ok(!asked.includes(`Items/${opening.Id}/InstantMix`));
});

test('Künstlerradio spielt mehrere Künstler', async () => {
  const musician = { ...artist('id-fakemink', 'fakemink', rap), Type: 'MusicArtist' };
  const lookup = withRadio(rapLibrary(['fakemink', 'Feng', 'Nettspend']), musician, []);
  const related = relatedTo({ fakemink: ['Feng', 'Nettspend'] });

  const picks = await radioTracks(musician.Id, lookup, related);

  assert.deepEqual(artistsOf(picks), ['Feng', 'Nettspend', 'fakemink']);
});

test('Albumradio lädt die Albumtitel über parentId und spielt mehrere Künstler', async () => {
  const album = { Id: 'album-fakemink', Type: 'MusicAlbum' };
  const albumTrack = track('fakemink-0', 'fakemink Song 0', [artist('id-fakemink', 'fakemink', rap)], [rap], album.Id);
  const library = rapLibrary(['fakemink', 'Feng', 'Nettspend']);
  const parents = [];
  const lookup = withRadio(async (path, params) => {
    if (path === 'Items' && params?.parentId !== undefined) {
      parents.push(params.parentId);
      return { Items: [albumTrack] };
    }
    return library(path, params);
  }, album, []);
  const related = relatedTo({ fakemink: ['Feng', 'Nettspend'] });

  const picks = await radioTracks(album.Id, lookup, related);

  assert.deepEqual(parents, [album.Id]);
  assert.deepEqual(artistsOf(picks), ['Feng', 'Nettspend', 'fakemink']);
});

test('Titelradio mischt bei unbekannten verwandten Künstlern den InstantMix unter', async () => {
  const opening = track('fakemink-0', 'fakemink Song 0', [artist('id-fakemink', 'fakemink', rap)], [rap]);
  const mixTrack = track('mix-feng', 'Mix Song', [artist('id-Feng', 'Feng', rap)], [rap]);
  const asked = [];
  const lookup = withRadio(rapLibrary(['fakemink']), opening, [mixTrack], asked);
  const related = relatedTo({ fakemink: ['Nicht in der Bibliothek'] });

  const picks = await radioTracks(opening.Id, lookup, related);

  assert.equal(picks[0]?.Id, opening.Id);
  assert.ok(picks.some(({ Id }) => Id.startsWith('fakemink-') && Id !== opening.Id));
  assert.ok(picks.some(({ Id }) => Id === mixTrack.Id));
  assert.deepEqual(artistsOf(picks), ['Feng', 'fakemink']);
  assert.ok(asked.includes(`Items/${opening.Id}/InstantMix`));
});

test('Titelradio liefert den InstantMix, wenn related dauerhaft aussteht', { timeout: 1000 }, async () => {
  const opening = track('fakemink-0', 'fakemink Song 0', [artist('id-fakemink', 'fakemink', rap)], [rap]);
  const mix = [track('mix-feng', 'Mix Song', [artist('id-Feng', 'Feng', rap)], [rap])];
  const asked = [];
  const lookup = withRadio(rapLibrary(['fakemink']), opening, mix, asked);
  let relatedCalled = false;
  const related = () => {
    relatedCalled = true;
    return new Promise(() => {});
  };

  const picks = await radioTracks(opening.Id, lookup, related, { ask: 5, patience: 20 });

  assert.ok(relatedCalled);
  assert.deepEqual(picks, mix);
  assert.ok(asked.includes(`Items/${opening.Id}/InstantMix`));
});

test('Radio wirft bei fehlgeschlagenen Abfragen den Fehler des InstantMix', async () => {
  const seedPath = 'Items/fakemink-0';
  const mixPath = `${seedPath}/InstantMix`;
  const mixError = new Error('InstantMix fehlgeschlagen');
  const asked = [];
  const lookup = async (path) => {
    asked.push(path);
    if (path === mixPath) throw mixError;
    throw new Error('Titelabfrage fehlgeschlagen');
  };

  await assert.rejects(radioTracks('fakemink-0', lookup, relatedTo({})), (error) => error === mixError);

  assert.deepEqual(asked, [seedPath, mixPath]);
});

test('Smart Shuffle überspringt vorhandene Titel, auch lokale Titel mit anderer ID', async () => {
  const playlist = { Id: 'playlist', Type: 'Playlist' };
  const queue = [
    playing('fakemink', 0),
    playing('fakemink', 1, { id: 'local-fakemink-1' }),
  ];
  const asked = [];
  const lookup = withRadio(rapLibrary(['fakemink', 'Feng']), playlist, [], asked);

  const picks = await smartSuggestions(playlist.Id, queue, lookup, relatedTo({ fakemink: ['Feng'] }));

  assert.ok(picks.length > 0);
  assert.ok(!picks.some(({ Id }) => ['fakemink-0', 'fakemink-1'].includes(Id)));
  assert.ok(!asked.includes(`Items/${playlist.Id}/InstantMix`));
});

test('Smart Shuffle filtert vorhandene Titel und Fassungen lokaler Titel aus dem InstantMix', async () => {
  const playlist = { Id: 'playlist', Type: 'Playlist' };
  const musician = artist('id-fakemink', 'fakemink', rap);
  const queue = [
    playing('fakemink', 0),
    playing('fakemink', 1, { id: 'local-fakemink-1' }),
  ];
  const newTrack = track('mix-feng', 'Mix Song', [artist('id-Feng', 'Feng', rap)], [rap]);
  const mix = [
    track('fakemink-0', 'fakemink Song 0', [musician], [rap]),
    track('fakemink-1', 'fakemink Song 1', [musician], [rap], 'anderes-album'),
    newTrack,
  ];
  const asked = [];
  const lookup = withRadio(rapLibrary([]), playlist, mix, asked);

  const picks = await smartSuggestions(playlist.Id, queue, lookup, relatedTo({}));

  assert.deepEqual(picks, [newTrack]);
  assert.ok(asked.includes(`Items/${playlist.Id}/InstantMix`));
});

test('Radio: Kommt die Auswahl nur wenig später als der InstantMix, gilt sie trotzdem', async () => {
  const musician = { ...artist('id-fakemink', 'fakemink', rap), Type: 'MusicArtist' };
  const mix = [track('mix-reezy', 'Mix Song', [artist('id-reezy', 'reezy', rap)], [rap])];
  const asked = [];
  const lookup = withRadio(rapLibrary(['fakemink', 'Feng', 'Nettspend', 'reezy']), musician, mix, asked);
  const related = relatedTo({ fakemink: ['Feng', 'Nettspend'] });
  const slow = async (names) => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return related(names);
  };
  const picks = await radioTracks(musician.Id, lookup, slow, { ask: 5, patience: 2000 });
  assert.ok(asked.includes(`Items/${musician.Id}/InstantMix`), 'der Mix liegt für den Notfall schon bereit');
  assert.deepEqual(artistsOf(picks), ['Feng', 'Nettspend', 'fakemink']);
});

test('Radio: endet nicht mit einer langen Strecke desselben Künstlers', async () => {
  const musician = { ...artist('main', 'Main', rap), Type: 'MusicArtist' };
  const near = artist('near', 'Near', rap);
  const songs = [...Array.from({ length: 70 }, (_, i) => track(`m${i}`, `Main Lied ${i}`, [musician], [rap])), ...Array.from({ length: 6 }, (_, i) => track(`n${i}`, `Near Lied ${i}`, [near], [rap]))];
  const lookup = withRadio(async (path, params) => {
    if (path === 'Artists/AlbumArtists') return { Items: [musician, near] };
    return { Items: songs.filter((item) => params.artistIds?.split(',').includes(item.ArtistItems[0].Id)) };
  }, musician, []);
  const picks = await radioTracks('main', lookup, relatedTo({ Main: ['Near'] }));
  assert.equal(picks.length, 25);
  assert.equal(picks.filter((item) => item.Artists[0] === 'Near').length, 6);
});

test('Verwandte erfragen: alle Namen und die Wartegrenze stehen in der Anfrage', async () => {
  let path;
  const lists = await askRelated(async (to) => {
    path = to;
    return { related: [['Feng'], []] };
  })(['A & B', 'C']);
  assert.equal(path, '/related?artist=A+%26+B&artist=C&wait=700');
  assert.deepEqual(lists, [['Feng'], []]);
});
