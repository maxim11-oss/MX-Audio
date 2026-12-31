// Aufruf: node --test test/nativeFiles.test.js
// Dateien des Server-Teils am Handy (web/src/native/files.js): Ein Speichern über .tmp ist genau ein Schreibvorgang.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const memory = new Map();
const setItemKeys = [];
let storageFull = false;

globalThis.localStorage = {
  getItem(key) {
    return memory.get(key) ?? null;
  },
  setItem(key, value) {
    setItemKeys.push(key);
    if (storageFull) throw new Error('Speicher voll');
    memory.set(key, String(value));
  },
  removeItem(key) {
    memory.delete(key);
  },
};

const { readFileSync, writeFileSync, renameSync } = await import('../web/src/native/node/fs.js');

test('Die temporäre Datei bleibt im Arbeitsspeicher und wird erst beim Umbenennen gespeichert', () => {
  const tempFile = '/data/a.json.tmp';
  const file = '/data/a.json';
  const text = '{"stand":"neu"}';
  setItemKeys.length = 0;

  writeFileSync(tempFile, text);
  assert.deepEqual(setItemKeys, []);
  assert.equal(readFileSync(tempFile), text);

  renameSync(tempFile, file);

  assert.deepEqual(setItemKeys, ['musikapp.file:/data/a.json']);
  assert.equal(readFileSync(file), text);
  assert.throws(() => readFileSync(tempFile), { code: 'ENOENT' });
});

test('Bei vollem Speicher meldet das Umbenennen ENOSPC und der alte Stand bleibt lesbar', () => {
  const file = '/data/b.json';
  const tempFile = `${file}.tmp`;
  const oldText = '{"stand":"alt"}';

  writeFileSync(file, oldText);
  storageFull = true;
  try {
    writeFileSync(tempFile, '{"stand":"neu"}');
    assert.throws(() => renameSync(tempFile, file), { code: 'ENOSPC' });
  } finally {
    storageFull = false;
  }

  assert.equal(localStorage.getItem('musikapp.file:/data/b.json'), oldText);
  assert.equal(readFileSync(file), oldText);
});

test('Das Umbenennen in eine Defektdatei speichert den Inhalt und entfernt das Original', () => {
  const file = '/data/a.json';
  const renamedFile = '/data/a.json.defekt-1';
  const text = '{defekt';

  writeFileSync(file, text);
  setItemKeys.length = 0;

  renameSync(file, renamedFile);

  assert.deepEqual(setItemKeys, ['musikapp.file:/data/a.json.defekt-1']);
  assert.equal(localStorage.getItem('musikapp.file:/data/a.json.defekt-1'), text);
  assert.equal(readFileSync(renamedFile), text);
  assert.equal(localStorage.getItem('musikapp.file:/data/a.json'), null);
  assert.throws(() => readFileSync(file), { code: 'ENOENT' });
});
