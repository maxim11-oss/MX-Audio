// Aufruf: node --test test/devicesHandover.test.js
// MX Connect: Zufall und die Reihenfolge ohne Zufall ziehen beim Umziehen der Wiedergabe mit um.
import test from 'node:test';
import assert from 'node:assert/strict';
import { castState, plainOrder } from '../web/src/devicesHandover.js';

const entries = (...ids) => ids.map((id) => ({ qid: `q-${id}`, id }));
const map = (t) => (t.id.startsWith('spotify') ? null : { id: t.id });
const ids = (list) => list.map((t) => t.id).join('');

test('Mit Zufall geht die alte Reihenfolge mit und lässt sich am Ziel wiederherstellen', () => {
  const part = castState({ queue: entries('c', 'a', 'd', 'b'), index: 1, shuffle: true, order: entries('a', 'b', 'c', 'd') }, 100, map);
  assert.equal(part.shuffle, true);
  assert.equal(ids(part.queue), 'cadb');
  assert.equal(part.index, 1);
  assert.equal(ids(plainOrder(part.queue, part.order)), 'abcd');
  // Die inneren Kennungen der Warteschlange bleiben hier
  assert.deepEqual(part.queue[0], { id: 'c' });
});

test('Ausschnitt, Spotify-Titel und unbekannte Einträge: jede Stelle kommt genau einmal vor', () => {
  const queue = entries('c', 'spotify1', 'neu', 'a', 'b');
  const part = castState({ queue, index: 3, shuffle: true, order: entries('a', 'spotify1', 'b', 'c') }, 100, map);
  assert.deepEqual([...part.order].sort(), [0, 1, 2, 3]);
  assert.equal(part.queue[part.index].id, 'a');
  // Was in der alten Reihenfolge fehlt, steht am Ende
  assert.equal(ids(plainOrder(part.queue, part.order)), 'abcneu');
});

test('Ohne Zufall keine Reihenfolge; ein Titel, der nicht mitkann, ergibt null', () => {
  const part = castState({ queue: entries('a', 'b'), index: 0, shuffle: false, order: [] }, 100, map);
  assert.equal('order' in part, false);
  assert.equal(part.shuffle, false);
  assert.equal(castState({ queue: entries('spotify1', 'b'), index: 0, shuffle: true, order: [] }, 100, map), null);
});

test('Ohne brauchbare Angabe (ältere App) gilt die Reihe selbst', () => {
  const list = entries('a', 'b', 'c');
  for (const order of [undefined, null, [], [0, 1], [0, 1, 7]]) assert.equal(plainOrder(list, order), list);
});
