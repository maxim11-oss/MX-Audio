// Aufruf: node --test test/downloadCheck.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { audioType, copyState, entryState, reconcileIds } from '../web/src/downloadCheck.js';

const small = (bytes, seconds) => copyState({ bytes, durationMs: seconds * 1000, quality: 'small' });

test('leere Dateien und Fehlertexte sind keine Titel', () => {
  assert.equal(small(0, 195), 'empty');
  assert.equal(small(25, 195), 'empty');
  assert.equal(copyState({ bytes: 0, durationMs: 0, quality: 'original' }), 'empty');
});

test('echte Downloads vom Server gelten als vollständig', () => {
  // Bytes und Sekunden aus dem Protokoll vom 25.11.2026
  for (const [bytes, seconds] of [[6245857, 195], [2681131, 83], [4701062, 146], [5573100, 174], [9457639, 295], [6309047, 197], [5112848, 159]]) assert.equal(small(bytes, seconds), 'ok', String(bytes));
});

test('abgerissene Downloads fallen auf', () => {
  for (const [bytes, seconds] of [[9697765, 614], [786094, 231], [6291456, 226], [3407872, 224]]) assert.equal(small(bytes, seconds), 'short', String(bytes));
});

test('Original: nur das Unmögliche fällt auf', () => {
  assert.equal(copyState({ bytes: 2772578, durationMs: 170000, quality: 'original' }), 'ok');
  assert.equal(copyState({ bytes: 100000, durationMs: 170000, quality: 'original' }), 'short');
});

test('ohne Länge oder Größe lässt sich nichts sagen', () => {
  assert.equal(copyState({ bytes: 50000, durationMs: 0, quality: 'small' }), 'ok');
  assert.equal(copyState({ bytes: undefined, durationMs: 1000, quality: 'small' }), 'ok');
  assert.equal(entryState({ track: {} }), 'ok');
  assert.equal(entryState(undefined), 'ok');
});

test('zweimal gleich groß geladen: die Datei ist wirklich so kurz, aber leer bleibt leer', () => {
  const entry = { bytes: 3000000, quality: 'small', track: { durationMs: 200000 } };
  assert.equal(entryState(entry), 'short');
  assert.equal(entryState({ ...entry, checked: true }), 'ok');
  assert.equal(entryState({ ...entry, bytes: 0, checked: true }), 'empty');
});

test('audioType', () => {
  for (const type of ['audio/mpeg', 'audio/flac', 'video/mp4', 'application/octet-stream', '', null]) assert.equal(audioType(type), true, String(type));
  for (const type of ['text/html', 'application/json', 'text/plain; charset=utf-8']) assert.equal(audioType(type), false, type);
});

test('reconcileIds: Datei ohne Listeneintrag ist orphan', () => {
  const res = reconcileIds(['a'], ['a', 'b']);
  assert.deepEqual(res.orphans, ['b']);
  assert.deepEqual(res.missing, []);
});

test('reconcileIds: Eintrag ohne Datei ist missing', () => {
  const res = reconcileIds(['a', 'b'], ['a']);
  assert.deepEqual(res.orphans, []);
  assert.deepEqual(res.missing, ['b']);
});

test('reconcileIds: Eintrag mit Kopie im Ordner (mirrored) ist nicht missing', () => {
  const res = reconcileIds(['a', 'b'], ['a'], ['b']);
  assert.deepEqual(res.orphans, []);
  assert.deepEqual(res.missing, []);
});

test('reconcileIds: Alles passend ergibt zwei leere Listen', () => {
  const res = reconcileIds(['a', 'b'], ['a', 'b']);
  assert.deepEqual(res.orphans, []);
  assert.deepEqual(res.missing, []);
});

test('reconcileIds: Doppelte Kennungen erscheinen nur einmal', () => {
  const res = reconcileIds(['a', 'a', 'c', 'c'], ['b', 'b']);
  assert.deepEqual(res.orphans, ['b']);
  assert.deepEqual(res.missing, ['a', 'c']);
});
