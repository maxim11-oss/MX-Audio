import test from 'node:test';
import assert from 'node:assert/strict';
import { axisMarks, gridLines } from '../web/src/pages/stats/scale.js';

const days = (from, count, step = 1) =>
  Array.from({ length: count }, (_, i) => ({ date: new Date(Date.UTC(...from) + i * step * 86400000).toISOString().slice(0, 10) }));

test('Hilfslinien stehen bei runden Werten an ihrer wahren Stelle', () => {
  assert.deepEqual(gridLines(260 * 60), [
    { at: 120 / 260, label: '2 Std.' },
    { at: 240 / 260, label: '4 Std.' },
  ]);
  assert.deepEqual(gridLines(21 * 60).map((l) => l.label), ['10 Min.', '20 Min.']);
});

test('eine bis drei Hilfslinien, nie über dem Höchstwert', () => {
  for (let minutes = 1; minutes <= 60000; minutes = Math.ceil(minutes * 1.07)) {
    const lines = gridLines(minutes * 60);
    assert.ok(lines.length >= 1 && lines.length <= 3, `${minutes} Min.: ${lines.length} Linien`);
    assert.ok(lines.every((l) => l.at > 0 && l.at <= 1), `${minutes} Min.`);
  }
});

test('Monat: jeder siebte Tag trägt seine Marke', () => {
  assert.deepEqual(axisMarks(days([2026, 11, 1], 31)).map((m) => [m.i, m.label]), [[0, '1. Dez.'], [7, '8.'], [14, '15.'], [21, '22.'], [28, '29.']]);
});

test('Jahr in Wochen: jeder Monat an der ersten Säule, die in ihm beginnt', () => {
  const bars = days([2026, 0, 5], 50, 7);
  const marks = axisMarks(bars);
  assert.equal(marks.length, 12);
  assert.equal(marks[0].label, 'Jan');
  assert.equal(bars[marks[1].i].date, '2026-02-02');
});

test('mehrere Jahre: weniger Marken, das Jahr nur, wo es wechselt', () => {
  const labels = axisMarks(days([2024, 8, 16], 118, 7)).map((m) => m.label);
  assert.ok(labels.length <= 12);
  assert.deepEqual(labels.filter((l) => /\d/.test(l)), ['Okt 2024', 'Jan 2025', 'Jan 2026']);
});
