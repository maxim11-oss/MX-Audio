// Aufruf: node --test test/autoLibrary.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createAutoLibrary } from '../web/src/native/autoLibrary.js';

const id = (n) => n.toString(16).padStart(32, '0');
const song = (n, more = {}) => ({ Id: id(n), Name: `Titel ${n}`, Type: 'Audio', Artists: ['Wer'], ...more });
const BIG = Array.from({ length: 450 }, (_, i) => song(i + 1));
const PLAYLIST = id(9001);

// answer(pfad, parameter) → Items oder wirft
function stand(answer, signedIn = true) {
  const at = { said: [], played: [], asked: [], signedIn };
  const lib = createAutoLibrary({
    jf: async (path, params) => {
      at.asked.push([path, params]);
      return { Items: await answer(path, params) };
    },
    toTrack: (item) => ({ id: item.Id, name: item.Name, artist: item.Artists?.[0] }),
    signedIn: () => at.signedIn,
    say: (text) => at.said.push(text),
  });
  lib.setPlayer((tracks, index, options) => at.played.push({ tracks, index, options }));
  return { lib, at };
}
const big = (path, { limit }) => BIG.slice(0, limit);

test('große Playlist: das Auto zeigt 200, gespielt wird alles ab der gewählten Stelle', async () => {
  const { lib, at } = stand(big);
  const rows = await lib.childrenOf(`playlist:${PLAYLIST}`);
  assert.equal(rows.length, 200);
  assert.equal(await lib.playId(rows[150].id), true);
  assert.equal(at.played[0].tracks.length, 450);
  assert.equal(at.played[0].index, 150);
});

test('hat sich die Playlist verschoben, spielt trotzdem der angetippte Titel', async () => {
  let moved = false;
  const { lib, at } = stand((path, { limit }) => (moved ? [song(999), ...BIG] : BIG).slice(0, limit));
  const rows = await lib.childrenOf(`playlist:${PLAYLIST}`);
  moved = true;
  await lib.playId(rows[3].id);
  assert.equal(at.played[0].tracks[at.played[0].index].id, id(4));
});

test('scheitert die ganze Liste, spielt die gezeigte', async () => {
  const { lib, at } = stand((path, { limit }) => {
    if (limit > 200) throw new Error('weg');
    return BIG.slice(0, limit);
  });
  const rows = await lib.childrenOf(`playlist:${PLAYLIST}`);
  await lib.playId(rows[0].id);
  assert.equal(at.played[0].tracks.length, 200);
});

test('kurze Listen fragen nicht zweimal', async () => {
  const { lib, at } = stand(() => BIG.slice(0, 20));
  const rows = await lib.childrenOf(`playlist:${PLAYLIST}`);
  await lib.playId(rows[1].id);
  assert.equal(at.asked.length, 1);
});

test('ohne Verbindung steht dort warum, Öffnen versucht es noch einmal', async () => {
  let down = true;
  const { lib } = stand(() => {
    if (down) throw new Error('weg');
    return BIG.slice(0, 3);
  });
  const [hint, ...rest] = await lib.childrenOf('favorites');
  assert.equal(rest.length, 0);
  assert.match(hint.title, /nicht erreichbar/);
  assert.equal(hint.browsable, true);
  // Auch beim zweiten Mal keine verschachtelte Kennung
  assert.equal((await lib.childrenOf(hint.id))[0].id, hint.id);
  down = false;
  assert.equal((await lib.childrenOf(hint.id)).length, 3);
});

test('nicht angemeldet: Hinweis statt leerer Liste, die Startseite bleibt', async () => {
  const { lib, at } = stand(() => [], false);
  assert.match((await lib.childrenOf('playlists'))[0].title, /Melde dich/);
  assert.equal((await lib.childrenOf('root')).length, 4);
  assert.equal(at.asked.length, 0);
});

test('der Hinweis „Öffne MX Audio“ führt nach dem Öffnen zur Startseite', async () => {
  const { lib } = stand(() => []);
  assert.deepEqual((await lib.childrenOf('closed')).map((row) => row.id), ['recent', 'favorites', 'playlists', 'albums']);
});

const library = (path, params) => {
  if (path === `Playlists/${PLAYLIST}/Items`) return [song(50), song(51)];
  if (params.artistIds) return [song(70), song(71)];
  if (params.parentId) return [song(60), song(61)];
  const has = (items) => items.filter((item) => item.Name.toLowerCase().includes(params.searchTerm.toLowerCase()));
  if (params.includeItemTypes === 'MusicArtist') return has([{ Id: id(100), Name: 'Bonez MC' }]);
  if (params.includeItemTypes === 'MusicAlbum') return has([{ Id: id(200), Name: 'Hits', AlbumArtist: 'Andere' }, { Id: id(201), Name: 'Hits', AlbumArtist: 'Bonez MC' }]);
  if (params.includeItemTypes === 'Playlist') return has([{ Id: PLAYLIST, Name: 'Training' }]);
  return has([song(80, { Name: 'Hello', Artists: ['Lionel Richie'] }), song(81, { Name: 'Hello', Artists: ['Adele'] })]);
};

test('Sprachsuche: Künstler, Playlist und Titel', async () => {
  const { lib, at } = stand(library);
  await lib.search({ query: 'Bonez MC' });
  assert.deepEqual(at.played.at(-1).tracks.map((t) => t.id), [id(70), id(71)]);
  await lib.search({ query: 'Training' });
  assert.deepEqual(at.played.at(-1).tracks.map((t) => t.id), [id(50), id(51)]);
  await lib.search({ query: 'hello adele', focus: 'song', title: 'Hello', artist: 'Adele' });
  assert.equal(at.played.at(-1).tracks[0].id, id(81));
  await lib.search({ query: 'hits bonez mc', focus: 'album', album: 'Hits', artist: 'Bonez MC' });
  assert.ok(at.asked.some(([, params]) => params.parentId === id(201)));
  assert.deepEqual(at.said, []);
});

test('Sprachsuche ohne Treffer und ohne Verbindung sagt Bescheid', async () => {
  const { lib, at } = stand(library);
  assert.equal(await lib.search({ query: 'Gibtsnicht' }), false);
  assert.match(at.said[0], /Nichts gefunden zu „Gibtsnicht“/);
  const off = stand(() => {
    throw new Error('weg');
  });
  await off.lib.search({ query: 'Hello' });
  assert.match(off.at.said[0], /nicht erreichbar/);
});

test('Sprachsuche vor dem Player spielt, sobald er da ist, und nur einmal', async () => {
  const played = [];
  const lib = createAutoLibrary({ jf: async (path, params) => ({ Items: library(path, params) }), toTrack: (item) => ({ id: item.Id }), signedIn: () => true, say() {} });
  assert.equal(await lib.search({ query: 'Training' }), false);
  const play = (tracks) => played.push(tracks.map((t) => t.id));
  lib.setPlayer(play);
  lib.setPlayer(play);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(played, [[id(50), id(51)]]);
});

// PluginCall.getLong übersieht jede Zahl unter 2^31 (siehe Zahl.java)
test('kein Java-Plugin liest Zahlen mit getLong', () => {
  const dir = new URL('../android/app/src/main/java/local/musikapp/', import.meta.url);
  const wrong = readdirSync(dir).filter((file) => /call\.getLong\(/.test(readFileSync(new URL(file, dir), 'utf8')));
  assert.deepEqual(wrong, []);
});
