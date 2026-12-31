// Laufende Songtextzeile (useActiveLine in web/src/lyricsData.js): wechselt pünktlich und zeichnet nur dann neu.
// Aufruf: node --test test/activeLine.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';
import { REACT, runHook } from './hookRun.mjs';
import { createProgress } from '../web/src/player/progress.js';

const { useActiveLine } = await loadWith('lyricsData.js', {
  react: REACT,
  'api.js': 'export const api = () => {};',
  'player.jsx': `
    import { useSyncExternalStore } from 'react';
    export const useProgressStore = () => globalThis.__progress;
    export const useProgress = () => useSyncExternalStore(globalThis.__progress.subscribe, globalThis.__progress.get);
    export const usePlayerValue = (select) => select(globalThis.__player);`,
});

const text = (...times) => ({ synced: true, lines: times.map((at) => ({ at, text: `Zeile ${at}` })) });

function start(t, position, state = text(5, 10, 10.4)) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const progress = (globalThis.__progress = createProgress({ position, duration: 100 }));
  globalThis.__player = { playing: true };
  const run = runHook((value) => useActiveLine(value));
  run.render(state);
  t.after(run.stop);
  return {
    run,
    at: (seconds) => progress.set({ position: seconds }),
    length: (duration) => progress.set({ duration }),
    playing(on) {
      globalThis.__player = { playing: on };
      run.render(run.props);
    },
    wait: (ms) => t.mock.timers.tick(ms),
  };
}

test('Das erste Bild zeigt schon die richtige Zeile, ohne Zeiten gibt es keine', (t) => {
  const { run } = start(t, 7);
  assert.equal(run.value, 0);
  assert.equal(run.renders, 1);
  run.render({ synced: false, lines: [{ at: null, text: 'a' }] });
  assert.equal(run.value, -1);
});

test('Neue Stellen in derselben Zeile zeichnen nicht neu', (t) => {
  const { run, at } = start(t, 6);
  for (const seconds of [6.25, 6.5, 6.75, 7, 8]) at(seconds);
  assert.equal(run.renders, 1);
  at(9.8);
  assert.equal(run.value, 1);
  assert.equal(run.renders, 2);
});

test('Zwischen zwei Stellen wechselt die Zeile auf die Millisekunde, auch wenn dazwischen die Dauer ankommt', (t) => {
  const { run, at, length, wait } = start(t, 9.25);
  at(9.5);
  wait(200);
  length(101);
  wait(49);
  assert.equal(run.value, 0);
  wait(1);
  assert.equal(run.value, 1);
  // Die nächste Stelle liegt noch knapp vor der Zeile: nicht zurückspringen
  at(9.74);
  assert.equal(run.value, 1);
});

test('Pause hält den Wecker an, eine vorgezogene Zeile bleibt stehen, Weiter stellt ihn neu', (t) => {
  const { run, playing, wait } = start(t, 9.5);
  playing(false);
  wait(2000);
  assert.equal(run.value, 0);
  playing(true);
  wait(250);
  assert.equal(run.value, 1);
  playing(false);
  assert.equal(run.value, 1);
});

test('Spulen: die Zeile stimmt sofort, ein alter Wecker klingelt nicht mehr', (t) => {
  const { run, at, wait } = start(t, 9.5);
  at(6);
  wait(2000);
  assert.equal(run.value, 0);
  at(50);
  assert.equal(run.value, 2);
  at(1);
  assert.equal(run.value, -1);
});

test('Nach langer Zeit im Hintergrund stimmt die Zeile mit der ersten neuen Stelle', (t) => {
  const { run, at, wait } = start(t, 5);
  wait(4000);
  at(10.2);
  assert.equal(run.value, 2);
});

test('Neuer Songtext: gleich die neue Zeile, der Wecker des alten ist aus', (t) => {
  const { run, wait } = start(t, 9.5);
  run.render(text(1, 2, 3, 60));
  assert.equal(run.value, 2);
  wait(2000);
  assert.equal(run.value, 2);
});
