// Spalten der Titeltabelle: ab welcher Breite welche Spalte zu sehen ist, und die Datumstexte
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STEPS, columnSteps, columnTemplates, dayText, releaseText } from '../web/src/trackColumns.js';

const ALL = ['artist', 'album', 'by', 'added', 'release', 'plays', 'time'];

test('Spalten kommen der Reihe nach dazu: Album, Hinzugefügt am, Hinzugefügt von, Erschienen', () => {
  const steps = columnSteps(ALL);
  const order = ['album', 'added', 'by', 'release'].map((id) => steps[id]);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order.every((step) => STEPS.includes(step)));
  assert.equal('artist' in steps, false, 'Künstler steht immer da');
});

test('Ausgeblendetes fehlt und macht früher Platz, breit Gezogenes schiebt den Rest nach hinten', () => {
  const steps = columnSteps(['artist', 'album', 'added', 'time']);
  assert.deepEqual(Object.keys(steps), ['album', 'added']);
  assert.ok(steps.added < columnSteps(ALL).added);
  assert.ok(columnSteps(['artist', 'album', 'added', 'time'], { album: 400 }).added > steps.added);
  assert.equal(columnSteps(ALL, { album: 520, by: 520 }).release, STEPS.at(-1));
});

test('Raster je Stufe: schmal ohne die späten Spalten, breit mit allen, Reihenfolge der Tabelle bleibt', () => {
  const layout = [['nr', '16px'], ['title', '1fr'], ['album', '2fr'], ['by', '3fr'], ['time', '4rem']];
  const templates = columnTemplates(layout, { album: 720, by: 1080 });
  assert.equal(templates[0], '16px 1fr 4rem');
  assert.equal(templates[940], '16px 1fr 2fr 4rem');
  assert.equal(templates[1220], '16px 1fr 2fr 3fr 4rem');
});

test('Jede Stufe hat ihre Containerabfrage in track-view.css', () => {
  const css = fs.readFileSync(new URL('../web/src/track-view.css', import.meta.url), 'utf8');
  for (const step of STEPS) for (const part of [`(min-width: ${step}px)`, `--dd-cols-${step}`, `.from-${step}`, `.until-${step}`]) assert.ok(css.includes(part), part);
});

test('Datumstexte: leer ohne Datum, nur das Jahr bei 1. Januar', () => {
  assert.deepEqual([dayText(null), dayText(undefined), dayText('quatsch')], ['', '', '']);
  assert.equal(dayText('2026-10-23T12:00:00'), '23. Okt. 2026');
  assert.equal(releaseText({ PremiereDate: '2007-09-11T00:00:00.0000000Z' }), '11. Sept. 2007');
  assert.equal(releaseText({ PremiereDate: '2007-01-01T00:00:00.0000000Z' }), '2007');
  assert.equal(releaseText({ ProductionYear: 1980 }), '1980');
  assert.equal(releaseText({}), '');
});
