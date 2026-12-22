// Fenster langer Listen (web/src/rowWindow.js): welche Zeilen stehen, wie hoch die Lücken sind
import test from 'node:test';
import assert from 'node:assert/strict';
import { AHEAD, BLOCK, blocksBetween, KEEP, piecesOf, planWindow } from '../web/src/rowWindow.js';

const list = { total: 3000, rowHeight: 60 };
const at = (top, shown, more = {}) => planWindow(shown, { ...list, top, bottom: top + 800, ...more });
const height = (pieces, rowHeight = 60) => pieces.reduce((sum, p) => sum + (p.height ?? (p.to - p.from) * rowHeight), 0);

test('das Fenster umfasst das Bild samt Vorlauf, mehr nicht', () => {
  const { next, urgent } = at(90000, { from: 0, to: 4 });
  assert.equal(urgent, true, 'weiter Sprung: im Bild fehlt alles');
  assert.ok(next.from * BLOCK * 60 <= 90000 - AHEAD);
  assert.ok(next.to * BLOCK * 60 >= 90800 + AHEAD);
  assert.ok(next.to - next.from <= 7, `${next.to - next.from} Blöcke`);
});

test('beim Weiterscrollen bleiben Zeilen in der Nähe stehen, ferne gehen', () => {
  const start = at(30000, { from: 0, to: 4 }).next;
  assert.equal(at(30010, start).next, start, 'kleiner Schritt: derselbe Stand, nichts zeichnet');
  const further = at(30700, start);
  assert.equal(further.urgent, false, 'der Vorlauf reicht');
  assert.equal(further.next.from, start.from, 'gerade verlassene Zeilen bleiben');
  assert.ok(further.next.to > start.to);
  const far = at(30000 + KEEP + 1400, further.next).next;
  assert.ok(far.from > start.from, 'weit genug weg: der Block geht');
});

test('Ränder: Anfang, Ende, Stelle hinter der Liste und über ihr', () => {
  assert.equal(at(-5000, { from: 0, to: 4 }).next.from, 0);
  assert.equal(at(179200, { from: 0, to: 4 }).next.to, 300);
  assert.deepEqual(blocksBetween(999999, 1000800, 3000, 60), { from: 299, to: 300 });
  assert.deepEqual(blocksBetween(-900, -100, 3000, 60), { from: 0, to: 1 });
});

test('Lücken und Zeilen ergeben zusammen immer die ganze Höhe', () => {
  for (const shown of [{ from: 0, to: 4 }, { from: 100, to: 106 }, { from: 296, to: 300 }]) assert.equal(height(piecesOf(shown, list)), 180000);
  // Letzter Block nur teilweise gefüllt
  assert.equal(height(piecesOf({ from: 0, to: 4 }, { total: 3004, rowHeight: 60 })), 3004 * 60);
});

test('gemessene Höhen gelten für Lücken und Stelle', () => {
  const measured = new Map([[0, 700]]);
  assert.equal(piecesOf({ from: 1, to: 2 }, { ...list, measured })[0].height, 700);
  assert.deepEqual(blocksBetween(650, 690, 3000, 60, measured), { from: 0, to: 1 });
});

test('gehaltene Zeile (Fokus, gezogen) bleibt auch weit weg stehen', () => {
  const pieces = piecesOf({ from: 100, to: 102 }, { ...list, held: [3, -1] });
  assert.deepEqual(pieces.filter((p) => p.height === undefined), [{ from: 30, to: 40 }, { from: 1000, to: 1020 }]);
  assert.equal(height(pieces), 180000);
  // Direkt am Fenster: ein Stück, keine leere Lücke dazwischen
  assert.deepEqual(piecesOf({ from: 0, to: 2 }, { ...list, held: [2] })[0], { from: 0, to: 30 });
});

test('Abstand zwischen den Einträgen (gap) zählt nicht doppelt', () => {
  // Zeile 60 samt 4 Abstand: Die Lücke bekommt ihren Abstand danach von der Liste
  const [gap] = piecesOf({ from: 1, to: 4 }, { ...list, space: 4 });
  assert.equal(gap.height + 4, BLOCK * 60);
});
