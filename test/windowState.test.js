import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { answerWithin, fitBounds, readState, writeState } from '../server/windowState.js';

const desk = { x: 0, y: 0, width: 1920, height: 1040 };

test('unbrauchbare window.json zählt als nichts gemerkt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fenster-'));
  const file = path.join(dir, 'window.json');
  assert.deepEqual(readState(file), {});
  for (const text of ['', 'null', '[]', '5', '{"bounds":{"x":1']) {
    fs.writeFileSync(file, text);
    assert.deepEqual(readState(file), {}, text);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Speichern tauscht die Datei am Stück; scheitert es, bleibt der alte Stand', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fenster-'));
  const file = path.join(dir, 'window.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  writeState(file, { maximized: true });
  assert.deepEqual(readState(file), { maximized: true });
  assert.deepEqual(fs.readdirSync(dir), ['window.json']);
  const rename = t.mock.method(fs, 'renameSync', (source, target) => {
    assert.equal(target, file);
    assert.deepEqual(readState(source), { maximized: false });
    assert.deepEqual(readState(file), { maximized: true });
    throw Object.assign(new Error('Tausch fehlgeschlagen'), { code: 'EIO' });
  });
  assert.throws(() => writeState(file, { maximized: false }), { code: 'EIO' });
  assert.equal(rename.mock.callCount(), 1);
  assert.deepEqual(readState(file), { maximized: true });
});

test('Fenster vom größeren Bildschirm wird verkleinert, unerreichbare Lage verworfen', () => {
  const fits = { x: 100, y: 80, width: 1200, height: 800 };
  assert.deepEqual(fitBounds(fits, desk), fits);
  assert.deepEqual(fitBounds({ x: 0, y: 0, width: 3840, height: 2160 }, desk), desk, 'Größe vom Fernseher');
  assert.deepEqual(fitBounds({ x: 200, y: 50, width: 2500, height: 800 }, desk), { x: 0, y: 50, width: 1920, height: 800 });
  assert.equal(fitBounds({ x: 2500, y: 100, width: 1200, height: 800 }, desk), null, 'Bildschirm rechts ist weg');
  assert.equal(fitBounds({ x: 100, y: -900, width: 1200, height: 800 }, desk), null, 'Titelleiste unerreichbar');
  assert.equal(fitBounds({ x: 1, y: 2, width: 3 }, desk), null);
  assert.equal(fitBounds(undefined, desk), null);
  const left = { x: -1920, y: 0, width: 1920, height: 1080 };
  assert.deepEqual(fitBounds({ x: -1800, y: 40, width: 1200, height: 800 }, left), { x: -1800, y: 40, width: 1200, height: 800 });
});

test('hängende Anzeige: nach der Frist gilt der Ersatz, sonst die Antwort', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let settled = false;
  const answer = answerWithin(new Promise(() => {}), 20, 'Ersatz').then((value) => {
    settled = true;
    return value;
  });
  t.mock.timers.tick(19);
  await new Promise(setImmediate);
  assert.equal(settled, false);
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(settled, true);
  assert.equal(await answer, 'Ersatz');
  assert.equal(await answerWithin(Promise.resolve(false), 1000, null), false);
});
