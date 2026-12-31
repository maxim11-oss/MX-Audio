// Aufruf: node --test test/offline.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate } from 'node:timers/promises';

const INDEX = 'musikapp.offline';
const playlist = { type: 'playlist', id: 'mix', name: 'Mix' };
const audio = () => new Response(new Uint8Array(8192), { headers: { 'Content-Type': 'audio/mpeg' } });

async function setup(t, ids = ['a']) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const state = {
    ids, reachable: true, online: true, requests: [], writes: [], reads: 0, recent: 0,
    pins: [], connection: { type: 'wifi' }, respond: audio,
  };
  const saved = new Map([['musikapp.offlineSettings', JSON.stringify({ auto: false })]]);
  const files = new Set();
  const window = new EventTarget();
  window.fetch = (url, init) => {
    const id = /\/Audio\/([^/]+)/.exec(url)[1];
    state.requests.push({ id, url });
    return state.respond(id, init);
  };
  for (const [name, value] of Object.entries({
    window,
    navigator: { connection: state.connection },
    offlineTest: state,
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem(key, value) {
        saved.set(key, value);
        if (key === INDEX) state.writes.push(JSON.parse(value));
      },
    },
    caches: {
      open: async () => ({
        async put(key) {
          files.add(key);
        },
        delete: async (key) => files.delete(key),
      }),
    },
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]);
  }

  // Browser- und App-Anbindungen ersetzen, Warteschlange und Speicherlogik echt ausführen.
  const stubs = {
    react: 'export const useEffect = () => {}, useState = () => [];',
    './api.js': `
      export const isNative = true, cover = () => null;
      export const jf = async (path) => {
        offlineTest.reads += 1;
        await offlineTest.wait;
        const ids = path === 'Items' ? [] : offlineTest.ids;
        return { Items: ids.map((id) => ({ id, name: id, Type: 'Audio' })) };
      };
      export const jfRecent = (path, params) => { offlineTest.recent += 1; return jf(path, params); };
      export const pingJellyfin = async () => offlineTest.online;
      export const reachability = () => offlineTest.reachable;
      export const setReachable = (value) => { offlineTest.reachable = value; };
      export const jfRemembered = undefined, pixels = undefined, whenTroubled = undefined;
    `,
    './native/files.js': "export const jellyfinSession = () => ({ server: 'https://jellyfin.test', token: 'test' });",
    './player.jsx': 'export const toTrack = (item) => item;',
    './pins.js': 'export const readPins = () => offlineTest.pins;',
    './startGate.js': 'export const afterFirstScreenIn = undefined;',
    './native/store.js': `
      export const storeAvailable = false, storeGet = undefined, storeGetText = undefined, storeList = undefined,
        storePut = undefined, storePutText = undefined, storeRemove = undefined, storeRequestAccess = undefined,
        storeStatus = undefined, storeWipe = async () => {};
    `,
  };
  const url = new URL('../web/src/offline.js', import.meta.url);
  url.searchParams.set('test', t.name);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === url.href && Object.hasOwn(stubs, specifier)) {
        return { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  const offline = await import(url.href).finally(() => hook.deregister());
  return { offline, state, files };
}

test('Qualitätswechsel während des Ladens ändert die gespeicherte Qualität der laufenden Datei nicht', async (t) => {
  const { offline, state } = await setup(t);
  const response = Promise.withResolvers();
  state.respond = () => response.promise;
  await offline.downloadSet(playlist);
  await setImmediate();
  assert.match(state.requests[0].url, /stream\.mp3/);
  offline.setOfflineSetting('quality', 'original');
  response.resolve(audio());
  await setImmediate();
  assert.equal(state.writes.at(-1).tracks.a.quality, 'small');
});

test('Unveränderter Abgleich schreibt den Downloadindex nicht erneut', async (t) => {
  const { offline, state } = await setup(t);
  await offline.downloadSet(playlist);
  await setImmediate();
  const writes = state.writes.length;
  const reads = state.reads;
  assert.equal(offline.setState('playlist', 'mix').state, 'done');

  offline.setOfflineSetting('wifiOnly', true);
  t.mock.timers.tick(500);
  await setImmediate();
  assert.equal(state.reads, reads + 1);
  assert.equal(state.writes.length, writes);
});

test('Sobald Jellyfin wieder erreichbar ist, endet die Wartezeit des fehlgeschlagenen Titels', async (t) => {
  const { offline, state } = await setup(t);
  state.online = false;
  state.respond = () => { throw new TypeError('Failed to fetch'); };
  await offline.downloadSet(playlist);
  await setImmediate();
  assert.equal(state.reachable, false);
  assert.equal(state.requests.length, 1);

  state.online = true;
  state.respond = audio;
  await offline.checkServer();
  await setImmediate();
  assert.equal(state.requests.length, 2);
  assert.equal(offline.isDownloaded('a'), true);
});

test('Nach dem letzten Fehlversuch zählt nur der noch laufende Titel als offen', async (t) => {
  const { offline, state } = await setup(t, ['a', 'b']);
  const response = Promise.withResolvers();
  state.respond = (id) => id === 'b' ? response.promise : new Response(null, { status: 500 });
  await offline.downloadSet(playlist);
  await setImmediate();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    t.mock.timers.tick(80_000);
    await setImmediate();
  }
  const { done, total } = offline.useOffline().progress;
  assert.equal(total - done, 1);
  assert.equal(state.requests.filter(({ id }) => id === 'a').length, 4);
  response.resolve(audio());
  await setImmediate();
});

test('Nach dem Entfernen bleibt eine verspätet im Cache abgelegte Datei nicht liegen', async (t) => {
  const { offline, state, files } = await setup(t);
  const response = Promise.withResolvers();
  state.respond = () => response.promise;
  await offline.downloadSet(playlist);
  await setImmediate();
  assert.equal(state.requests.length, 1);

  await offline.removeSet('playlist', 'mix');
  // Die Antwort war schon unterwegs und kommt trotz Abbruch noch an.
  response.resolve(audio());
  await setImmediate();
  assert.equal(files.size, 0);
  assert.equal(offline.isDownloaded('a'), false);
});

test('Im WLAN kommt ein angetippter Titel vor bereits wartenden automatischen Titeln dran', async (t) => {
  const { offline, state } = await setup(t, ['a', 'b', 'c']);
  const response = Promise.withResolvers();
  state.pins = [playlist];
  state.respond = (id) => id === 'a' || id === 'b' ? response.promise.then(audio) : audio();
  offline.setOfflineSetting('auto', true);
  t.mock.timers.tick(500);
  await setImmediate();
  assert.deepEqual(state.requests.map(({ id }) => id), ['a', 'b']);

  state.ids = ['d'];
  await offline.downloadSet({ ...playlist, id: 'andere' });
  response.resolve();
  await setImmediate();
  assert.deepEqual(state.requests.slice(2).map(({ id }) => id), ['d', 'c']);
});

for (const end of ['Automatik aus', 'Anheftung entfernt']) {
  test(`${end}: Neuer Playlist-Titel wartet im Mobilfunk bis zum Antippen`, async (t) => {
    const { offline, state } = await setup(t);
    await offline.downloadSet(playlist);
    await setImmediate();
    assert.equal(offline.isDownloaded('a'), true);

    // Der automatische Abgleich sieht den neuen Titel zuerst.
    state.pins = [playlist];
    state.ids = ['a', 'b'];
    state.connection.type = 'cellular';
    offline.setOfflineSetting('auto', true);
    t.mock.timers.tick(500);
    await setImmediate();
    const savedSet = () => state.writes.at(-1).sets['playlist:mix'];
    assert.equal(savedSet().auto, true);
    assert.deepEqual(savedSet().ids, ['a', 'b']);
    const later = savedSet().later;
    assert.deepEqual(state.requests.map(({ id }) => id), ['a']);

    if (end === 'Anheftung entfernt') state.pins = [];
    offline.setOfflineSetting('auto', end === 'Anheftung entfernt');
    t.mock.timers.tick(500);
    await setImmediate();
    assert.equal(savedSet().auto, false);
    assert.deepEqual(state.requests.map(({ id }) => id), ['a']);
    assert.deepEqual(later, ['b']);
    assert.deepEqual(savedSet().later, ['b']);

    await offline.downloadSet(playlist);
    await setImmediate();
    assert.deepEqual(state.requests.map(({ id }) => id), ['a', 'b']);
    assert.equal(offline.isDownloaded('b'), true);
    assert.equal(savedSet().later, undefined);
  });
}

// Abgleich: Umsortieren fragt nichts ab, ein neues Album schon; nie laufen zwei Abgleiche zugleich
const album = (id) => ({ type: 'album', id, name: id });
async function automatic(t) {
  const made = await setup(t);
  made.state.pins = [album('x'), album('y')];
  made.offline.setOfflineSetting('auto', true);
  made.offline.setOfflineSetting('pc', true); // startet die Automatik
  t.mock.timers.tick(10000);
  await setImmediate();
  await setImmediate();
  made.pin = (...pins) => {
    made.state.pins = pins;
    globalThis.window.dispatchEvent(new CustomEvent('app:pins-changed', { detail: pins }));
  };
  return made;
}

test('Angeheftetes umsortieren löst keinen Abgleich aus, ein neues Album schon', async (t) => {
  const { state, pin } = await automatic(t);
  assert.equal(state.reads, 5); // Favoriten, je Album zwei Abfragen
  assert.equal(state.recent, 5); // alle dürfen eine frische Antwort wiederverwenden
  pin(album('y'), { type: 'artist', id: 'k' }, album('x'));
  t.mock.timers.tick(5000);
  await setImmediate();
  assert.equal(state.reads, 5);
  pin(album('y'), album('x'), album('z'));
  t.mock.timers.tick(5000);
  await setImmediate();
  await setImmediate();
  assert.equal(state.reads, 5 + 7);
});

test('Ein Anlass während des Abgleichs startet keinen zweiten daneben, sondern danach genau einen', async (t) => {
  const { state, pin } = await automatic(t);
  const slow = Promise.withResolvers();
  state.wait = slow.promise;
  const before = state.reads;
  pin(album('x'));
  t.mock.timers.tick(2000);
  await setImmediate();
  pin(album('z'));
  t.mock.timers.tick(2000);
  pin(album('v'));
  t.mock.timers.tick(2000);
  await setImmediate();
  assert.equal(state.reads, before + 1); // hängt an den Favoriten des ersten Laufs
  slow.resolve();
  for (let i = 0; i < 10; i++) await setImmediate();
  assert.equal(state.reads, before + 6);
});
