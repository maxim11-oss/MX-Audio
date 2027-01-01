// Liste der Anfragen mit Stand (social/requestBook.js): der ganze Weg mit gestellter Uhr, Lidarr und Jellyfin als Attrappe.
// Aufruf: node --test test/requestBook.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_REQUESTS, cleanRequest, createRequestBook } from '../social/requestBook.js';

const id = (n) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const ID = id(1);
const MINUTE = 60 * 1000;
const wish = { id: ID, title: 'Neu', artist: 'Band', image: 'https://x/y.jpg' };

function setup() {
  const world = { time: Date.now(), queue: [], files: 0, albums: [], tracks: {}, queueAsked: 0, down: false };
  const data = {};
  const lidarr = async (route) => {
    if (route.startsWith('queue')) {
      world.queueAsked += 1;
      if (!world.queue) throw new Error('Lidarr meldet Fehler 500.');
      return { records: world.queue };
    }
    return [{ foreignAlbumId: ID, monitored: true, statistics: { trackFileCount: world.files, totalTrackCount: 10 } }];
  };
  const library = {
    albums: async () => {
      if (world.down) throw new Error('weg');
      return world.albums;
    },
    tracks: async (album) => world.tracks[album] || 0,
  };
  const book = createRequestBook({ data, save: () => (world.saved = (world.saved || 0) + 1), lidarr, library, now: () => world.time });
  const look = async (user = 'ich') => {
    world.time += 3 * MINUTE;
    return (await book.list(user))[0];
  };
  return { world, data, book, look };
}
const put = (world, tracks, extra) => {
  world.albums = [{ id: 'j1', name: 'Neu', artists: ['Band'], group: '', created: 1, ...extra }];
  world.tracks = { j1: tracks };
};
const loading = { album: { foreignAlbumId: ID }, status: 'downloading', size: 100, sizeleft: 25 };

test('Anfrage: angefragt, lädt, einsortiert, da und gesehen', async () => {
  const { world, book, look } = setup();
  await book.add('ich', wish);
  assert.equal((await look()).state, 'requested');
  world.queue = [loading];
  const now = await look();
  assert.deepEqual([now.state, now.progress], ['loading', 0.75]);
  world.queue = [];
  world.files = 10;
  assert.equal((await look()).state, 'importing');
  put(world, 10);
  const here = await look();
  assert.deepEqual([here.state, here.itemId, here.seen], ['here', 'j1', false]);
  book.seen('ich', [ID]);
  assert.equal((await look()).seen, true);
  // Erledigtes fällt nach einem Monat heraus
  world.time += 31 * 24 * 60 * MINUTE;
  assert.equal(await look(), undefined);
});

test('Warteschlange defekt: angefragt bis „da“, und Lidarr wird nicht dauernd gefragt', async () => {
  const { world, book, look } = setup();
  world.queue = null;
  await book.add('ich', wish);
  assert.equal((await look()).state, 'requested');
  const asked = world.queueAsked;
  world.time += 20 * 1000;
  await book.list('ich');
  assert.equal(world.queueAsked, asked);
  put(world, 10);
  assert.equal((await look()).state, 'here');
});

test('Jellyfin weg: nichts gilt als da oder verschwunden', async () => {
  const { world, book, look } = setup();
  await book.add('ich', wish);
  world.down = true;
  assert.equal((await look()).state, 'requested');
});

test('Vorher vorhandene Titel sind keine Ankunft, auch ohne Nachsehen beim Anfragen', async () => {
  for (const option of [undefined, { look: false }]) {
    const { world, book } = setup();
    put(world, 3, { group: ID, name: 'Ganz anders' });
    world.files = 3;
    await book.add('ich', wish, option);
    assert.equal((await book.list('ich'))[0].state, 'requested');
    put(world, 10, { group: ID, name: 'Ganz anders' });
    world.files = 10;
    world.time += 3 * MINUTE;
    assert.equal((await book.list('ich'))[0].state, 'here');
  }
});

test('Künstler: da, sobald ein Album dazukam', async () => {
  const { world, book, look } = setup();
  put(world, 5);
  await book.add('ich', { id: ID, kind: 'artist', title: 'Band' });
  assert.equal((await look()).state, 'requested');
  world.albums = [...world.albums, { id: 'j2', name: 'Zweites', artists: ['Band'], group: '', created: 2 }];
  const here = await look();
  assert.deepEqual([here.state, here.itemId], ['here', 'j2']);
});

test('Jedes Konto hat seine Liste; Unbrauchbares und zu viel fällt weg', async () => {
  const { book } = setup();
  await book.add('ich', wish);
  assert.deepEqual(await book.list('du'), []);
  book.remove('du', ID);
  assert.equal(book.entries('ich').length, 1);
  book.remove('ich', ID);
  assert.equal(book.entries('ich').length, 0);
  assert.equal(cleanRequest({ id: '../x', title: 'a' }), null);
  assert.equal(cleanRequest({ ...wish, image: 'http://192.168.1.2/x' }).image, null);
  await book.add('ich', Array.from({ length: MAX_REQUESTS }, (_, n) => ({ id: id(n + 2), title: 'T', at: 1000 + n })), { look: false });
  await book.add('ich', wish, { look: false });
  assert.equal(book.entries('ich').length, MAX_REQUESTS);
  assert.equal(book.entries('ich')[0].id, ID);
});
