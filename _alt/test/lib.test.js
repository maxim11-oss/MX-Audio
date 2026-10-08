const assert = require('assert');
const L = require('../src/lib.js');

assert.strictEqual(L.fmt(125), '2:05');
assert.strictEqual(L.norm('Héllo (Remastered 2011) feat. Foo'), 'hello');
assert.strictEqual(L.norm('Song - Radio Edit'), 'song');

const rows = L.parseCSV('a,b\n"x, y","he said ""hi"""\r\n1,2\n');
assert.deepStrictEqual(rows, [['a', 'b'], ['x, y', 'he said "hi"'], ['1', '2']]);

const csv = '﻿"Track URI","Track Name","Album Name","Artist Name(s)"\n"u1","Paper Moons","Seven Windows","Kiri Vale"\n"u2","Other Song","X","A;B"\n';
const t = L.tracksFromCSV(csv);
assert.strictEqual(t.length, 2);
assert.deepStrictEqual(t[0], { title: 'Paper Moons', artist: 'Kiri Vale', album: 'Seven Windows' });
assert.strictEqual(t[1].artist, 'A, B');

const lib = [
  { id: 1, title: 'Paper Moons', artist: 'Kiri Vale', album: 'Seven Windows' },
  { id: 2, title: 'Paper Moons', artist: 'Someone Else', album: 'Cover' },
  { id: 3, title: 'Slow Orbit (Remastered)', artist: 'Eli Rowan', album: 'Small Gravity' }
];
assert.strictEqual(L.bestMatch({ title: 'Paper Moons', artist: 'Kiri Vale' }, lib).id, 1);
assert.strictEqual(L.bestMatch({ title: 'Slow Orbit', artist: 'Eli Rowan, Guest' }, lib).id, 3);
assert.strictEqual(L.bestMatch({ title: 'Paper Moons', artist: 'Nobody' }, lib), null);
assert.strictEqual(L.bestMatch({ title: 'Unknown', artist: 'Kiri Vale' }, lib), null);

// Suche: Titel, Kuenstler und Album, Akzente egal, Titel-Treffer zuerst
assert.deepStrictEqual(L.searchTracks('eli', lib).map((x) => x.id), [3]);
assert.deepStrictEqual(L.searchTracks('MOONS kiri', lib).map((x) => x.id), [1]);
assert.deepStrictEqual(L.searchTracks('cover', [{ id: 1, title: 'A', artist: '', album: 'Cover' }, { id: 2, title: 'Cöver', artist: '', album: '' }]).map((x) => x.id), [2, 1]);
assert.strictEqual(L.searchTracks('gibtsnicht', lib).length, 0);

// Alben
const alb = L.groupAlbums([
  { id: 1, title: 'A', artist: 'X', album: 'Zeta', albumId: 'z', dur: 60 },
  { id: 2, title: 'Lose', artist: 'Y', album: '', dur: 10 },
  { id: 3, title: 'B', artist: 'W', album: 'Zeta', albumId: 'z', dur: 30 },
  { id: 4, title: 'C', artist: 'X', album: 'alpha', albumId: 'a', albumArtist: 'Band', year: 1999, dur: 5 }
]);
assert.deepStrictEqual(alb.map((a) => a.name), ['alpha', 'Zeta', '']);
assert.deepStrictEqual(alb[1].tracks.map((t) => t.id), [1, 3]);
assert.strictEqual(alb[1].dur, 90);
assert.strictEqual(alb[1].artist, 'Verschiedene Interpreten');
assert.strictEqual(alb[0].artist, 'Band');
assert.strictEqual(alb[2].artist, 'Y');

// Kuenstler
const art = L.groupArtists(
  [
    { id: 1, title: 'A', artist: 'X', album: 'Zeta', albumId: 'z', albumArtist: 'Band', albumArtistId: 'b1' },
    { id: 2, title: 'Lose', artist: 'anna', album: '' },
    { id: 3, title: 'B', artist: 'X feat. Y', album: 'Zwei', albumId: 'z2', albumArtist: 'band' }
  ],
  [{ key: 'z', name: 'Zeta' }, { key: 'z2', name: 'Zwei' }, { key: 'name:', name: '' }]
);
assert.deepStrictEqual(art.map((a) => a.name), ['anna', 'Band']);
assert.deepStrictEqual(art[1].albums.map((a) => a.key), ['z', 'z2']);
assert.strictEqual(art[1].tracks.length, 2);
assert.strictEqual(art[1].artistId, 'b1');
assert.deepStrictEqual(art[0].albums.map((a) => a.key), ['name:']);

// Equalizer-Kurve
const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const near = (a, b, tol) => assert(Math.abs(a - b) < tol, a + ' ~ ' + b);
near(L.biquadDb('peaking', 1000, 6, 1.1, 1000, 48000), 6, 0.01);
near(L.biquadDb('lowshelf', 32, 8, 1.1, 1, 48000), 8, 0.05);
near(L.biquadDb('highshelf', 16000, -5, 1.1, 23900, 48000), -5, 0.05);
assert.strictEqual(L.eqPeakDb(Array(10).fill(0), BANDS, 48000, 1.1), 0);
assert.strictEqual(L.eqPeakDb(Array(10).fill(-6), BANDS, 48000, 1.1), 0);
const bass = L.eqPeakDb([8, 7, 5, 2, 0, 0, 0, 0, 0, 0], BANDS, 48000, 1.1);
assert(bass > 8 && bass < 20, 'Bass-Preset hebt mehr als 8 dB an: ' + bass);
console.log('lib tests ok');
