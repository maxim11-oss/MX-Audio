import test from 'node:test';
import assert from 'node:assert/strict';
import { axisMarks, scaleOf } from '../web/src/pages/stats/scale.js';

const days = (from, count, step = 1) =>
  Array.from({ length: count }, (_, i) => ({ date: new Date(Date.UTC(...from) + i * step * 86400000).toISOString().slice(0, 10) }));

test('Skala: runde Werte, die oberste Linie steht ganz oben über dem Höchstwert', () => {
  assert.deepEqual(scaleOf(962 * 60), {
    top: 20 * 3600,
    lines: [{ at: 0.25, label: '5 Std.' }, { at: 0.5, label: '10 Std.' }, { at: 0.75, label: '15 Std.' }, { at: 1, label: '20 Std.' }],
  });
  assert.deepEqual(scaleOf(21 * 60).lines.map((l) => l.label), ['10 Min.', '20 Min.', '30 Min.']);
});

test('eine bis vier Linien, keine Säule ragt über die Skala', () => {
  for (let minutes = 1; minutes <= 60000; minutes = Math.ceil(minutes * 1.07)) {
    const { top, lines } = scaleOf(minutes * 60);
    assert.ok(lines.length >= 1 && lines.length <= 4, `${minutes} Min.: ${lines.length} Linien`);
    assert.ok(top >= minutes * 60, `${minutes} Min.`);
    assert.equal(lines.at(-1).at, 1);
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
