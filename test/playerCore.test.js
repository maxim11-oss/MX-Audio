// Wiedergabekern (web/src/player/*): Abläufe, die nur im Zusammenspiel mit dem Audio-Element schiefgingen
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';
import { clockPosition, followClock } from '../web/src/player/progress.js';
import { inOrder } from '../web/src/devicesClaim.js';
import { preloadFailed } from '../web/src/gapless.js';

const ref = (current) => ({ current });
const none = () => {};
const track = (id, more) => ({ id, name: id, durationMs: 200000, qid: `${id}-${Math.random()}`, ...more });
function deck(more) {
  return { calls: [], dataset: {}, paused: true, ended: false, error: null, currentTime: 0, duration: 200, readyState: 4, src: null, play() { this.calls.push('play'); this.paused = false; return Promise.resolve(); }, pause() { this.calls.push('pause'); this.paused = true; }, load: none, getAttribute() { return this.src; }, removeAttribute() { this.src = null; }, ...more };
}
const effects = (run) => {
  globalThis.__effects = [];
  run();
  return globalThis.__effects.splice(0);
};

const loadHook = await loadWith('player/useTrackLoad.js', {
  'api.js': 'export const streamUrl = (id) => `/audio/${id}`;',
  'offline.js': 'export const isDownloaded = () => false; export const localAudio = async () => null;',
  'toast.js': 'export const noticeAction = () => {};',
  'spotify.js': 'export const pause = () => {};',
});
const transport = await loadWith('player/useTransport.js', {
  'api.js': 'export const streamUrl = (id) => `/audio/${id}`; export const freshStreamUrl = streamUrl;',
  'devices.js': 'export const claimStand = () => false;',
  'toast.js': 'export const notice = () => {};',
  'spotify.js': 'export const pause = () => {};',
  'youtube.js': 'export const pause = () => {}; export const play = pause; export const seek = pause;',
});
const chain = await loadWith('player/useAudioChain.js', {
  'api.js': 'export const isNative = false; export const streamUrl = (id) => `/audio/${id}`;',
  'offline.js': 'export const isDownloaded = () => false; export const localAudio = async () => null;',
  'startGate.js': 'export const afterFirstScreenIn = () => {};',
  'spotify.js': 'export const setVolume = () => {};',
  'youtube.js': 'export const setVolume = () => {};',
  'useTrackLoad.js': 'export const blockedHint = () => {};',
  'audioConfig.js': 'export const EQ_BANDS = [], EQ_Q = 1, PRELOAD_SECONDS = 20, eqHeadroom = () => 1, limiterCurve = () => [], fadeCurve = () => [], rampTo = () => {};',
});

function refs(more) {
  return {
    audioRef: ref(deck()), handoff: ref(null), sp: ref({ uri: null }), vid: ref({ owns: false, trackId: null }), startWanted: ref(false), srcTurn: ref(0),
    trouble: ref({ wants: false, tries: 0, run: null }), positionRef: ref(0), saved: null, restoring: ref(false), restored: ref(null), pendingLoad: ref(null),
    reported: ref(null), pauseTimer: ref(0), fading: ref(null), contextRef: ref(null), trackRef: ref(null), listen: ref(null), remote: ref({}), ...more,
  };
}
const setters = { setError: none, setDuration: none, setPlaying: none, setPosition: none, setJumps: none, report: none, startSpotify: none, stopFading: none, goOn: none };

test('lückenloser Wechsel: der neue Titel beginnt sofort bei 0 statt an der letzten Stelle des alten', () => {
  const R = refs({ handoff: ref('b'), positionRef: ref(199.8) });
  const shown = [];
  effects(() => loadHook.useTrackLoad(R, { ...setters, track: track('b'), setPosition: (at) => shown.push(at) })).forEach((run) => run());
  assert.equal(R.positionRef.current, 0);
  assert.deepEqual(shown, [0]);
});

test('Musikvideo zu Ende, der nächste Titel hat keins: die Datei spielt', () => {
  const R = refs({ vid: ref({ owns: true, trackId: 'a' }) });
  effects(() => loadHook.useTrackLoad(R, { ...setters, track: track('b') })).forEach((run) => run());
  assert.deepEqual(R.audioRef.current.calls, ['play']);
  const same = refs({ vid: ref({ owns: true, trackId: 'b' }) });
  effects(() => loadHook.useTrackLoad(same, { ...setters, track: track('b') })).forEach((run) => run());
  assert.deepEqual(same.audioRef.current.calls, [], 'das eigene Video behält die Wiedergabe');
});

test('derselbe Titel zweimal hintereinander: „Weiter“ und Titelende spielen ihn von vorn', () => {
  const queue = [track('a'), track('a'), track('b')];
  const R = refs({ trackRef: ref(queue[0]), reported: ref(queue[0]) });
  R.audioRef.current.currentTime = 90;
  const moves = [];
  const reports = [];
  const p = { ...setters, track: queue[0], queue, index: 0, repeat: 'off', setIndex: (i) => moves.push(i), report: (event, item, paused, finished) => reports.push([event, Boolean(finished)]) };
  transport.useTransport(R, p).next(true);
  assert.deepEqual(moves, [1]);
  assert.equal(R.audioRef.current.currentTime, 0);
  assert.deepEqual(R.audioRef.current.calls, ['play']);
  assert.deepEqual(reports, [['stop', true], ['start', false]]);
  // Ein anderer Titel kommt weiter über den Titelwechsel
  transport.useTransport(R, { ...p, index: 1 }).next();
  assert.deepEqual(moves, [1, 2]);
  assert.equal(R.audioRef.current.calls.length, 1);
});

test('derselbe Titel an anderer Stelle in der Warteschlange angetippt: von vorn', async () => {
  const { useQueueActions } = await loadWith('player/useQueue.js', {
    'api.js': 'export const jf = async () => ({});',
    'devices.js': 'export const afterLook = () => {}, lookFirst = afterLook, playOnTarget = afterLook, queueOnTarget = afterLook;',
    'toast.js': 'export const noticeAction = () => {};',
    'prefetchHeads.js': 'export const prefetchHeads = () => {};',
  });
  const queue = [track('a'), track('b'), track('a')];
  let state = { queue, index: 0 };
  const again = [];
  const { jumpTo } = useQueueActions({ trackRef: ref(queue[0]) }, { queue, index: 0, orderRef: ref(queue), setState: (change) => (state = change(state)), restart: (item) => again.push(item) });
  jumpTo(0);
  assert.deepEqual([state.index, again.length], [0, 0]);
  jumpTo(1);
  assert.deepEqual([state.index, again.length], [1, 0]);
  state = { queue, index: 0 };
  jumpTo(2);
  assert.deepEqual([state.index, again], [2, [queue[2]]]);
});

test('Anhalten während einer Störung (Schlummern, Abgabe an ein anderes Gerät) sagt den nächsten Versuch ab', () => {
  let ran = false;
  const shown = [];
  const R = refs({ trackRef: ref(track('a')), trouble: ref({ wants: true, run: () => (ran = true), timer: setTimeout(() => (ran = true), 5) }) });
  transport.useTransport(R, { ...setters, track: track('a'), queue: [], index: 0, setPlaying: (on) => shown.push(on) }).pauseNow();
  assert.equal(R.trouble.current.run, null);
  assert.equal(R.trouble.current.wants, false);
  assert.deepEqual(shown, [false]);
  return new Promise((resolve) => setTimeout(resolve, 20)).then(() => assert.equal(ran, false));
});

test('gescheitertes Vorladen: keine Übergabe an ein stummes Deck', () => {
  assert.equal(preloadFailed({ dataset: { track: 'b' }, error: { code: 4 } }, 'b'), true);
  assert.equal(preloadFailed({ dataset: { track: 'x' }, error: { code: 4 } }, 'b'), false);
  assert.equal(preloadFailed({ dataset: { track: 'b' }, error: null }, 'b'), false);
  const run = (error) => {
    const queue = [track('a'), track('b')];
    const old = deck({ paused: false, currentTime: 199.95 });
    const spare = deck({ error, readyState: error ? 0 : 4 });
    spare.dataset.track = 'b';
    const moves = [];
    const R = refs({ audioRef: ref(old), fadeTimer: ref(0), deckLevels: ref(new Map()), playStamp: ref(0), startLead: ref(0.06) });
    const p = { playing: true, track: queue[0], index: 0, queue, repeat: 'off', sleep: null, crossfade: 0, fadeDecks: none, videoActive: false, normalize: false, shuffle: false, spareDeck: () => spare, emptyDeck: none, report: none, setIndex: (i) => moves.push(i), setPlaying: none, setError: none };
    const stops = effects(() => chain.useGapless(R, p)).map((effect) => effect());
    stops.forEach((stop) => stop?.());
    clearTimeout(R.fadeTimer.current);
    return { moves, current: R.audioRef.current === spare };
  };
  assert.deepEqual(run(null), { moves: [1], current: true });
  assert.deepEqual(run({ code: 4 }), { moves: [], current: false });
});

test('mehrere Befehle zugleich: jeder sieht den Stand nach dem vorigen', async () => {
  // Wie beim Player: Die Stelle, mit der „Weiter“ rechnet, ist die zuletzt gezeichnete
  let index = 0;
  let drawn = 0;
  await inOrder(['next', 'next', 'next'], () => (index = drawn + 1), async () => (drawn = index));
  assert.equal(index, 3);
});

test('Stelle eines anderen Geräts: Pause zählt beim Fortsetzen nicht mit', () => {
  const at = (more) => ({ track: { id: 'a' }, playing: true, position: 50, ...more });
  let clock = followClock(null, at(), 0);
  assert.equal(clockPosition(clock, 2000), 52);
  assert.equal(followClock(clock, at(), 2000), clock, 'gleicher Stand, gleiche Uhr');
  // Pause vorgegriffen, die gemeldete Stelle ist noch die alte: Die Anzeige springt nicht zurück
  clock = followClock(clock, at({ playing: false }), 2000);
  assert.equal(clockPosition(clock, 60000), 52);
  // Eine Minute später weiter
  clock = followClock(clock, at(), 62000);
  assert.equal(clockPosition(clock, 63000), 53);
  // Neue Meldung und Titelwechsel gelten sofort
  assert.equal(clockPosition(followClock(clock, at({ position: 80 }), 63000), 63000), 80);
  assert.equal(clockPosition(followClock(clock, at({ track: { id: 'b' } }), 63000), 63000), 50);
});

test('Jam: der alte Long-Poll endet mit 404, die neue Jam bekommt trotzdem ihre Neuigkeiten', async () => {
  const asked = [];
  globalThis.__jam = {
    wait: (path) => new Promise((resolve, reject) => asked.push({ path, resolve, reject })),
    act: async (path) => ({ jam: { id: path.split('/')[2], version: 1, host: { name: 'x' } } }),
  };
  globalThis.localStorage = { getItem: () => null, setItem: none, removeItem: none };
  const jam = await loadWith('jam.js', {
    'social.js': 'export const socialAct = (p) => globalThis.__jam.act(p), socialRequest = (p) => globalThis.__jam.wait(p), socialQuiet = async () => null, socialErrorText = () => "";',
    'toast.js': 'export const notice = () => {};',
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
  await jam.joinJam('a');
  await jam.joinJam('b');
  asked[0].reject(Object.assign(new Error('weg'), { status: 404 }));
  await tick();
  assert.deepEqual(asked.map((a) => a.path), ['/jams/a/wait?v=1', '/jams/b/wait?v=1']);
  assert.equal(jam.jamState().jam.id, 'b');
  jam.resetJam();
});

test('Downloads: Während des Abgleichs entfernt, holt der Abgleich die Sammlung nicht zurück', async (t) => {
  const saved = new Map([['musikapp.offlineSettings', JSON.stringify({ auto: false, wifiOnly: false })]]);
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  globalThis.window = new EventTarget();
  let answer;
  globalThis.__jf = async () => ({ Items: [] });
  const offline = await loadWith('offline.js', {
    'api.js': 'export const isNative = true, jf = (...a) => globalThis.__jf(...a), cover = () => null, jfRemembered = () => undefined, pingJellyfin = async () => true, pixels = (n) => n, reachability = () => true, setReachable = () => {}, whenTroubled = () => {};',
    'player.jsx': 'export const toTrack = (item) => ({ id: item.Id });',
    'store.js': 'export const storeAvailable = false, storeGet = async () => null, storeGetText = storeGet, storeList = storeGet, storePut = storeGet, storePutText = storeGet, storeRemove = storeGet, storeRequestAccess = storeGet, storeStatus = storeGet, storeWipe = storeGet;',
    'files.js': 'export const jellyfinSession = () => null;',
    'pins.js': 'export const readPins = () => [];',
  });
  await offline.downloadSet({ type: 'playlist', id: 'p', name: 'RAP' });
  assert.equal(offline.setState('playlist', 'p').state, 'done');
  const asked = new Promise((resolve) => {
    globalThis.__jf = () => new Promise((done) => {
      answer = done;
      resolve();
    });
  });
  // Stößt den Abgleich nach einer halben Sekunde an
  t.mock.timers.enable({ apis: ['setTimeout'] });
  offline.setOfflineSetting('auto', false);
  t.mock.timers.tick(500);
  await asked;
  await offline.removeSet('playlist', 'p');
  answer({ Items: [] });
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(offline.setState('playlist', 'p').state, 'none');
  delete globalThis.window;
});
