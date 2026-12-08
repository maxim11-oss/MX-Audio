// Spalte „Wiedergaben“: ein Aussetzer des Dienstes wischt keine Zahlen weg (Maxim 8.12.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepPlays, mergePlays } from '../web/src/playsMerge.js';

test('Aussetzer (null, Fehlerform, Liste) behält die bisherigen Zahlen', () => {
  const old = { a: 5, b: 2 };
  assert.equal(keepPlays(old, null), old);
  assert.equal(keepPlays(old, undefined), old);
  assert.equal(keepPlays(old, []), old);
  assert.deepEqual(keepPlays(old, { a: 6, b: 2 }), { a: 6, b: 2 });
  assert.equal(keepPlays(null, null), null);
  // Leeres Objekt oder fremde Titel: Aussetzer, nicht „alles 0“
  assert.equal(keepPlays(old, {}, 'a,b'), old);
  assert.equal(keepPlays(old, { z: 3 }, ['a', 'b']), old);
  assert.deepEqual(keepPlays(old, { a: 0, b: 0 }, 'a,b'), { a: 0, b: 0 });
});

test('Untergrenze bleibt, bis der Dienst aufgeholt hat', () => {
  assert.deepEqual(mergePlays({ a: 5 }, { a: 6 }), { shown: { a: 6 }, floor: { a: 6 } });
  assert.deepEqual(mergePlays({ a: 6 }, { a: 6 }), { shown: { a: 6 }, floor: {} });
  assert.deepEqual(mergePlays(null, { a: 6 }), { shown: null, floor: { a: 6 } });
});
