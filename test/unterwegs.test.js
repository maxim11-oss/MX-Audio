// Unterwegs (web/src/unterwegs/*): Qualität im Mobilnetz, Weiterspielen nach einem Funkloch, Start ohne Server
// Aufruf: node --test test/unterwegs.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';
import { MOBILE_DEFAULT, convertTo, fileFacts, mobileChoice, originalAllowed } from '../web/src/unterwegs/quality.js';

const ref = (current) => ({ current });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const item = (stream, ticks = 2400000000) => ({ MediaSources: [{ RunTimeTicks: ticks, MediaStreams: [{ Type: 'Audio', ...stream }] }] });

// ── Qualität ──
test('fileFacts liest Bitrate, verlustfrei und Länge', () => {
  assert.deepEqual(fileFacts(item({ Codec: 'flac', BitRate: 1000000 })), { kbps: 1000, lossless: true, seconds: 240 });
  assert.deepEqual(fileFacts(item({ Codec: 'mp3', BitRate: 192000 })), { kbps: 192, lossless: false, seconds: 240 });
  assert.equal(fileFacts(item({ Codec: 'pcm_s16le' })).lossless, true);
  for (const empty of [null, {}, { MediaSources: [] }]) assert.deepEqual(fileFacts(empty), { kbps: null, lossless: false, seconds: 0 });
});

test('PC, WLAN und die Einstellung „Original“ spielen immer die Originaldatei', () => {
  const flac = { kbps: 1000, lossless: true };
  for (const state of [{ phone: false, network: 'mobile', setting: 192 }, { phone: true, network: 'wifi', setting: 128 }, { phone: true, network: 'mobile', setting: 'original' }]) {
    assert.equal(originalAllowed(state), true);
    assert.equal(convertTo({ ...state, facts: flac }), null);
  }
});

test('Mobilfunk wandelt FLAC um, ein unbekanntes Netz und eine unbekannte Datei auch', () => {
  for (const network of ['mobile', 'unknown', 'none', undefined]) {
    for (const facts of [{ kbps: 1000 }, { kbps: null }, null]) assert.equal(convertTo({ phone: true, network, setting: 128, facts }), 128, `${network} ${JSON.stringify(facts)}`);
  }
  assert.equal(convertTo({ phone: true, network: 'mobile', setting: 'kaputt', facts: { kbps: 320 } }), MOBILE_DEFAULT);
});

test('eine Datei, die schon klein genug ist, wird nicht umgewandelt', () => {
  const at = (kbps, setting) => convertTo({ phone: true, network: 'mobile', setting, facts: { kbps } });
  assert.equal(at(128, 192), null);
  assert.equal(at(192, 192), null);
  assert.equal(at(205, 192), null, 'knapp darüber lohnt nicht');
  assert.equal(at(256, 192), 192);
  assert.equal(at(256, 256), null);
});

test('mobileChoice nimmt nur, was zur Auswahl steht', () => {
  for (const choice of ['original', 256, 192, 128]) assert.equal(mobileChoice(choice), choice);
  for (const wrong of [null, '192', 320, 'x']) assert.equal(mobileChoice(wrong), MOBILE_DEFAULT);
});

// ── Quelle eines Titels ──
async function streams(t, { phone = true, network = 'mobile', setting = null, kbps = 1000 } = {}) {
  const saved = new Map(setting === null ? [] : [['musikapp.mobileQuality', JSON.stringify(setting)]]);
  const state = (globalThis.__unterwegs = { phone, network, made: [] });
  globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
  globalThis.window = Object.assign(new EventTarget(), { fetch: () => {} });
  t.after(() => ['__unterwegs', 'localStorage', 'window'].forEach((name) => delete globalThis[name]));
  state.item = item({ Codec: 'flac', BitRate: kbps * 1000 });
  const module = await loadWith('unterwegs/stream.js', {
    'api.js': `export const isNative = ${phone};
      export const streamUrl = (id) => 'http://test/Audio/' + id + '/stream?static=true&api_key=t';
      export const freshStreamUrl = (id) => streamUrl(id) + '&fresh=1';
      export const jfRemembered = async () => undefined;
      export const jf = async () => globalThis.__unterwegs.item;`,
    'network.js': `export const networkKind = () => globalThis.__unterwegs.network; export const networkReady = async () => {}; export const pretendMobile = () => false;`,
    'convertedSource.js': `export const convertSupported = () => true;
      export const createConvertedSource = (options) => {
        const source = { ...options, src: 'blob:' + globalThis.__unterwegs.made.length, closed: false, close() { source.closed = true; }, failed: () => null };
        globalThis.__unterwegs.made.push(source);
        return source;
      };`,
  });
  return { ...module, state };
}
const deck = (src = '', more) => ({ src, getAttribute() { return this.src; }, buffered: { length: 0 }, duration: 240, ...more });
const song = (id) => ({ id, durationMs: 240000 });

test('PC und „Original“ bekommen die Adresse sofort, ohne Umweg', async (t) => {
  const pc = await streams(t, { phone: false });
  assert.equal(pc.sourceFor(song('a'), deck()), 'http://test/Audio/a/stream?static=true&api_key=t');
  const original = await streams(t, { setting: 'original' });
  assert.match(original.sourceFor(song('a'), deck(), { fresh: true }), /static=true.*fresh=1/);
});

test('im Mobilnetz: umgewandelt ab jeder Stelle, jede Anfrage mit eigener Kennung, Anzeige ehrlich', async (t) => {
  const { sourceFor, state, mobileLine, localCopyIn } = await streams(t);
  const d = deck();
  d.src = await sourceFor(song('a'), d, { at: 30 });
  assert.equal(d.src, 'blob:0');
  assert.equal(localCopyIn(d), false, 'keine heruntergeladene Kopie');
  const [first, again] = [state.made[0].urlFrom(0), state.made[0].urlFrom(29.75)].map((url) => new URL(url));
  assert.equal(first.pathname, '/Audio/a/stream.mp3');
  assert.equal(first.searchParams.get('static'), 'false');
  assert.equal(first.searchParams.get('audioBitRate'), '192000');
  assert.equal(first.searchParams.get('startTimeTicks'), null);
  assert.equal(again.searchParams.get('startTimeTicks'), '297500000');
  assert.notEqual(first.searchParams.get('playSessionId'), again.searchParams.get('playSessionId'));
  assert.equal(mobileLine('a'), 'Fürs Mobilnetz · MP3 · 192 kbit/s');
  state.network = 'wifi';
  assert.match(await sourceFor(song('a'), d), /static=true/);
  assert.equal(mobileLine('a'), null);
  assert.equal(state.made[0].closed, true, 'die alte Quelle lädt nicht weiter');
});

test('eine überholte Antwort schließt die neuere Quelle nicht', async (t) => {
  const { sourceFor, state } = await streams(t);
  const d = deck();
  let late = false;
  sourceFor(song('a'), d).then(() => (late = true));
  await sourceFor(song('b'), d);
  await settle();
  assert.equal(late, false);
  assert.deepEqual(state.made.map((source) => source.closed), [false]);
});

test('Wechsel ins Mobilnetz: nur eine noch ladende große Originaldatei muss umgewandelt werden', async (t) => {
  const { mustConvert, state } = await streams(t);
  const original = 'http://test/Audio/a/stream?static=true';
  assert.equal(await mustConvert(song('a'), deck(original)), true);
  assert.equal(await mustConvert(song('a'), deck('blob:x')), false, 'heruntergeladen');
  assert.equal(await mustConvert(song('a'), deck(original, { buffered: { length: 1, end: () => 240 } })), false, 'schon ganz geladen');
  state.network = 'wifi';
  assert.equal(await mustConvert(song('a'), deck(original)), false);
});

// ── Funkloch ──
async function trouble(t, { heard, reachable = false, wants = true, downloaded = ['b'] }) {
  const state = (globalThis.__unterwegs = { reachable, downloaded, checks: 0 });
  globalThis.window = new EventTarget();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.mock.method(console, 'warn', () => {});
  t.after(() => ['__unterwegs', 'window'].forEach((name) => delete globalThis[name]));
  const { useTrouble } = await loadWith('player/useTrouble.js', {
    'api.js': 'export const freshStreamUrl = (id) => id; export const reachability = () => globalThis.__unterwegs.reachable;',
    'offline.js': 'export const isDownloaded = (id) => globalThis.__unterwegs.downloaded.includes(id); export const dropBroken = () => {}; export const checkServer = () => { globalThis.__unterwegs.checks++; };',
    'toast.js': 'export const notice = () => {};',
    'unterwegs/stream.js': 'export const convertedIn = () => null; export const localCopyIn = () => false;',
  });
  const queue = [song('a'), song('b')];
  const calls = [];
  const audio = { getAttribute: () => 'http://test/a', buffered: { length: 0 }, pause: () => calls.push('pause') };
  const R = {
    audioRef: ref(audio), vid: ref({ owns: false }), srcTurn: ref(0), troubledRef: ref(null), trackRef: ref(queue[0]), contextRef: ref(null),
    trouble: ref({ wants, tries: 0, last: null, skips: 0, run: null }), listen: ref({ id: 'a', listened: { seconds: heard } }), positionRef: ref(heard),
  };
  const { troubled } = useTrouble(R, {
    playing: false, setPlaying: () => {}, setError: () => {}, queue, index: 0, repeat: 'off', next: () => calls.push('next'),
    setIndex: (at) => calls.push(`setIndex ${at}`), reload: (id) => calls.push(`reload ${id}`),
  });
  globalThis.__effects = [];
  return { troubled, calls, state, R };
}

test('Funkloch mitten im Titel: weiter an derselben Stelle versuchen, nicht still zum nächsten Heruntergeladenen', async (t) => {
  const { troubled, calls, state } = await trouble(t, { heard: 90 });
  // Zehn Anläufe: weit über die frühere Minute hinaus
  for (let i = 0; i < 10; i++) {
    await troubled(2);
    t.mock.timers.tick(30000);
  }
  assert.deepEqual(calls, Array(10).fill('reload a'));
  assert.equal(state.checks, 10, 'schaut auch im Hintergrund nach dem Server');
});

test('beginnt ein Titel ohne Netz gar nicht erst, springt der Player wie bisher zum nächsten Heruntergeladenen', async (t) => {
  const { troubled, calls } = await trouble(t, { heard: 0 });
  await troubled(2);
  t.mock.timers.tick(1000);
  assert.deepEqual(calls, ['setIndex 1']);
});

test('Pause im Funkloch bleibt Pause', async (t) => {
  const { troubled, calls, R } = await trouble(t, { heard: 90 });
  await troubled(2);
  R.trouble.current.wants = false;
  t.mock.timers.tick(60000);
  assert.deepEqual(calls, []);
});

// ── Meldungen an Jellyfin ──
async function reporting(t) {
  const saved = new Map();
  const state = (globalThis.__unterwegs = { reachable: true, sent: [], fail: false });
  globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
  t.after(() => ['__unterwegs', 'localStorage'].forEach((name) => delete globalThis[name]));
  const { useReporting } = await loadWith('player/useReporting.js', {
    'taste.js': 'export const isQuiet = () => false; export const noteEnd = () => {};',
    'api.js': `export const isNative = true; export const reachability = () => globalThis.__unterwegs.reachable;
      export const api = async (path, { body }) => {
        if (globalThis.__unterwegs.fail) throw Object.assign(new Error('weg'), { status: 0 });
        globalThis.__unterwegs.sent.push(path.split('/').at(-1));
      };`,
    'heardPlays.js': 'export const announceHeard = () => {};',
  });
  const audio = { currentTime: 0 };
  const R = { audioRef: ref(audio), vid: ref({}), reported: ref(null), listen: ref(null), keepListen: ref(null), pendingStop: ref(null), pauseTimer: ref(0) };
  const { report } = useReporting(R);
  globalThis.__effects = [];
  const later = () => JSON.parse(saved.get('musikapp.laterReports') || '[]');
  // Vier Minuten wirklich gehört
  const play = () => {
    for (let at = 0; at <= 240; at++) R.listen.current.listened.tick(at);
    audio.currentTime = 240;
  };
  return { report, state, later, play };
}

test('Anfang mit Netz, Ende im Funkloch: nachgemeldet wird nur das Ende, der Titel zählt einmal', async (t) => {
  const { report, state, later, play } = await reporting(t);
  await report('start', song('a'));
  state.reachable = false;
  play();
  report('stop', song('a'), false, true);
  assert.deepEqual(state.sent, ['start']);
  assert.equal(later().length, 1);
  assert.equal(later()[0].started, true);
});

test('Ende geht unterwegs verloren, obwohl der Server als erreichbar gilt: auch dann kein zweiter Anfang', async (t) => {
  const { report, state, later, play } = await reporting(t);
  await report('start', song('a'));
  state.fail = true;
  play();
  await report('stop', song('a'), false, true);
  assert.equal(later()[0].started, true);
});

test('ganz im Funkloch gehört: Anfang und Ende stehen noch aus', async (t) => {
  const { report, state, later, play } = await reporting(t);
  state.reachable = false;
  report('start', song('a'));
  play();
  report('stop', song('a'), false, true);
  assert.equal(later()[0].started, undefined);
});

test('Anfang im Funkloch, Ende mit Netz: Der fehlende Anfang kommt vor dem Ende', async (t) => {
  const { report, state, later, play } = await reporting(t);
  state.reachable = false;
  report('start', song('a'));
  state.reachable = true;
  play();
  await report('stop', song('a'), false, true);
  assert.deepEqual(state.sent, ['start', 'stop']);
  assert.deepEqual(later(), []);
});

// ── Start ohne Server ──
test('Start ohne Server öffnet Heruntergeladenes und geht von selbst zurück, aber nie gegen die Hand', async (t) => {
  globalThis.localStorage = { getItem: () => null };
  t.after(() => delete globalThis.localStorage);
  const { startStep } = await loadWith('unterwegs/useOfflineStart.js', {
    'api.js': 'export const reachability = () => null;',
    'offline.js': 'export const offlineAvailable = true; export const usage = () => ({ count: 0 });',
  });
  const base = { reachable: false, gone: false, downloads: 5, touched: false, level: null, opened: false };
  assert.equal(startStep(base), 'open');
  assert.equal(startStep({ ...base, reachable: null }), 'stay', 'erst nachsehen');
  assert.equal(startStep({ ...base, reachable: null, gone: true }), 'open', 'zuletzt schon weg: gleich');
  assert.equal(startStep({ ...base, reachable: true, gone: true }), 'stay');
  assert.equal(startStep({ ...base, downloads: 0 }), 'stay', 'nichts heruntergeladen');
  assert.equal(startStep({ ...base, touched: true }), 'stay');
  assert.equal(startStep({ ...base, level: 'album' }), 'stay');
  const shown = { ...base, opened: true, level: 'downloads' };
  assert.equal(startStep(shown), 'stay');
  assert.equal(startStep({ ...shown, reachable: true }), 'back');
  assert.equal(startStep({ ...shown, reachable: true, touched: true }), 'stay');
  assert.equal(startStep({ ...shown, reachable: true, level: 'album' }), 'stay');
});
