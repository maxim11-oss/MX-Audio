// Was ist neu (web/src/whatsNew.js) und die Neuerungen aus latest.yml (server/releaseNotes.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NEWS, compareVersions, newsDate, newsUpTo, releaseNotesText } from '../web/src/whatsNew.js';
import { notesFrom } from '../server/releaseNotes.js';

const SAMPLE = [
  { version: '1.0.0', date: '', items: ['Neue Funktion A', 'Fehler B behoben'] },
  { version: '0.10.21', date: '2026-12-20', items: ['Suche mit Tippfehlern'] },
  { version: '0.10.9', date: '2026-12-01', items: ['Erste Version'] },
];

test('compareVersions vergleicht Zahl für Zahl', () => {
  assert.equal(Math.sign(compareVersions('0.10.9', '0.10.21')), -1);
  assert.equal(Math.sign(compareVersions('0.10.21', '1.0.0')), -1);
  assert.equal(Math.sign(compareVersions('1.0.0', '0.10.21')), 1);
  assert.equal(compareVersions('0.10.21', '0.10.21'), 0);
});

test('newsUpTo zeigt nur Versionen bis zur installierten', () => {
  assert.deepEqual(newsUpTo('0.10.21', SAMPLE).map((e) => e.version), ['0.10.21', '0.10.9']);
  assert.deepEqual(newsUpTo('0.10.9', SAMPLE).map((e) => e.version), ['0.10.9']);
  assert.equal(newsUpTo('', SAMPLE).length, 3);
});

test('releaseNotesText schreibt eine Zeile je Neuerung', () => {
  assert.equal(releaseNotesText('1.0.0', SAMPLE), '- Neue Funktion A\n- Fehler B behoben\n');
  assert.equal(releaseNotesText('9.9.9', SAMPLE), null);
});

test('newsDate: deutsches Datum, leer ohne Datum', () => {
  assert.equal(newsDate('2026-12-20'), '20. Dezember 2026');
  assert.equal(newsDate(''), '');
});

test('NEWS: neueste oben, jede Version einmal, mit Einträgen', () => {
  const versions = NEWS.map((e) => e.version);
  assert.equal(new Set(versions).size, versions.length);
  for (let i = 1; i < versions.length; i += 1) assert.ok(compareVersions(versions[i - 1], versions[i]) > 0, `${versions[i - 1]} vor ${versions[i]}`);
  for (const entry of NEWS) assert.ok(entry.items.length > 0, `Version ${entry.version} ohne Neuerungen`);
});

test('NEWS hat einen Eintrag für die Version aus package.json (sonst bricht das Release ab)', () => {
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(NEWS.some((e) => e.version === version), `whatsNew.js: Eintrag für ${version} fehlt`);
});

test('notesFrom liest Text, HTML und Listen aus latest.yml', () => {
  assert.deepEqual(notesFrom('- a\n- b\n'), ['a', 'b']);
  assert.deepEqual(notesFrom('<ul><li>a</li><li>b &amp; c</li></ul>'), ['a', 'b & c']);
  assert.deepEqual(notesFrom([{ version: '1.0.0', note: '- x' }]), ['x']);
  assert.deepEqual(notesFrom(null), []);
  assert.equal(notesFrom(Array.from({ length: 20 }, (_, i) => `- ${i}`).join('\n')).length, 12);
});
