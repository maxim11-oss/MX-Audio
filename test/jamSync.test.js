// Aufruf: node --test test/jamSync.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { clockOffset, expectedSeconds, syncPlan, jamInsertIndex, freshWishes, hostReport } from '../web/src/jamSync.js';

test('clockOffset: ohne Zahl = 0', () => {
  assert.equal(clockOffset(undefined, 1000), 0);
  assert.equal(clockOffset(null, 1000), 0);
  assert.equal(clockOffset('invalid', 1000), 0);
});

test('clockOffset: mit Zahl', () => {
  assert.equal(clockOffset(500, 1000), 500);
});

test('expectedSeconds: kein Track = 0', () => {
  assert.equal(expectedSeconds(null, 0, 1000), 0);
  assert.equal(expectedSeconds({}, 0, 1000), 0);
});

test('expectedSeconds: spielend mit Uhrabstand', () => {
  const now = { track: { durationMs: 10000 }, playing: true, at: 500, positionMs: 3000 };
  assert.equal(expectedSeconds(now, 200, 1000), 3.3); // 3000 + (1000 - 200 - 500) = 3300 => 3.3s
});

test('expectedSeconds: pausiert', () => {
  const now = { track: { durationMs: 10000 }, playing: false, at: 500, positionMs: 3000 };
  assert.equal(expectedSeconds(now, 200, 1000), 3); // Pausiert: die gemeldete Stelle
});

test('expectedSeconds: mit Dauer, überlaufend', () => {
  const now = { track: { durationMs: 5000 }, playing: true, at: 100, positionMs: 6000 };
  assert.equal(expectedSeconds(now, 0, 1000), 5); // Max 5s
});

test('syncPlan: anderer Titel -> load', () => {
  const own = { trackId: 'a'.repeat(32), playing: true, position: 5 };
  const now = { track: { id: 'b'.repeat(32), durationMs: 10000 }, playing: true, at: 100, positionMs: 3000 };
  const result = syncPlan(own, now, 0, 1000);
  assert.deepEqual(result, { kind: 'load', at: 3.9, play: true }); // 3000 + 900 ms
});

test('syncPlan: Abweichung > 3 s -> seek', () => {
  const own = { trackId: 'a'.repeat(32), playing: true, position: 1 };
  const now = { track: { id: 'a'.repeat(32), durationMs: 10000 }, playing: true, at: 100, positionMs: 5000 };
  const result = syncPlan(own, now, 0, 1000);
  assert.deepEqual(result, { kind: 'seek', at: 5.9, play: true });
});

test('syncPlan: gleich aber Pause-Unterschied -> pause', () => {
  const own = { trackId: 'a'.repeat(32), playing: true, position: 3 };
  const now = { track: { id: 'a'.repeat(32), durationMs: 10000 }, playing: false, at: 100, positionMs: 3000 };
  const result = syncPlan(own, now, 0, 1000);
  assert.deepEqual(result, { kind: 'pause' });
});

test('syncPlan: gleich aber Pause-Unterschied -> play', () => {
  const own = { trackId: 'a'.repeat(32), playing: false, position: 3 };
  const now = { track: { id: 'a'.repeat(32), durationMs: 10000 }, playing: true, at: 100, positionMs: 3000 };
  const result = syncPlan(own, now, 0, 1000);
  assert.deepEqual(result, { kind: 'play' });
});

test('syncPlan: alles gleich -> none', () => {
  const own = { trackId: 'a'.repeat(32), playing: true, position: 3 };
  const now = { track: { id: 'a'.repeat(32), durationMs: 10000 }, playing: true, at: 100, positionMs: 3000 };
  const result = syncPlan(own, now, 0, 1000);
  assert.deepEqual(result, { kind: 'none' });
});

test('syncPlan: now null -> none', () => {
  const own = { trackId: 'a'.repeat(32), playing: true, position: 3 };
  const result = syncPlan(own, null, 0, 1000);
  assert.deepEqual(result, { kind: 'none' });
});

test('jamInsertIndex: hinter laufendem Titel und hinter Einträgen mit jamBy', () => {
  const queue = [
    { id: '1' },
    { id: '2', jamBy: 'user1' },
    { id: '3', jamBy: 'user2' },
    { id: '4' }
  ];
  assert.equal(jamInsertIndex(queue, 0), 3); // nach 2 und 3
});

test('jamInsertIndex: index -1 -> 0', () => {
  const queue = [{ id: '1' }, { id: '2' }];
  assert.equal(jamInsertIndex(queue, -1), 0);
});

test('freshWishes: filtert bekannte Schlüssel', () => {
  const queue = [
    { key: 'key1', title: 'Wish 1' },
    { key: 'key2', title: 'Wish 2' },
    { key: 'key3', title: 'Wish 3' }
  ];
  const known = new Set(['key1', 'key3']);
  const result = freshWishes(queue, known);
  assert.deepEqual(result, [{ key: 'key2', title: 'Wish 2' }]);
});

test('freshWishes: leere Liste', () => {
  const result = freshWishes([], new Set());
  assert.deepEqual(result, []);
});

test('hostReport: lokaler Titel -> null', () => {
  const track = { id: 'a'.repeat(32), local: true, name: 'Track', artist: 'Artist' };
  const result = hostReport(track);
  assert.equal(result, null);
});

test('hostReport: Spotify-Titel -> null', () => {
  const track = { id: 'a'.repeat(32), spotify: true, name: 'Track', artist: 'Artist' };
  const result = hostReport(track);
  assert.equal(result, null);
});

test('hostReport: ungültige ID -> null', () => {
  const track = { id: 'invalid-id', name: 'Track', artist: 'Artist' };
  const result = hostReport(track);
  assert.equal(result, null);
});

test('hostReport: gültiger Titel', () => {
  const track = { id: 'a'.repeat(32), name: 'Track', artist: 'Artist', durationMs: 15000 };
  const nextTrack = { id: 'b'.repeat(32), name: 'Next Track', artist: 'Next Artist' };
  const result = hostReport(track, nextTrack, true, 2.5);
  assert.deepEqual(result, {
    track: { id: 'a'.repeat(32), name: 'Track', artist: 'Artist', imageId: null, durationMs: 15000 },
    next: { id: 'b'.repeat(32), name: 'Next Track', artist: 'Next Artist', imageId: null, durationMs: 0 },
    positionMs: 2500,
    playing: true
  });
});

test('hostReport: ohne gültigen nächsten Titel ist next null', () => {
  const track = { id: 'a'.repeat(32), name: 'Track', artist: 'Artist' };
  assert.equal(hostReport(track, null, true, 2.5).next, null);
  assert.equal(hostReport(track, { id: 'b'.repeat(32), local: true }, true, 2.5).next, null);
  assert.equal(hostReport(track, null, false, 1.2345).positionMs, 1235);
});
