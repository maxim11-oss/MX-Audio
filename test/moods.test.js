// Aufruf: node --test test/moods.test.js
// Startknöpfe nach Stimmung (web/src/moods.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { enoughForMood, MOODS, moodGenres, moodQueue } from '../web/src/moods.js';

const [learn, drive, party] = MOODS;
const item = (n, genres, artist = n % 12, extra = {}) => ({ Id: `t${n}`, Name: `Lied ${n}`, Type: 'Audio', Genres: genres, AlbumId: `al${n % 30}`, ArtistItems: [{ Id: `k${artist}`, Name: `Künstler ${artist}` }], RunTimeTicks: 2e9, ...extra });

test('Genres: Schreibweisen aus der echten Bibliothek, breite Angaben zählen für keine Stimmung', () => {
  const ids = (mood, names) => moodGenres(mood, names.map((Name) => ({ Id: Name, Name })));
  const names = ['Instrumental Rock', 'dream-pop', 'Lo-Fi', 'Alternative Rock', 'Synth-Pop', 'Électronique', 'Dance Hall', 'Latin Rock', 'Hip-Hop', 'Rap', 'Pop', 'R&B', 'Soundtrack', 'Metal', 'Electro, Films/Games, Film Scores', 'Jazz Rap'];
  assert.deepEqual(ids(learn, names), ['Instrumental Rock', 'dream-pop', 'Lo-Fi', 'Electro, Films/Games, Film Scores']);
  assert.deepEqual(ids(drive, names), ['Alternative Rock', 'Synth-Pop', 'Latin Rock']);
  assert.deepEqual(ids(party, names), ['Électronique', 'Dance Hall']);
});

test('Knopf nur mit genug Titeln von genug Künstlern', () => {
  const many = Array.from({ length: 40 }, (_, n) => item(n, ['House']));
  assert.equal(enoughForMood(party, many), true);
  assert.equal(enoughForMood(party, many.slice(1)), false);
  assert.equal(enoughForMood(party, many.map((one, n) => item(n, ['House'], n % 7))), false);
  assert.equal(enoughForMood(party, many.map((one) => ({ ...one, Genres: [] }))), false, 'ohne Genre');
});

test('Reihe: nur Passendes, jeder Titel einmal, nie drei vom selben Künstler hintereinander', () => {
  const items = [...Array.from({ length: 90 }, (_, n) => item(n, ['House'])), item(1, ['House']), item(200, ['House', 'Metal']), item(201, ['Pop'])];
  const queue = moodQueue(party, items);
  assert.equal(queue.length, 60);
  assert.equal(new Set(queue.map(({ Id }) => Id)).size, 60);
  assert.ok(!queue.some(({ Id }) => ['t200', 't201'].includes(Id)));
  const lead = queue.map((one) => one.ArtistItems[0].Id);
  assert.ok(!lead.some((name, i) => name === lead[i + 1] && name === lead[i + 2]));
});

test('Reihe: Bekanntes eher, Wiedergaben aus der Jam zählen dabei nicht', () => {
  const items = [item(1, ['House'], 1), item(2, ['House'], 2, { UserData: { PlayCount: 20 } }), item(3, ['House'], 3, { UserData: { PlayCount: 20 } })];
  const first = moodQueue(party, items, { random: () => 0.5, tracks: { t3: { s: 0, at: 0, n: 10 } } });
  assert.equal(first[0].Id, 't2');
  assert.equal(first.length, 3);
});
