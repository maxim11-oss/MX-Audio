// Umsortieren per Ziehen (web/src/pages/music/dragSort.js): Plätze, Reihenfolge, Mitscrollen am Rand, ohne Oberfläche.
// Aufruf: node --test test/dragSort.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeSpeed, moved, slotAt, slotOf } from '../web/src/pages/music/dragSort.js';

test('slotAt: der nächste Platz zählt, in Liste und Raster', () => {
  const rows = [0, 50, 100].map((y) => ({ x: 0, y, w: 100, h: 50 }));
  assert.equal(slotAt(rows, 50, 25), 0);
  assert.equal(slotAt(rows, 50, 80), 1);
  assert.equal(slotAt(rows, 50, 900), 2);
  const grid = [[0, 0], [100, 0], [0, 100], [100, 100]].map(([x, y]) => ({ x, y, w: 100, h: 100 }));
  assert.equal(slotAt(grid, 160, 40), 1);
  assert.equal(slotAt(grid, 160, 140), 3);
});

test('slotOf zeigt beim Ziehen schon die Reihenfolge, die moved danach liefert', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  for (let from = 0; from < 5; from++) {
    for (let to = 0; to < 5; to++) {
      const result = moved(list, from, to);
      list.forEach((entry, k) => assert.equal(result[slotOf(k, from, to)], entry, `${from} → ${to}, Eintrag ${k}`));
    }
  }
});

test('moved ändert die Eingabe nicht und gibt bei ungültigen Plätzen dieselbe Liste zurück', () => {
  const list = [1, 2, 3, 4, 5];
  assert.deepEqual(moved(list, 1, 3), [1, 3, 4, 2, 5]);
  assert.deepEqual(list, [1, 2, 3, 4, 5]);
  for (const [from, to] of [[2, 2], [-1, 2], [2, -1], [5, 0], [0, 5]]) assert.equal(moved(list, from, to), list);
});

test('edgeSpeed: in der Mitte still, am Rand schneller, höchstens max', () => {
  assert.equal(edgeSpeed(200, 0, 400), 0);
  assert.equal(edgeSpeed(32, 0, 400), -7);
  assert.equal(edgeSpeed(368, 0, 400), 7);
  assert.equal(edgeSpeed(-500, 0, 400), -14);
  assert.equal(edgeSpeed(900, 0, 400), 14);
});
