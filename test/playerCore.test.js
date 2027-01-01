// Wiedergabekern (web/src/player/*): Abläufe, die nur im Zusammenspiel mit dem Audio-Element schiefgingen
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';
import { clockPosition, followClock } from '../web/src/player/progress.js';
import { inOrder } from '../web/src/devicesClaim.js';
import { preloadFailed } from '../web/src/gapless.js';
import { sameTrackAgain } from '../web/src/queueEntries.js';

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

// Was der Player den Empfehlungen meldet (taste.js), landet hier
const noted = (globalThis.__noted = []);
const TASTE = `
export const noteNext = (item, heard) => globalThis.__noted.push(['weiter', item.id, heard]);
export const noteBack = (item) => globalThis.__noted.push(['zurück', item.id]);
export const noteEnd = (item, end) => globalThis.__noted.push(['ende', item.id, end]);
export const isQuiet = () => Boolean(globalThis.__quiet);
export const gentle = (items) => items;`;

const loadHook = await loadWith('player/useTrackLoad.js', {
  'api.js': 'export const streamUrl = (id) => `/audio/${id}`;',
  'offline.js': 'export const isDownloaded = () => false; export const localAudio = async () => null;',
  'toast.js': 'export const noticeAction = () => {};',
  'spotify.js': 'export const pause = () => {};',
  'unterwegs/stream.js': 'export const sourceFor = (track) => `/audio/${track.id}`; export const onPhone = () => false; export const playsLocal = () => {};',
});
const transport = await loadWith('player/useTransport.js', {
  'api.js': 'export const streamUrl = (id) => `/audio/${id}`; export const freshStreamUrl = streamUrl; export const reachability = () => true;',
  'offline.js': 'export const isDownloaded = () => false; export const localAudio = async () => null;',
  'devices.js': 'export const claimStand = () => false;',
  'toast.js': 'export const notice = () => {};',
  'spotify.js': 'export const pause = () => {};',
  'youtube.js': 'export const pause = () => {}; export const play = pause; export const seek = pause;',
  'unterwegs/stream.js': 'export const sourceFor = (track) => `/audio/${track.id}`; export const onPhone = () => false; export const playsLocal = () => {};',
  'taste.js': TASTE,
});
const reporting = await loadWith('player/useReporting.js', {
  'api.js': 'export const api = async () => ({}); export const isNative = false; export const reachability = () => true;',
  'heardPlays.js': 'export const announceHeard = () => {};',
  'taste.js': TASTE,
});
const chain = await loadWith('player/useAudioChain.js', {
  'api.js': 'export const isNative = false; export const streamUrl = (id) => `/audio/${id}`; export const freshStreamUrl = streamUrl;',
  'offline.js': 'export const isDownloaded = () => false; export const localAudio = async () => null;',
  'startGate.js': 'export const afterFirstScreenIn = () => {};',
  'spotify.js': 'export const setVolume = () => {};',
  'youtube.js': 'export const setVolume = () => {};',
  'useTrackLoad.js': 'export const blockedHint = () => {};',
  'unterwegs/stream.js': 'export const sourceFor = (track) => `/audio/${track.id}`; export const onPhone = () => false; export const playsLocal = () => {};',
  'audioConfig.js': 'export const EQ_BANDS = [], EQ_Q = 1, PRELOAD_RETRY_MS = 5000, PRELOAD_SECONDS = 20, PRELOAD_PHONE_SECONDS = 60, eqHeadroom = () => 1, limiterCurve = () => [], fadeCurve = () => [], rampTo = () => {};',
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

test('derselbe Titel zweimal hintereinander: „Weiter“, Titelende und Antippen gehen zum nächsten Eintrag, der von vorn beginnt', async () => {
  const queue = [track('a'), track('a'), track('b')];
  const moves = [];
  const step = (index, auto) => {
    const R = refs({ trackRef: ref(queue[index]), reported: ref(queue[index]) });
    transport.useTransport(R, { ...setters, track: queue[index], live: ref({ queue, index }), repeat: 'off', setIndex: (i) => moves.push(i) }).next(auto);
  };
  step(0, true);
  step(0, false);
  step(1, false);
  assert.deepEqual(moves, [1, 1, 2]);
  // Daran erkennt der Player die neue Wiedergabe desselben Titels (useQueueState) und lädt ihn neu
  assert.equal(sameTrackAgain(queue[0], queue[1], queue), true);

  const { useQueueActions } = await loadWith('player/useQueue.js', {
    'api.js': 'export const api = async () => ({}); export const jf = async () => ({});',
    'devices.js': 'export const afterLook = () => {}, lookFirst = afterLook, playOnTarget = afterLook, queueOnTarget = afterLook;',
    'toast.js': 'export const noticeAction = () => {};',
    'prefetchHeads.js': 'export const prefetchHeads = () => {};',
    'taste.js': TASTE,
  });
  let state = { queue, index: 0 };
  const { jumpTo } = useQueueActions({ trackRef: ref(queue[0]) }, { queue, index: 0, orderRef: ref(queue), setState: (change) => (state = change(state)) });
  jumpTo(1);
  assert.equal(state.index, 1);
  jumpTo(9);
  assert.equal(state.index, 1);
});

test('Empfehlungen: nur ein Druck auf „Weiter“ meldet ein mögliches Überspringen', () => {
  const queue = [track('a'), track('b')];
  const run = (more = {}, { index = 0, at = queue[0] } = {}) => {
    noted.length = 0;
    const R = refs({ trackRef: ref(at), positionRef: ref(3), listen: ref({ id: at.id, listened: { seconds: 3 } }), ...more });
    return transport.useTransport(R, { ...setters, track: at, live: ref({ queue, index }), repeat: 'off', setIndex: none });
  };
  run().next();
  assert.deepEqual(noted, [['weiter', 'a', { listened: 3, position: 3, length: 200, trouble: false }]]);
  run().next(true);
  assert.deepEqual(noted, [], 'Titelende');
  run({ trouble: ref({ skips: 1 }) }).next();
  assert.equal(noted[0][2].trouble, true, 'eine Störung schaltet weiter');
  run({}, { index: 1 }).next();
  assert.deepEqual(noted, [], 'zweiter schneller Druck, der Titel dazwischen lief nie');
  run({}, { index: 1, at: queue[1] }).previous();
  assert.deepEqual(noted, [['zurück', 'a']]);
  run({}, { index: 1, at: queue[1] }).pauseNow();
  assert.deepEqual(noted, []);
});

test('Empfehlungen: das Ende meldet gehörte Zeit und ob der Titel in Jam oder privater Sitzung begann', () => {
  const R = refs({ keepListen: ref(null), pendingStop: ref(null) });
  const { report } = reporting.useReporting(R);
  const item = track('a');
  globalThis.__quiet = true;
  report('start', item);
  globalThis.__quiet = false;
  for (let at = 0; at <= 120; at++) R.listen.current.listened.tick(at);
  R.audioRef.current.currentTime = 120;
  noted.length = 0;
  report('progress', item);
  assert.deepEqual(noted, []);
  report('stop', item);
  assert.deepEqual(noted, [['ende', 'a', { played: 120, length: 200, counts: true, quiet: true }]]);
  report('start', item);
  noted.length = 0;
  report('stop', item, false, false, true);
  assert.deepEqual(noted, [], 'lange Pause: geht noch weiter');
});

test('Anhalten während einer Störung (Schlummern, Abgabe an ein anderes Gerät) sagt den nächsten Versuch ab', () => {
  let ran = false;
  const shown = [];
  const R = refs({ trackRef: ref(track('a')), trouble: ref({ wants: true, run: () => (ran = true), timer: setTimeout(() => (ran = true), 5) }) });
  transport.useTransport(R, { ...setters, track: track('a'), live: ref({ queue: [], index: 0 }), setPlaying: (on) => shown.push(on) }).pauseNow();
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
    'devices.js': 'export const deviceId = "hier";',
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
    'api.js': 'export const isNative = true, jf = (...a) => globalThis.__jf(...a), jfRecent = jf, cover = () => null, jfRemembered = () => undefined, pingJellyfin = async () => true, pixels = (n) => n, reachability = () => true, setReachable = () => {}, whenTroubled = () => {};',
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
