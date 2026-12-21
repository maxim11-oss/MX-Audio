// Aufruf: node --test test/lyricsFlow.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseDot, plainLines, timedLines, withEarly } from '../web/src/lyricsFlow.js';

const line = (at, text) => ({ at, text });

test('Vorspiel: ab vier Sekunden eine Pause ab null, darunter nichts', () => {
  assert.deepEqual(timedLines([line(8, 'a')])[0], { at: 0, pause: 8, gap: false });
  const short = timedLines([line(2, 'a')]);
  assert.equal(short.length, 1);
  assert.equal(short[0].gap, false);
});

test('Kurze leere Zeile wird ein Absatz, lange ein Zwischenspiel', () => {
  const short = timedLines([line(1, 'a'), line(5, ''), line(6, 'b')]);
  assert.deepEqual(short.map((l) => [l.at, l.text, l.gap]), [[1, 'a', false], [6, 'b', true]]);
  const long = timedLines([line(1, 'a'), line(5, ''), line(20, 'b')]);
  assert.deepEqual(long[1], { at: 5, pause: 15, gap: false });
  assert.equal(long[2].gap, false);
});

test('Mehrere leere Zeilen und Notenzeichen hintereinander sind eine Pause', () => {
  const out = timedLines([line(1, 'a'), line(5, ''), line(8, '♪'), line(9, ' ♫ ♪ '), line(12, 'b')]);
  assert.equal(out.length, 3);
  assert.deepEqual(out[1], { at: 5, pause: 7, gap: false });
});

test('Nachspiel reicht bis zum Ende des Titels, ohne bekannte Länge entfällt es', () => {
  const song = [line(1, 'a'), line(10, '')];
  assert.deepEqual(timedLines(song, 30).at(-1), { at: 10, pause: 20, gap: false });
  assert.equal(timedLines(song, 12).length, 1);
  assert.equal(timedLines(song).length, 1);
});

test('Nur Stille ist kein Songtext', () => {
  assert.deepEqual(timedLines([line(0, ''), line(9, '♪')], 200), []);
  assert.deepEqual(plainLines([{ text: '' }, { text: null }]), []);
});

test('Ohne Zeiten: leere Zeilen werden Absätze, am Anfang fallen sie weg', () => {
  assert.deepEqual(plainLines([{ text: '' }, { text: ' a ' }, { text: 'b' }, { text: '' }, { text: '' }, { text: 'c' }, { text: '' }]), [
    { text: 'a', gap: false },
    { text: 'b', gap: false },
    { text: 'c', gap: true },
  ]);
});

test('Punkte füllen sich nacheinander über die Pause', () => {
  const pause = { at: 10, pause: 9 };
  assert.deepEqual([0, 1, 2].map((n) => pauseDot(pause, 14.5, n)), [1, 0.5, 0]);
  assert.deepEqual([0, 1, 2].map((n) => pauseDot(pause, 3, n)), [0, 0, 0]);
  assert.deepEqual([0, 1, 2].map((n) => pauseDot(pause, 40, n)), [1, 1, 1]);
});

test('Vorgezogene Zeile: hält bis die Stelle nachzieht, verfällt nach einem Sprung', () => {
  const lines = [line(5, 'a'), line(10, 'b'), line(15, 'c')];
  const early = { index: 1, position: 9.6 };
  assert.equal(withEarly(lines, 0, 9.6, early), 1);
  // Die nächste Meldung liegt noch knapp vor der Zeile: nicht zurückspringen
  assert.equal(withEarly(lines, 0, 9.74, early), 1);
  assert.equal(withEarly(lines, 0, 6, early), 0);
  assert.equal(withEarly(lines, 2, 15, early), 2);
  assert.equal(withEarly(lines, 0, 9, null), 0);
});
