// Aufruf: node --test test/downloadSpace.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESERVE_BYTES, backoffDelay, classifyDownloadError, estimateBytes, freeBytes, hasSpace } from '../web/src/downloadSpace.js';

test('Größe wird aus den Jellyfin-Daten, sonst aus der Länge geschätzt', () => {
  assert.equal(estimateBytes({ size: 7_000_000, durationMs: 1000 }, 'small'), 7_000_000);
  assert.equal(estimateBytes({ durationMs: 195_000 }, 'small'), 6_240_000);
  assert.ok(estimateBytes({ durationMs: 195_000 }, 'original') > 6_240_000);
  assert.equal(estimateBytes({ durationMs: 0 }, 'small'), 0);
  assert.equal(estimateBytes(null, 'small'), 0);
});

test('Platzprüfung rechnet die Reserve mit', () => {
  assert.equal(hasSpace({ free: 100e6, needed: 6e6 }), true);
  assert.equal(hasSpace({ free: 6e6 + RESERVE_BYTES - 1, needed: 6e6 }), false);
  assert.equal(hasSpace({ free: 6e6 + RESERVE_BYTES, needed: 6e6 }), true);
  assert.equal(hasSpace({ free: 0, needed: 0 }), false);
  // Der Browser nennt keinen Wert: nicht blockieren
  assert.equal(hasSpace({ free: null, needed: 6e6 }), true);
  assert.equal(hasSpace({ free: undefined, needed: 6e6 }), true);
});

test('freier Platz aus storage.estimate()', () => {
  assert.equal(freeBytes({ quota: 1000, usage: 400 }), 600);
  assert.equal(freeBytes({ quota: 1000, usage: 1200 }), 0);
  assert.equal(freeBytes({ quota: 0, usage: 0 }), null);
  assert.equal(freeBytes({}), null);
  assert.equal(freeBytes(undefined), null);
});

test('Fehlerarten werden getrennt erkannt', () => {
  assert.equal(classifyDownloadError(Object.assign(new Error('x'), { name: 'QuotaExceededError' })), 'space');
  assert.equal(classifyDownloadError({ name: 'DOMException', code: 22 }), 'space');
  assert.equal(classifyDownloadError(new Error('write failed: No space left on device')), 'space');
  assert.equal(classifyDownloadError({ code: 'ENOSPC' }), 'space');
  assert.equal(classifyDownloadError(new TypeError('Failed to fetch')), 'network');
  assert.equal(classifyDownloadError(Object.assign(new Error('signal timed out'), { name: 'TimeoutError' })), 'network');
  assert.equal(classifyDownloadError(Object.assign(new Error('x'), { name: 'AbortError' })), 'network');
  assert.equal(classifyDownloadError(new Error('Jellyfin meldet 500')), 'server');
  assert.equal(classifyDownloadError(new Error('Das ist keine Musik.')), 'server');
  assert.equal(classifyDownloadError(new Error('Der Download ist abgerissen.')), 'server');
  assert.equal(classifyDownloadError(new Error('etwas ganz anderes')), 'other');
  assert.equal(classifyDownloadError(undefined), 'other');
});

test('Wartezeit wächst, ist gedeckelt und hat einen Zufallsanteil', () => {
  const mid = () => 0.5; // Faktor genau 1
  assert.equal(backoffDelay(0, { random: mid }), 15000);
  assert.equal(backoffDelay(1, { random: mid }), 30000);
  assert.equal(backoffDelay(2, { random: mid }), 60000);
  assert.equal(backoffDelay(50, { random: mid }), 10 * 60 * 1000);
  assert.equal(backoffDelay(-3, { random: mid }), 15000);
  assert.equal(backoffDelay(1, { random: () => 0 }), 22500);
  assert.equal(backoffDelay(1, { random: () => 0.999999 }), 37500);
});
