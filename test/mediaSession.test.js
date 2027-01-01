// Medientasten, Sperrbildschirm und Benachrichtigung (web/src/player/useMediaSession.js): Titel und Cover gehen nur bei
// einem neuen Titel hinaus, die Tasten rufen immer die neuesten Funktionen.
// Aufruf: node --test test/mediaSession.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';
import { REACT, runHook } from './hookRun.mjs';

const { useMediaSession } = await loadWith('player/useMediaSession.js', {
  react: REACT,
  // Der Import hier hält den nachgebauten Android-Teil im selben Paket (geladen wird er sonst erst auf Wunsch)
  'api.js': 'import "native/android.js"; export const isNative = true; export const cover = (id, size) => `${id}@${size}`;',
  'native/android.js': `
    export const setAutoPlayer = () => {};
    export const setTrack = (track, artwork) => globalThis.__android.tracks.push([track?.name, artwork]);
    export const setActions = (actions) => (globalThis.__android.actions = actions);
    export const setState = (state) => (globalThis.__android.state = state);`,
});

const arrive = () => new Promise((resolve) => setTimeout(resolve, 5));
const title = (name) => ({ name, artist: 'Künstler', album: 'Album', imageId: `bild-${name}` });

function start(t) {
  const keys = {};
  const session = { metadata: undefined, playbackState: undefined, setActionHandler: (name, run) => (keys[name] = run) };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaSession: session }, configurable: true });
  globalThis.MediaMetadata = class {
    constructor(data) {
      Object.assign(this, data);
    }
  };
  const android = (globalThis.__android = { tracks: [], actions: null, state: null });
  const calls = [];
  const fns = (version) => Object.fromEntries(['toggle', 'previous', 'next', 'seek'].map((name) => [name, () => calls.push(name + version)]));
  const R = {
    audioRef: { current: { paused: true, currentTime: 0, duration: 100 } },
    vid: { current: { owns: false } },
    positionRef: { current: 0 },
    remote: { current: { playing: false } },
    trouble: { current: { wants: false } },
  };
  const run = runHook((props) => useMediaSession(R, props));
  t.after(run.stop);
  const pressed = (press) => {
    calls.length = 0;
    press();
    return calls.join();
  };
  // Jede Taste, am PC und in der Benachrichtigung, ruft die Funktion dieser Fassung
  const keysCall = (version) => {
    for (const set of [keys, android.actions]) {
      assert.equal(pressed(set.play), `toggle${version}`);
      assert.equal(pressed(set.pause), '');
      assert.equal(pressed(set.previoustrack), `previous${version}`);
      assert.equal(pressed(set.nexttrack), `next${version}`);
    }
    assert.equal(pressed(keys.seekforward), `seek${version}`);
    assert.equal(pressed(() => android.actions.seekto({ seekTime: 3 })), `seek${version}`);
  };
  return { run, session, android, fns, keysCall };
}

test('Wiederholen umgeschaltet: Titel und Cover gehen nicht noch einmal hinaus, die Tasten sind neu', async (t) => {
  const { run, session, android, fns, keysCall } = start(t);
  const props = { shown: title('Eins'), track: title('Eins'), playing: true, duration: 100, ...fns(1) };
  run.render(props);
  await arrive();
  assert.deepEqual(android.tracks, [['Eins', 'bild-Eins@512']]);
  const before = session.metadata;
  run.render({ ...props, ...fns(2) });
  await arrive();
  assert.equal(android.tracks.length, 1);
  assert.equal(session.metadata, before);
  keysCall(2);
});

test('Titel, Tasten und Zustand stimmen am Ende in jeder Reihenfolge', async (t) => {
  const { run, session, android, fns, keysCall } = start(t);
  const steps = { titel: { shown: title('Zwei'), track: title('Zwei') }, tasten: fns(2), zustand: { playing: true } };
  const orders = [['titel', 'tasten', 'zustand'], ['titel', 'zustand', 'tasten'], ['tasten', 'titel', 'zustand'], ['tasten', 'zustand', 'titel'], ['zustand', 'titel', 'tasten'], ['zustand', 'tasten', 'titel']];
  for (const order of orders) {
    let props = { shown: title('Eins'), track: title('Eins'), playing: false, duration: 100, ...fns(1) };
    run.render(props);
    await arrive();
    assert.equal(session.playbackState, 'paused');
    keysCall(1);
    for (const step of order) {
      props = { ...props, ...steps[step] };
      run.render(props);
    }
    await arrive();
    assert.equal(session.metadata.title, 'Zwei', order.join());
    assert.equal(session.metadata.artwork[0].src, 'bild-Zwei@512');
    assert.equal(session.playbackState, 'playing');
    assert.deepEqual(android.tracks.at(-1), ['Zwei', 'bild-Zwei@512']);
    assert.equal(android.state.track.name, 'Zwei');
    keysCall(2);
  }
});

test('Kein Titel mehr und danach wieder einer', async (t) => {
  const { run, session, fns, keysCall } = start(t);
  const props = { shown: title('Eins'), track: title('Eins'), playing: true, duration: 100, ...fns(1) };
  run.render(props);
  run.render({ ...props, shown: null, track: null, playing: false });
  assert.equal(session.metadata, null);
  assert.equal(session.playbackState, 'none');
  run.render(props);
  await arrive();
  assert.equal(session.metadata.title, 'Eins');
  assert.equal(session.playbackState, 'playing');
  keysCall(1);
});
