// Speicher für Stelle und Dauer (web/src/player/progress.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgress } from '../web/src/player/progress.js';

test('Fortschritt: meldet nur echte Änderungen und hält sonst dasselbe Objekt', () => {
  const store = createProgress();
  let calls = 0;
  const off = store.subscribe(() => calls++);
  const first = store.get();
  store.set({ position: 0 });
  assert.equal(store.get(), first);
  assert.equal(calls, 0);
  store.set({ position: 1.5 });
  assert.deepEqual(store.get(), { position: 1.5, duration: 0 });
  assert.equal(calls, 1);
  off();
  store.set({ position: 2 });
  assert.equal(calls, 1);
});

test('Fortschritt: Teiländerungen lassen den anderen Wert stehen, NaN löst keine Endlosmeldung aus', () => {
  const store = createProgress({ position: 3, duration: 200 });
  store.set({ duration: 210 });
  assert.deepEqual(store.get(), { position: 3, duration: 210 });
  let calls = 0;
  store.subscribe(() => calls++);
  store.set({ position: NaN });
  store.set({ position: NaN });
  assert.equal(calls, 1);
});
