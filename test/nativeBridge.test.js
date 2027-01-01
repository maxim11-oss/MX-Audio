// Was über die Brücke zur Android-App geht: Bilder und Dateien als Base64, die Kopien aus dem Ordner „MX Audio“ als
// Datenstrom, Titel und Cover der Benachrichtigung. Die Gegenstelle (Capacitor) ist nachgebaut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate } from 'node:timers/promises';

const HERE = new URL('../web/src/native/', import.meta.url).href;
let runs = 0;

// Lädt native/<file> frisch. respond(plugin, method, options) antwortet für das Gerät
async function setup(t, file, { isNative = true, respond = () => ({}), globals = {} } = {}) {
  const calls = [];
  const bridge = {
    isNative,
    plugin: (name) =>
      new Proxy({}, {
        get: (_, method) => async (options) => {
          if (!['addListener', 'setActionHandler'].includes(method)) calls.push({ method: `${name}.${method}`, ...options });
          return respond(name, method, options);
        },
      }),
  };
  class FileReader {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((data) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(data).toString('base64')}`;
        this.onload();
      });
    }
  }
  for (const [name, value] of Object.entries({ bridge, FileReader, ...globals })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]));
  }
  const stubs = {
    '@capacitor/app': 'export const App = bridge.plugin("App");',
    '@capacitor/core': 'export const registerPlugin = bridge.plugin; export const Capacitor = { convertFileSrc: (path) => "http://localhost/_capacitor_file_" + path };',
    '@capgo/capacitor-media-session': 'export const MediaSession = bridge.plugin("MediaSession");',
    '../api.js': 'export const isNative = bridge.isNative;',
    '../quiet.js': 'export const quiet = () => () => {};',
    '../topDialog.js': 'export const topDialog = () => null;',
    '../backMotion.js': 'export const cancelBack = () => {}, commitBack = () => {}, dragBack = () => {}, slideBack = () => {};',
    './auto.js': 'export const autoState = () => {}, autoNow = () => {}, setAutoPlayer = () => {}, startAuto = () => {};',
  };
  const url = `${HERE}${file}?lauf=${++runs}`;
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === url && Object.hasOwn(stubs, specifier)) {
        return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}//${runs}`, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  return { calls, module: await import(url).finally(() => hook.deregister()) };
}

const text = (base64) => Buffer.from(base64, 'base64').toString();

test('storePut schickt die Datei in Stücken, das erste beginnt sie neu', async (t) => {
  const { module, calls } = await setup(t, 'store.js');
  const data = 'a'.repeat(1024 * 1024) + 'Rest';
  assert.equal(await module.storePut('Audio/a.mp3', new Blob([data])), true);
  assert.deepEqual(calls.map((c) => [c.method, c.name, c.truncate]), [['OfflineStore.append', 'Audio/a.mp3', true], ['OfflineStore.append', 'Audio/a.mp3', false]]);
  assert.equal(calls.map((c) => text(c.data)).join(''), data);
});

test('storePut legt auch eine leere Datei an und räumt nach einem Fehler auf', async (t) => {
  const { module, calls } = await setup(t, 'store.js');
  assert.equal(await module.storePut('leer', new Blob([])), true);
  assert.deepEqual(calls, [{ method: 'OfflineStore.append', name: 'leer', data: '', truncate: true }]);
  const full = await setup(t, 'store.js', { respond: (_, method) => { if (method === 'append') throw new Error('voll'); } });
  assert.equal(await full.module.storePut('a', new Blob(['x'])), false);
  assert.equal(full.calls.at(-1).method, 'OfflineStore.remove');
});

test('storeGet liest die Datei als Datenstrom, mit dem gewünschten Typ', async (t) => {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    return new Response(new Uint8Array([0, 255, 7]));
  };
  const respond = () => ({ granted: true, path: '/storage/emulated/0/MX Audio' });
  const { module } = await setup(t, 'store.js', { respond, globals: { fetch } });
  const blob = await module.storeGet('Audio/a#1.flac', 'audio/flac');
  assert.equal(blob.type, 'audio/flac');
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0, 255, 7]);
  // Leerzeichen und Raute gehören zum Pfad
  assert.deepEqual(asked, ['http://localhost/_capacitor_file_/storage/emulated/0/MX%20Audio/Audio/a%231.flac']);
});

test('storeGet ohne Zugriff, ohne Datei oder bei einem Fehler: null', async (t) => {
  let granted = false;
  let answer = () => new Response('x');
  const respond = () => ({ granted, path: '/s/MX Audio' });
  const { module } = await setup(t, 'store.js', { respond, globals: { fetch: async () => answer() } });
  assert.equal(await module.storeGet('Audio/a.mp3', 'audio/mpeg'), null);
  granted = true;
  assert.equal((await module.storeGet('Audio/a.mp3', 'audio/mpeg')).size, 1);
  answer = () => new Response('', { status: 404 });
  assert.equal(await module.storeGet('Audio/a.mp3', 'audio/mpeg'), null);
  answer = () => { throw new TypeError('Failed to fetch'); };
  assert.equal(await module.storeGet('Audio/a.mp3', 'audio/mpeg'), null);
});

test('Bild in der App: Galerie und Teilen-Menü bekommen nur den Inhalt', async (t) => {
  const { module, calls } = await setup(t, 'shareImage.js');
  const blob = new Blob(['Bild'], { type: 'image/png' });
  await module.saveImage(blob, 'a.png');
  await module.shareImage(blob, 'a.png', 'Titel');
  assert.deepEqual(calls.map(({ data, ...call }) => ({ ...call, data: text(data) })), [
    { method: 'ShareImage.save', name: 'a.png', data: 'Bild' },
    { method: 'ShareImage.share', name: 'a.png', title: 'Titel', data: 'Bild' },
  ]);
});

test('Bild im Browser: Download-Link oder Teilen des Browsers, nichts über die Brücke', async (t) => {
  const link = { clicks: 0, click() { this.clicks++; }, remove() { this.removed = true; } };
  const shared = [];
  const navigator = { canShare: ({ files }) => files[0].type === 'image/png', share: async (what) => shared.push(what) };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { module, calls } = await setup(t, 'shareImage.js', {
    isNative: false,
    globals: { navigator, document: { createElement: () => link, body: { append() {} } } },
  });
  const blob = new Blob(['Bild'], { type: 'image/png' });
  await module.saveImage(blob, 'a.png');
  assert.equal(link.download, 'a.png');
  assert.match(link.href, /^blob:/);
  assert.deepEqual([link.clicks, link.removed], [1, true]);
  t.mock.timers.tick(4000);
  assert.equal(module.canShareImages(), true);
  await module.shareImage(blob, 'a.png', 'Titel');
  assert.equal(shared[0].title, 'Titel');
  assert.equal(shared[0].files[0].name, 'a.png');
  assert.equal(calls.length, 0);
});

test('Link teilen: in der App das Teilen-Menü, sonst die Zwischenablage, gesperrt heißt failed', async (t) => {
  const app = await setup(t, 'shareImage.js');
  assert.equal(await app.module.shareUrl('https://x.example/l/a', 'Titel'), 'shared');
  assert.deepEqual(app.calls, [{ method: 'ShareImage.shareUrl', url: 'https://x.example/l/a', title: 'Titel' }]);
});

test('Link teilen am PC: kopiert, oder failed ohne Zwischenablage', async (t) => {
  const copied = [];
  const navigator = { clipboard: { writeText: async (text) => copied.push(text) } };
  const { module, calls } = await setup(t, 'shareImage.js', { isNative: false, globals: { navigator } });
  assert.equal(await module.shareUrl('https://x.example/l/a', 'Titel'), 'copied');
  assert.deepEqual(copied, ['https://x.example/l/a']);
  delete navigator.clipboard;
  assert.equal(await module.shareUrl('https://x.example/l/a', 'Titel'), 'failed');
  assert.equal(calls.length, 0);
});

// android.js hört auf die Seite; mehr als das braucht der Test nicht
const page = () => ({ document: { hidden: false, addEventListener() {} } });
const metadata = (calls) => calls.filter((c) => c.method === 'MediaSession.setMetadata');

test('Schneller Titelwechsel: Das spät geladene alte Cover geht nicht mehr hinüber', async (t) => {
  const waiting = {};
  const fetch = (url) => new Promise((resolve) => { waiting[url] = () => resolve(new Response(url)); });
  const { module, calls } = await setup(t, 'android.js', { globals: { ...page(), fetch } });
  module.setTrack({ name: 'Eins', artist: 'A' }, 'http://jf/eins');
  module.setTrack({ name: 'Zwei', artist: 'B' }, 'http://jf/zwei');
  waiting['http://jf/zwei']();
  for (let i = 0; i < 5; i++) await setImmediate();
  waiting['http://jf/eins']();
  for (let i = 0; i < 5; i++) await setImmediate();
  assert.deepEqual(metadata(calls).map((c) => [c.title, c.artwork[0] ? text(c.artwork[0].src.split(',')[1]) : null]), [
    ['Eins', null],
    ['Zwei', null],
    ['Zwei', 'http://jf/zwei'],
  ]);
});

test('Ohne Cover geht nur der Text hinüber, mit der Dauer fürs Auto', async (t) => {
  const { module, calls } = await setup(t, 'android.js', { globals: page() });
  module.setTrack({ name: 'Eins', artist: 'A', mainArtist: 'M', album: 'P', durationMs: 1234.6 }, null);
  await setImmediate();
  assert.deepEqual(metadata(calls), [{ method: 'MediaSession.setMetadata', title: 'Eins', artist: 'M', album: 'P', durationMs: 1235, artwork: [] }]);
});
