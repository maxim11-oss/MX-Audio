// Aufruf: node --test test/volumeKeys.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { remoteLevel, setRemoteVolume, stepVolume } from '../web/src/native/volumeKeys.js';

test('remoteLevel macht aus 0–1 eine ganze Stufe 0–100 für Android', () => {
  assert.equal(remoteLevel(0), 0);
  assert.equal(remoteLevel(1), 100);
  assert.equal(remoteLevel(0.35), 35);
  assert.equal(remoteLevel(0.004), 0);
  assert.equal(remoteLevel(0.005), 1);
  assert.equal(remoteLevel(0.333), 33);
  // Außerhalb der Grenzen bleibt es am Rand
  assert.equal(remoteLevel(-0.2), 0);
  assert.equal(remoteLevel(1.7), 100);
});

test('remoteLevel ohne gültigen Wert nimmt die Mitte', () => {
  for (const value of [undefined, null, NaN, Infinity, -Infinity, '0.4']) assert.equal(remoteLevel(value), 50, String(value));
});

test('ein Tastendruck ist im Regler von Android genau 5 Stufen', () => {
  for (let level = 0; level <= 95; level += 5) {
    const volume = level / 100;
    assert.equal(remoteLevel(stepVolume(volume, 'up')), level + 5, `hoch ab ${level}`);
    assert.equal(remoteLevel(stepVolume((level + 5) / 100, 'down')), level, `runter ab ${level + 5}`);
  }
  // Am Rand bleibt es stehen
  assert.equal(stepVolume(1, 'up'), 1);
  assert.equal(stepVolume(0, 'down'), 0);
  assert.equal(stepVolume(0.98, 'up'), 1);
});

test('setRemoteVolume tut außerhalb der App nichts und wirft nicht', async () => {
  await setRemoteVolume(true, 0.5);
  await setRemoteVolume(false);
});
