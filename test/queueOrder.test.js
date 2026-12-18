// Reihenfolge ohne Zufall: „Als Nächstes“ (Audit Punkt 5). Entwurf Qwen3-Coder, von Claude ergänzt.
// Aufruf: node --test test/queueOrder.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { orderWithNext } from '../web/src/queueOrder.js';

test('Titel kommt direkt hinter den laufenden', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  const x = { id: 'x' };
  const order = [a, b, c];
  const current = b;
  const tracks = [x];
  const result = orderWithNext(order, current, tracks);
  assert.deepEqual(result.map(t => t.id), ['a', 'b', 'x', 'c']);
});

test('mehrere Titel in ihrer Reihenfolge', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  const x = { id: 'x' };
  const y = { id: 'y' };
  const order = [a, b, c];
  const current = b;
  const tracks = [x, y];
  const result = orderWithNext(order, current, tracks);
  assert.deepEqual(result.map(t => t.id), ['a', 'b', 'x', 'y', 'c']);
});

test('laufender Titel nicht in der Reihenfolge -> ans Ende', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  const x = { id: 'x' };
  const order = [a, b, c];
  const y = { id: 'y' };
  const current = x;
  const tracks = [y];
  const result = orderWithNext(order, current, tracks);
  assert.deepEqual(result.map(t => t.id), ['a', 'b', 'c', 'y']);
});

test('current undefined -> ans Ende', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  const x = { id: 'x' };
  const order = [a, b, c];
  const current = undefined;
  const tracks = [x];
  const result = orderWithNext(order, current, tracks);
  assert.deepEqual(result.map(t => t.id), ['a', 'b', 'c', 'x']);
});

test('Eingabe-Array bleibt unverändert', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  const x = { id: 'x' };
  const order = [a, b, c];
  const originalOrder = [...order];
  const current = b;
  const tracks = [x];
  orderWithNext(order, current, tracks);
  assert.deepEqual(order, originalOrder);
});
