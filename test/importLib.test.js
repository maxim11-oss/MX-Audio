import assert from 'node:assert';
import { matchAll, matcher, parseCSV, placeWishlist, similarity, tracksFromText } from '../web/src/importLib.js';

const lib = [
  { id: 1, title: 'Paper Moons', artist: 'Kiri Vale', album: 'Seven Windows' },
  { id: 2, title: 'Paper Moons', artist: 'Someone Else', album: 'Cover' },
  { id: 3, title: 'Slow Orbit (Remastered)', artist: 'Eli Rowan', album: 'Small Gravity' },
  { id: 4, title: 'Night Bus Home, Pt. 2', artist: 'Nova Harbor', album: 'Low Tide Radio' },
  { id: 5, title: 'Glasshouse Summer', artist: 'Nova Harbor', album: 'Low Tide Radio' },
];
const find = matcher(lib);

// Genaue Treffer
assert.deepStrictEqual(find({ title: 'Paper Moons', artist: 'Kiri Vale' }), { track: lib[0], exact: true });
assert.strictEqual(find({ title: 'Slow Orbit', artist: 'Eli Rowan, Guest' }).track.id, 3);
assert.strictEqual(find({ title: 'Paper Moons', artist: 'Nobody' }), null);
assert.strictEqual(find({ title: 'Unknown', artist: 'Kiri Vale' }), null);
assert.strictEqual(find({ title: 'Paper Moons', artist: '' }).exact, true);

// Unsichere Treffer: derselbe Künstler, Titel fast gleich
assert.deepStrictEqual(find({ title: 'Night Bus Home Part 2', artist: 'Nova Harbor' }), { track: lib[3], exact: false });
assert.deepStrictEqual(find({ title: 'Glashouse Summer', artist: 'Nova Harbor' }), { track: lib[4], exact: false });
assert.strictEqual(find({ title: 'Glashouse Summer', artist: 'Kiri Vale' }), null);
assert.strictEqual(find({ title: 'Summer', artist: 'Nova Harbor' }), null);
assert(similarity('night bus home pt 2', 'night bus home part 2') > 0.82);
assert(similarity('glasshouse summer', 'paper moons') < 0.3);

// CSV
assert.deepStrictEqual(parseCSV('a,b\n"x, y","he said ""hi"""\r\n1,2\n'), [['a', 'b'], ['x, y', 'he said "hi"'], ['1', '2']]);
assert.deepStrictEqual(tracksFromText('﻿"Track URI","Track Name","Album Name","Artist Name(s)"\n"u1","Paper Moons","Seven Windows","Kiri Vale"\n"u2","Other","X","A;B"\n'), [
  { title: 'Paper Moons', artist: 'Kiri Vale', album: 'Seven Windows' },
  { title: 'Other', artist: 'A, B', album: 'X' },
]);
// Semikolon als Trennzeichen und deutsche Spaltennamen
assert.deepStrictEqual(tracksFromText('Titel;Interpret\nPaper Moons;Kiri Vale\n'), [{ title: 'Paper Moons', artist: 'Kiri Vale', album: '' }]);

// M3U
assert.deepStrictEqual(tracksFromText('#EXTM3U\n#EXTINF:187,Kiri Vale - Paper Moons\nC:\Musik\a.mp3\n#EXTINF:-1,Nur Titel\nb.mp3\n'), [
  { title: 'Paper Moons', artist: 'Kiri Vale', album: '', loose: true },
  { title: 'Nur Titel', artist: '', album: '' },
]);

// Einfacher Text, mit Nummern und verschiedenen Strichen
assert.deepStrictEqual(tracksFromText('1. Kiri Vale - Paper Moons\n\n02) Eli Rowan – Slow Orbit\nGlasshouse Summer\n'), [
  { title: 'Paper Moons', artist: 'Kiri Vale', album: '', loose: true },
  { title: 'Slow Orbit', artist: 'Eli Rowan', album: '', loose: true },
  { title: 'Glasshouse Summer', artist: '', album: '' },
]);

// Vertauschte Reihenfolge "Titel - Künstler" wird beim Abgleich erkannt
const result = matchAll(tracksFromText('Paper Moons - Kiri Vale\nGibt es nicht - Niemand\n'), lib);
assert.strictEqual(result[0].found.id, 1);
assert.deepStrictEqual([result[0].title, result[0].artist], ['Paper Moons', 'Kiri Vale']);
assert.strictEqual(result[0].exact, true);
assert.strictEqual(result[1].found, null);

console.log('import tests ok');

// Andere Schriften: japanische Titel wurden nie gefunden, weil nur a–z übrig blieb
const world = matcher([{ id: 'jp', title: 'カワキヲアメク', artist: '美波', album: '' }, { id: 'kanji', title: '無能', artist: 'Österreich', album: '' }]);
assert.strictEqual(world({ title: 'カワキヲアメク', artist: '美波' }).track.id, 'jp');
assert.strictEqual(world({ title: '無能', artist: 'Österreich' }).track.id, 'kanji');
assert.strictEqual(world({ title: 'ガ', artist: '美波' }), null);

// Veraltete Wunschliste: Was schon in der Playlist steht, rückt an seinen Platz; Fehlendes bleibt Platzhalter
const inList = [
  { Id: 'a', Name: 'Louise', Artists: ['TV Girl'] },
  { Id: 'b', Name: 'skin', Artists: ['otuka'] },
  { Id: 'c', Name: "World's A Fuck", Artists: ['Sematary', 'Ghost Mountain'] },
  { Id: 'd', Name: 'Extra', Artists: ['Wer'] },
];
const old = [
  { title: 'skin', artist: 'otuka', id: null },
  { title: 'Louise', artist: 'TV Girl', id: 'a' },
  { title: 'One More Love Song', artist: 'Mac DeMarco', id: null },
  { title: "World's A Fuck", artist: 'Sematary, Ghost Mountain', id: null },
  { title: 'Entfernt', artist: 'X', id: 'weg' },
  { title: 'skin', artist: 'otuka', id: null },
];
const placed = placeWishlist(inList, old);
assert.deepStrictEqual(placed.map((row) => (row.Missing ? `fehlt ${row.Name}` : row.Id)), ['b', 'a', 'fehlt One More Love Song', 'c', 'fehlt skin', 'd']);
assert.strictEqual(placeWishlist(inList, []), inList);
