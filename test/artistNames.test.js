// Aufruf: node --test test/artistNames.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { artistsFromItem, artistsOf, resolveArtist, sameName, splitArtistNames, tidyArtists } from '../web/src/artistNames.js';

const names = (text, known) => splitArtistNames(text, known).map((p) => p.name);

test('trennt nur an eindeutigen Trennern', () => {
  assert.deepEqual(names('Trettmann, Kitschkrieg, Levin Liam, SFR'), ['Trettmann', 'Kitschkrieg', 'Levin Liam', 'SFR']);
  assert.deepEqual(names('A; B'), ['A', 'B']);
  assert.deepEqual(names('A & B'), ['A', 'B']);
  assert.deepEqual(names('A feat. B'), ['A', 'B']);
  assert.deepEqual(names('A Ft. B'), ['A', 'B']);
  // kein Trenner: ein Name, auch mit Sonderzeichen ohne Leerzeichen
  assert.deepEqual(names('Hall&Oates'), ['Hall&Oates']);
  assert.deepEqual(names('AC/DC'), ['AC/DC']);
  assert.deepEqual(names('Song (feat. X)'), ['Song (feat. X)']);
  assert.deepEqual(names(''), []);
  assert.deepEqual(names(null), []);
});

test('Namen mit Trenner bleiben ganz', () => {
  assert.deepEqual(names('Tyler, the Creator'), ['Tyler, the Creator']);
  assert.deepEqual(names('Earth, Wind & Fire'), ['Earth, Wind & Fire']);
  assert.deepEqual(names('Simon & Garfunkel'), ['Simon & Garfunkel']);
  assert.deepEqual(names('tyler, THE creator, Kitschkrieg'), ['tyler, THE creator', 'Kitschkrieg']);
  assert.deepEqual(names('Kitschkrieg, Tyler, the Creator & SFR'), ['Kitschkrieg', 'Tyler, the Creator', 'SFR']);
  // Ein bekannter ganzer Name aus den Daten des Titels schützt auch unbekannte
  assert.deepEqual(names('Müller, Meier & Co, Bob', ['Müller, Meier & Co']), ['Müller, Meier & Co', 'Bob']);
  // ... aber nur als ganzes Wort, nicht als Anfang eines längeren Namens
  assert.deepEqual(names('Tyler, the Creators'), ['Tyler', 'the Creators']);
});

test('Trenner bleiben für die Anzeige erhalten', () => {
  assert.deepEqual(splitArtistNames('A, B & C feat. D'), [
    { name: 'A', sep: '' },
    { name: 'B', sep: ', ' },
    { name: 'C', sep: ' & ' },
    { name: 'D', sep: ' feat. ' },
  ]);
});

test('artistsOf: neue Titel behalten die Reihenfolge und Ids von ArtistItems', () => {
  const track = { id: 't', artist: 'A, B', mainArtist: 'A', artistId: 'a1', artists: [{ id: 'a1', name: 'A' }, { id: 'b2', name: 'B' }] };
  assert.deepEqual(
    artistsOf(track).map(({ id, name, sep, check }) => ({ id, name, sep, check })),
    [
      { id: 'a1', name: 'A', sep: '', check: false },
      { id: 'b2', name: 'B', sep: ', ', check: false },
    ]
  );
});

test('artistsOf: ein Eintrag mit zusammengesetztem Namen wird nicht zerlegt', () => {
  const track = { id: 't', artist: 'Tyler, the Creator', mainArtist: 'Tyler, the Creator', artistId: 'x', artists: [{ id: 'x', name: 'Tyler, the Creator' }] };
  assert.deepEqual(artistsOf(track).map((a) => a.name), ['Tyler, the Creator']);
  const composite = { id: 't', artist: 'A, B', mainArtist: 'A, B', artistId: 'x', artists: [{ id: 'x', name: 'A, B' }] };
  assert.deepEqual(artistsOf(composite).map((a) => a.name), ['A, B']);
});

test('artistsOf: gemerkte Sitzungen ohne artists', () => {
  const old = { id: 't', artist: 'Trettmann, Kitschkrieg, Levin Liam, SFR', mainArtist: 'Trettmann', artistId: 'a1' };
  const list = artistsOf(old);
  assert.deepEqual(list.map((a) => a.name), ['Trettmann', 'Kitschkrieg', 'Levin Liam', 'SFR']);
  // die gemerkte Id gehört nur dem ersten Namen und wird geprüft; die anderen suchen über den Namen
  assert.deepEqual(list.map((a) => a.id), ['a1', null, null, null]);
  assert.deepEqual(list.map((a) => a.check), [true, false, false, false]);

  // ein Künstler: wie bisher ohne Prüfung
  assert.deepEqual(artistsOf({ id: 't', artist: 'SFR', mainArtist: 'SFR', artistId: 'a1' }), [{ id: 'a1', name: 'SFR', sep: '', check: false }]);
  // mainArtist schützt einen Namen mit Komma am Anfang
  const tyler = artistsOf({ id: 't', artist: 'Tyler, the Creator, Kitschkrieg', mainArtist: 'Tyler, the Creator', artistId: 'a1' });
  assert.deepEqual(tyler.map((a) => a.name), ['Tyler, the Creator', 'Kitschkrieg']);
  // artist gleich mainArtist: auch mit Trenner ein Name
  assert.deepEqual(artistsOf({ id: 't', artist: 'Earth, Wind & Fire', mainArtist: 'Earth, Wind & Fire', artistId: 'a1' }).map((a) => a.name), ['Earth, Wind & Fire']);
  // kaputte Einträge in artists fallen auf den alten Weg zurück
  assert.deepEqual(artistsOf({ ...old, artists: [] }).length, 4);
  assert.deepEqual(artistsOf({ ...old, artists: [{ id: 1, name: '' }, null] }).length, 4);
});

test('artistsOf: nichts zum Verlinken', () => {
  assert.deepEqual(artistsOf(null), []);
  assert.deepEqual(artistsOf({ spotify: true, artist: 'A, B', mainArtist: 'A', artistId: null }), []);
  assert.deepEqual(artistsOf({ id: 't', artist: 'A, B', mainArtist: 'A', artistId: null }), []);
  assert.deepEqual(artistsOf({ id: 't', artist: '', mainArtist: '', artistId: 'a1' }), []);
});

test('artistsFromItem', () => {
  const item = { Artists: ['A', 'B'], ArtistItems: [{ Id: 'a1', Name: 'A' }, { Id: 'b2', Name: 'B' }], AlbumArtists: [{ Id: 'z', Name: 'Z' }] };
  assert.deepEqual(artistsFromItem(item), [{ id: 'a1', name: 'A' }, { id: 'b2', name: 'B' }]);
  assert.deepEqual(artistsFromItem({ AlbumArtists: [{ Id: 'z', Name: 'Z' }] }), []);
  assert.deepEqual(artistsFromItem({}), []);
  assert.deepEqual(artistsFromItem({ ArtistItems: [{ Id: 'a1', Name: '  ' }, { Name: 'Ohne Id' }] }), [{ id: null, name: 'Ohne Id' }]);
});

test('sameName', () => {
  assert.ok(sameName('  Levin   Liam ', 'levin liam'));
  assert.ok(!sameName('', ''));
  assert.ok(!sameName('SFR', 'SFR2'));
});

// Ein Jellyfin zum Befragen: Items nach Id, Künstlerlisten nach Pfad
const fake = (db, log = []) => async (path, params = {}) => {
  log.push(path);
  const item = db[path];
  if (typeof item === 'function') return item(params);
  if (item instanceof Error) throw item;
  return item;
};

test('resolveArtist: sichere Id öffnet sofort ohne Abfrage', async () => {
  const log = [];
  assert.deepEqual(await resolveArtist({ id: 'a1', name: 'A' }, fake({}, log)), { type: 'artist', id: 'a1', name: 'A' });
  assert.deepEqual(log, []);
});

test('resolveArtist: Name ohne Id wird über die Suche gefunden (exakt, ohne Groß-/Kleinschreibung)', async () => {
  const lookup = fake({ 'Artists/AlbumArtists': ({ searchTerm }) => ({ Items: [{ Id: 'k1', Name: 'Kitschkrieg' }, { Id: 'k2', Name: 'Kitschkrieg Live' }].filter((i) => i.Name.toLowerCase().includes(searchTerm.toLowerCase())) }) });
  assert.deepEqual(await resolveArtist({ id: null, name: 'kitschkrieg' }, lookup), { type: 'artist', id: 'k1', name: 'Kitschkrieg' });
});

test('resolveArtist: nur Teiltreffer führen zur Suche, nie zu einem anderen Künstler', async () => {
  const lookup = fake({ 'Artists/AlbumArtists': { Items: [{ Id: 'k2', Name: 'Kitschkrieg Live' }] }, Items: { Items: [{ Id: 'k3', Name: 'Kitsch' }] } });
  assert.deepEqual(await resolveArtist({ id: null, name: 'Kitschkrieg' }, lookup), { type: 'search', term: 'Kitschkrieg' });
});

test('resolveArtist: zwei verschiedene Künstler mit demselben Namen führen zur Suche', async () => {
  const log = [];
  const lookup = fake({ 'Artists/AlbumArtists': { Items: [{ Id: 'x1', Name: 'Sam' }, { Id: 'x2', Name: 'sam' }] }, Items: { Items: [{ Id: 'x1', Name: 'Sam' }] } }, log);
  assert.deepEqual(await resolveArtist({ id: null, name: 'Sam' }, lookup), { type: 'search', term: 'Sam' });
  assert.deepEqual(log, ['Artists/AlbumArtists']);
});

test('resolveArtist: nur über die Künstlersuche gefunden (Gast ohne eigenes Album)', async () => {
  const lookup = fake({ 'Artists/AlbumArtists': { Items: [] }, Items: { Items: [{ Id: 'x1', Name: 'Sam' }] } });
  assert.deepEqual(await resolveArtist({ id: null, name: 'Sam' }, lookup), { type: 'artist', id: 'x1', name: 'Sam' });
});

test('resolveArtist: Fehler der Abfrage führen zur Suche', async () => {
  const lookup = fake({ Items: new Error('weg'), 'Artists/AlbumArtists': new Error('weg') });
  assert.deepEqual(await resolveArtist({ id: null, name: 'Sam' }, lookup), { type: 'search', term: 'Sam' });
});

test('resolveArtist: gemerkte Id wird gegen den Namen geprüft', async () => {
  const match = fake({ 'Items/a1': { Name: 'trettmann' } });
  assert.deepEqual(await resolveArtist({ id: 'a1', name: 'Trettmann', check: true }, match), { type: 'artist', id: 'a1', name: 'Trettmann' });
  // Id gehört zu einem anderen Namen: nicht öffnen, über den Namen suchen
  const other = fake({ 'Items/a1': { Name: 'Jemand anderes' }, 'Artists/AlbumArtists': { Items: [{ Id: 't9', Name: 'Trettmann' }] } });
  assert.deepEqual(await resolveArtist({ id: 'a1', name: 'Trettmann', check: true }, other), { type: 'artist', id: 't9', name: 'Trettmann' });
  // Id unbekannt und kein Treffer: Suche
  const gone = fake({ 'Items/a1': new Error('404'), Items: { Items: [] }, 'Artists/AlbumArtists': { Items: [] } });
  assert.deepEqual(await resolveArtist({ id: 'a1', name: 'Trettmann', check: true }, gone), { type: 'search', term: 'Trettmann' });
});

test('resolveArtist: leerer Name', async () => {
  assert.equal(await resolveArtist({ id: 'a1', name: '  ' }, fake({})), null);
});

// ── Suche: nur einzelne Künstler ─────────────────────────────────────────────────────────────────────────────
import { artistParts, groupedArtist, singleArtists } from '../web/src/artistNames.js';

test('groupedArtist: Sammeleintrag oder ein Künstler', () => {
  const none = () => false;
  // eindeutiger Trenner: auch ohne bekannten Teilnamen
  assert.deepEqual(groupedArtist('Kanye West, Ty Dolla $ign', none), ['Kanye West', 'Ty Dolla $ign']);
  assert.deepEqual(groupedArtist('Kanye West; Travis Scott', none), ['Kanye West', 'Travis Scott']);
  assert.deepEqual(groupedArtist('Drake feat. Yeat', none), ['Drake', 'Yeat']);
  assert.deepEqual(groupedArtist('The Game featuring Kanye West & Common', none), ['The Game', 'Kanye West', 'Common']);
  // " & " allein: nur mit einem bekannten Teil ("Mumford & Sons" bleibt)
  assert.equal(groupedArtist('Mumford & Sons', none), null);
  assert.equal(groupedArtist('Brooks & Dunn', (n) => n === 'Brooks'), null);
  assert.deepEqual(groupedArtist('Kanye West & Lil Pump', (n) => n === 'Kanye West'), ['Kanye West', 'Lil Pump']);
  assert.equal(groupedArtist('Kanye West & Lil Pump', none), null);
  // echte Namen und Einzelkünstler
  assert.equal(groupedArtist('Tyler, the Creator', none), null);
  assert.equal(groupedArtist('Earth, Wind & Fire', none), null);
  assert.equal(groupedArtist('Kanye West', none), null);
  assert.equal(groupedArtist('', none), null);
  assert.equal(artistParts('Hall&Oates').length, 1);
});

// Ein kleines Jellyfin: Künstler-Einträge, durchsucht wie Items/MusicArtist
const A = (name, img = false) => ({ Id: name.toLowerCase().replace(/\W+/g, '-'), Name: name, ImageTags: img ? { Primary: 'x' } : {} });
const library = [
  A('Kanye West', true),
  A('Ty Dolla $ign', true),
  A('Twista'),
  A('Ye', true),
  A('Kanye West, Ty Dolla $ign'),
  A('JAY-Z, Kanye West'),
  A('Kanye West & Lil Pump'),
  A('Mumford & Sons'),
];
const jelly = (log = []) => async (path, params = {}) => {
  log.push(`${path}:${params.searchTerm}`);
  const q = String(params.searchTerm || '').toLowerCase();
  return { Items: library.filter((a) => a.Name.toLowerCase().includes(q)) };
};
const song = (artists) => ({ Artists: artists, ArtistItems: [{ Name: artists[0] }] });

test('singleArtists: Sammeleinträge verschwinden, Kanye West zuerst, Ty Dolla $ign als Vorschlag', async () => {
  const lookup = jelly();
  const found = await lookup('Items', { searchTerm: 'kanye' });
  const songs = [song(['Ty Dolla $ign', 'Kanye West']), song(['Ty Dolla $ign', 'Kanye West', 'FKA twigs']), song(['Twista', 'Kanye West']), song(['Katy Perry'])];
  const { artists, suggested } = await singleArtists({ term: 'kanye', artists: found.Items, songs, lookup });
  assert.deepEqual(artists.map((a) => a.Name), ['Kanye West']);
  assert.deepEqual(suggested.map((a) => a.Name), ['Ty Dolla $ign', 'Twista']);
  assert.ok(suggested.every((a) => a.oftWith === 'Kanye West'));
});

test('singleArtists: ohne Einzelkünstler im Treffer kommen die Teilnamen aus dem Sammeleintrag', async () => {
  const lookup = jelly();
  const { artists, suggested } = await singleArtists({ term: 'Kanye West, Ty', artists: [A('Kanye West, Ty Dolla $ign')], lookup });
  assert.deepEqual(artists.map((a) => a.Name), ['Kanye West', 'Ty Dolla $ign']);
  assert.deepEqual(suggested, []);
});

test('singleArtists: Bandname mit & bleibt, Treffer mit Bild vor einem ohne', async () => {
  const lookup = jelly();
  const { artists } = await singleArtists({ term: 'sons', artists: [A('Mumford & Sons')], lookup });
  assert.deepEqual(artists.map((a) => a.Name), ['Mumford & Sons']);
  const two = await singleArtists({ term: 'ye', artists: [A('Yeah Yeah Yeahs'), A('Ye', true), A('Yebba', true)], lookup });
  assert.deepEqual(two.artists.map((a) => a.Name), ['Ye', 'Yebba', 'Yeah Yeah Yeahs']);
});

test('singleArtists: Abfragefehler schaden nicht', async () => {
  const lookup = async () => {
    throw new Error('weg');
  };
  const { artists, suggested } = await singleArtists({ term: 'kanye', artists: [A('Kanye West'), A('Kanye West, Ty Dolla $ign')], songs: [song(['Ty Dolla $ign', 'Kanye West'])], lookup });
  assert.deepEqual(artists.map((a) => a.Name), ['Kanye West']);
  assert.deepEqual(suggested, []);
});

const tidy = (list, known) => tidyArtists(list.map((name) => ({ id: `id:${name}`, name })), (known || []).map((name) => ({ id: `id:${name}`, name }))).map((a) => `${a.name}${a.id ? '' : '?'}`);

test('tidyArtists: Sammelname neben seinen Teilen erscheint nur einmal', () => {
  assert.deepEqual(tidy(['Bonez MC/DJ MAC/CrashDummy', 'DJ MAC', 'CrashDummy']), ['Bonez MC?', 'DJ MAC', 'CrashDummy']);
  assert.deepEqual(tidy(['Jay-Z & Kanye West', 'Kanye West', 'Frank Ocean']), ['Jay-Z?', 'Kanye West', 'Frank Ocean']);
  assert.deepEqual(tidy(['Kanye West & Lil Pump', 'Lil Pump', 'Adele Givens']), ['Kanye West?', 'Lil Pump', 'Adele Givens']);
  // Der Albumkünstler liefert Beweis und Id
  assert.deepEqual(tidy(['Bonez MC/JUGGLERZ'], ['Bonez MC']), ['Bonez MC', 'JUGGLERZ?']);
  assert.deepEqual(tidy(['Bonez MC; Lucry & Suena'], ['Bonez MC']), ['Bonez MC', 'Lucry & Suena?']);
  // Rest eines zerlegten Feldes
  assert.deepEqual(tidy(['Ant Clemons', '& Kid Cudi']), ['Ant Clemons', 'Kid Cudi']);
  assert.deepEqual(tidy(['A', 'a']), ['A']);
  assert.deepEqual(tidy(['Yung Lean', 'Yung Lean w/ Dave Chappelle', 'Dave Chappelle']), ['Yung Lean', 'Dave Chappelle']);
});

test('tidyArtists: ohne Beweis bleibt jeder Name ganz', () => {
  assert.deepEqual(tidy(['AC/DC']), ['AC/DC']);
  assert.deepEqual(tidy(['AC/DC'], ['AC/DC']), ['AC/DC']);
  assert.deepEqual(tidy(['Mumford & Sons', 'Baaba Maal']), ['Mumford & Sons', 'Baaba Maal']);
  assert.deepEqual(tidy(['Bob Marley & The Wailers', 'Bob Marley']), ['Bob Marley & The Wailers', 'Bob Marley']);
  assert.deepEqual(tidy(['Nick Cave & The Bad Seeds'], ['Nick Cave']), ['Nick Cave & The Bad Seeds']);
  assert.deepEqual(tidy([]), []);
});

test('artistsFromItem: Namen aus Artists, die in ArtistItems fehlen, gehen nicht verloren', () => {
  const item = { Artists: ['Kanye West', 'John Legend'], ArtistItems: [{ Id: 'k', Name: 'Kanye West' }] };
  assert.deepEqual(artistsFromItem(item), [{ id: 'k', name: 'Kanye West' }, { id: null, name: 'John Legend' }]);
  const shared = { Artists: ['Jay-Z & Kanye West', 'Kanye West', 'Frank Ocean'], ArtistItems: [{ Id: 'jk', Name: 'Jay-Z & Kanye West' }], AlbumArtists: [{ Id: 'j', Name: 'Jay-Z' }] };
  assert.deepEqual(artistsFromItem(shared), [{ id: 'j', name: 'Jay-Z' }, { id: null, name: 'Kanye West' }, { id: null, name: 'Frank Ocean' }]);
  assert.deepEqual(artistsFromItem({ Artists: ['Don Toliver', 'Rema'], ArtistItems: [{ Id: 'd', Name: 'Don Toliver' }, { Id: 'r', Name: 'Réma' }] }), [{ id: 'd', name: 'Don Toliver' }, { id: 'r', name: 'Rema' }]);
  // Gemerkte Titel ohne Namen in ArtistItems: der alte Weg
  assert.deepEqual(artistsFromItem({ Artists: ['A', 'B'], ArtistItems: [{ Id: 'x' }] }), []);
});

test('tidyArtists: eindeutige Trenner zerlegen auch ohne Beweis (Jellyfins Sammeleintrag)', () => {
  assert.deepEqual(tidy(['Kanye West, Ty Dolla $ign']), ['Kanye West?', 'Ty Dolla $ign?']);
  assert.deepEqual(tidy(['beabadoobee; Hayley Williams']), ['beabadoobee?', 'Hayley Williams?']);
  assert.deepEqual(tidy(['50 Cent  Feat. Eminem']), ['50 Cent?', 'Eminem?']);
  // " & " allein bleibt ganz, auch innerhalb eines Sammelnamens
  assert.deepEqual(tidy(['MattYeux, Videoclub & Adèle Castillon']), ['MattYeux?', 'Videoclub & Adèle Castillon?']);
  assert.deepEqual(tidy(['Tyler, The Creator']), ['Tyler, The Creator']);
  assert.deepEqual(tidy(['Tyler, The Creator, Kali Uchis']), ['Tyler, The Creator?', 'Kali Uchis?']);
  // Bekannte Teile bekommen ihre Id
  assert.deepEqual(tidy(['Kanye West, Ty Dolla $ign'], ['Kanye West']), ['Kanye West', 'Ty Dolla $ign?']);
});

test('artistsFromItem: VULTURES 1 zeigt zwei Künstler statt eines Sammeleintrags', () => {
  const item = { Artists: ['Kanye West, Ty Dolla $ign'], ArtistItems: [{ Id: 'kt', Name: 'Kanye West, Ty Dolla $ign' }], AlbumArtists: [{ Id: 'kt', Name: 'Kanye West, Ty Dolla $ign' }] };
  assert.deepEqual(artistsFromItem(item), [{ id: null, name: 'Kanye West' }, { id: null, name: 'Ty Dolla $ign' }]);
});
