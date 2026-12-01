import assert from 'node:assert/strict';
import { test } from 'node:test';

// pins.js läuft in der Oberfläche: Speicher und Fenster stellt der Test selbst
const memory = new Map();
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)), removeItem: (key) => memory.delete(key) };
globalThis.window = new EventTarget();
const { pinOrder, readPins, togglePin } = await import('../web/src/pins.js');

const ids = () => readPins().map((pin) => pin.id);

test('neu Angeheftetes kommt unten an, auch nach dem Lösen', () => {
  for (const id of ['a', 'b', 'c']) togglePin({ type: 'album', id, name: id });
  assert.deepEqual(ids(), ['a', 'b', 'c']);
  togglePin({ id: 'b' });
  assert.deepEqual(ids(), ['a', 'c']);
  togglePin({ type: 'album', id: 'b', name: 'b' });
  assert.deepEqual(ids(), ['a', 'c', 'b']);
});

test('die eigene Reihenfolge der Angehefteten gilt immer; Favoriten und Heruntergeladen ohne Platz stehen vorn', () => {
  assert.deepEqual(pinOrder([{ id: 'c' }, { id: 'a' }, { id: 'b' }]), ['favorites', 'downloads', 'c', 'a', 'b']);
  assert.deepEqual(pinOrder([{ id: 'c' }, { id: 'favorites' }, { id: 'a' }]), ['downloads', 'c', 'favorites', 'a']);
});
