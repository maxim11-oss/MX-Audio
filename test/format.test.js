// Aufruf: node --test test/format.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { serverTime } from '../web/src/format.js';

test('serverTime: ohne Zone gilt die Ortszeit, mit Zone die Zone', () => {
  assert.equal(serverTime('2026-11-30 20:05:12.0475856').getTime(), new Date(2026, 10, 30, 20, 5, 12, 47).getTime());
  assert.equal(serverTime('2026-07-01 20:05:12').getTime(), new Date(2026, 6, 1, 20, 5, 12).getTime());
  assert.equal(serverTime('2026-11-30T20:05:12Z').getTime(), Date.UTC(2026, 10, 30, 20, 5, 12));
  assert.ok(Number.isNaN(serverTime('').getTime()));
});
