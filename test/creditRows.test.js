import test from 'node:test';
import assert from 'node:assert/strict';
import { creditPeople, creditRows } from '../web/src/creditRows.js';

const track = { artist: 'Nordlicht, Golden Hour' };
const person = (Name, Type) => ({ Name, Type });
const flat = (item) => creditRows(creditPeople(track, item)).map(({ group, rows }) => [group, rows.map(({ role, names }) => [role, names])]);

test('Jede Aufgabe steht einmal da, mit allen Namen in der Reihenfolge der Tags', () => {
  const item = { People: [person('Mara', 'Composer'), person('Jonas', 'Composer'), person('Pia', 'Mixer')] };
  assert.deepEqual(flat(item), [
    ['artist', [['Interpret', ['Nordlicht', 'Golden Hour']]]],
    ['write', [['Komponist', ['Mara', 'Jonas']]]],
    ['make', [['Mix', ['Pia']]]],
  ]);
});

test('Wer mehreres gemacht hat, steht bei jeder Aufgabe, auch als Interpret in anderer Schreibweise', () => {
  const item = { People: [person('NORDLICHT', 'Lyricist'), person('Mara', 'Composer'), person('Mara', 'Producer'), person('Mara', 'Producer')] };
  assert.deepEqual(flat(item), [
    ['artist', [['Interpret', ['Nordlicht', 'Golden Hour']]]],
    ['write', [['Komponist', ['Mara']], ['Texter', ['Nordlicht']]]],
    ['make', [['Produzent', ['Mara']]]],
  ]);
});

test('Gruppen ohne Namen und unbekannte Arten fallen weg', () => {
  const only = [['artist', [['Interpret', ['Nordlicht', 'Golden Hour']]]]];
  assert.deepEqual(flat({ People: [person('Wer', 'Actor'), person('', 'Mixer')] }), only);
  assert.deepEqual(flat(null), only);
});
