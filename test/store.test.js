// Aufruf: node --test test/store.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../server/store.js';

const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mx-store-'));
const file = (dir) => path.join(dir, 'musikapp.json');
const quiet = (run) => {
  const error = console.error;
  console.error = () => {};
  try {
    return run();
  } finally {
    console.error = error;
  }
};

test('speichert und liest wieder', () => {
  const dir = fresh();
  const store = new Store(dir);
  store.data.jellyfin = { token: 't' };
  store.save();
  assert.equal(new Store(dir).data.jellyfin.token, 't');
  assert.equal(fs.statSync(file(dir)).mode & 0o777, 0o600);
  assert.equal(fs.existsSync(`${file(dir)}.tmp`), false);
});

test('leere oder zerschossene Datei: Rückfall auf die Sicherung, Original bleibt liegen', () => {
  for (const broken of ['', '{"jellyfin": {"tok', 'null', '[]', '\0\0\0\0']) {
    const dir = fresh();
    const store = new Store(dir);
    store.data.jellyfin = { token: 't' };
    store.save();
    fs.writeFileSync(file(dir), broken);
    const again = quiet(() => new Store(dir));
    assert.equal(again.data.jellyfin?.token, 't', JSON.stringify(broken));
    assert.equal(JSON.parse(fs.readFileSync(file(dir), 'utf8')).jellyfin.token, 't');
    assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.defekt-')).length, 1);
  }
});

test('Datei und Sicherung kaputt: die App startet leer statt gar nicht', () => {
  const dir = fresh();
  fs.writeFileSync(file(dir), '{');
  fs.writeFileSync(`${file(dir)}.bak`, '{');
  const store = quiet(() => new Store(dir));
  assert.equal(store.data.jellyfin, null);
  assert.deepEqual(store.data.imports, {});
});

test('nach dem Abmelden steht auch in der Sicherung kein Zugang mehr', () => {
  const dir = fresh();
  const store = new Store(dir);
  store.data.jellyfin = { token: 'geheim' };
  store.save();
  store.data.jellyfin = null;
  store.save();
  for (const name of fs.readdirSync(dir)) assert.equal(fs.readFileSync(path.join(dir, name), 'utf8').includes('geheim'), false, name);
});

test('nicht lesbar ist nicht kaputt: nichts überschreiben', { skip: process.getuid?.() === 0 || process.platform === 'win32' }, () => {
  const dir = fresh();
  new Store(dir).save();
  fs.chmodSync(file(dir), 0);
  assert.throws(() => new Store(dir), /lässt sich nicht lesen/);
  fs.chmodSync(file(dir), 0o600);
  assert.equal(fs.readdirSync(dir).some((f) => f.includes('.defekt-')), false);
});
