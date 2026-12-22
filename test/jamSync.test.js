// Aufruf: node --test test/jamSync.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { clockOffset, correctionGap, expectedSeconds, freshWishes, hostMoved, hostReport, isStale, jamInsertIndex, leads, overdue, pace, retryWait, syncPlan } from '../web/src/jamSync.js';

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

test('syncPlan: Abweichung > 1 s -> seek', () => {
  const own = { trackId: 'a'.repeat(32), playing: true, position: 4.8 };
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
  const own = { trackId: 'a'.repeat(32), playing: true, position: 3.9 };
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

// Der Gastgeber spielt seit Dienstzeit 1000 ab Sekunde 60 einen Titel von 4 Minuten
const HOST = { track: { id: 'a'.repeat(32), durationMs: 240000 }, playing: true, at: 1000, positionMs: 60000 };

test('syncPlan: ein kleiner Sprung (2,4 s) zieht den Gast nach, ein Rest unter einer Sekunde nicht', () => {
  const own = { trackId: HOST.track.id, playing: true };
  assert.deepEqual(syncPlan({ ...own, position: 62.4 }, HOST, 0, 1000), { kind: 'seek', at: 60, play: true });
  assert.deepEqual(syncPlan({ ...own, position: 60.9 }, HOST, 0, 1000), { kind: 'none' });
});

test('overdue: längst nach dem Titelende ohne neue Meldung ist der Gastgeber weg, der Gast bleibt in Ruhe', () => {
  const end = 1000 + 180000;
  assert.equal(overdue(HOST, 0, end + 4000), false);
  assert.equal(overdue(HOST, 0, end + 6000), true);
  assert.equal(overdue(HOST, 10000, end + 6000), false, 'eigene Uhr geht 10 s vor');
  assert.equal(overdue({ ...HOST, playing: false }, 0, end + 60000), false);
  assert.deepEqual(syncPlan({ trackId: 'b'.repeat(32), playing: true, position: 5 }, HOST, 0, end + 6000), { kind: 'none' });
});

test('hostMoved: Titel, Pause und Sprung zählen, normales Weiterlaufen und neue Gäste nicht', () => {
  const later = (positionMs, more) => ({ ...HOST, at: 11000, positionMs, ...more });
  assert.equal(hostMoved(null, HOST), true);
  assert.equal(hostMoved(null, null), false);
  assert.equal(hostMoved(HOST, { ...HOST, members: [{ id: 'gast' }] }), false);
  assert.equal(hostMoved(HOST, later(70000)), false);
  assert.equal(hostMoved(HOST, later(72400)), true);
  assert.equal(hostMoved(HOST, later(70000, { playing: false })), true);
  assert.equal(hostMoved(HOST, later(70000, { track: { id: 'b'.repeat(32) } })), true);
});

test('correctionGap: vergebliches Nachspringen wird immer seltener, höchstens alle zwei Minuten', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(correctionGap), [8000, 16000, 32000, 64000, 120000, 120000, 120000]);
});

test('pace: Dauerspulen bleibt weit unter 120 Anfragen in der Minute, eine einzelne geht sofort', () => {
  assert.equal(pace([], 5000), 0);
  assert.equal(pace([1000], 60000), 0);
  assert.equal(pace([0], 100), 150);
  assert.equal(pace([0, 250, 500, 750], 1000), 0);
  assert.equal(pace([0, 250, 500, 750, 1000], 1000), 2000);
  assert.equal(pace([0, 8000, 8500, 9000, 9750], 10000), 0);
  // Wie in jam.js und Jam.jsx: warten, anfragen, die letzten zehn Zeiten merken
  let times = [];
  let t = 0;
  let sent = 0;
  while (sent <= 40) {
    t += pace(times, t);
    if (t >= 60000) break;
    times = [...times, t].slice(-10);
    sent += 1;
  }
  // Der Gastgeber hat zwei solche Ströme (Melden und Warten)
  assert.ok(sent * 2 <= 80, `${sent * 2} Anfragen in einer Minute`);
});

test('retryWait: bis zum siebten Fehler 3 s, danach 10 s; bei 429 gilt die Dienstangabe', () => {
  const offline = new Error('Kein Netz');
  for (let failures = 1; failures <= 7; failures += 1) {
    assert.equal(retryWait(failures, offline), 3000);
  }
  for (const failures of [8, 9, 20, 100]) {
    assert.equal(retryWait(failures, offline), 10000);
  }
  assert.equal(retryWait(8, { status: 503, retryAfter: 6 }), 10000);
  assert.equal(retryWait(1, { status: 429, retryAfter: 6 }), 6000);
  assert.equal(retryWait(8, { status: 429 }), 30000);
});

test('leads: nur das Gerät, das der Dienst nennt; bei einem älteren Dienst das, auf dem die Jam gestartet wurde', () => {
  assert.equal(leads({ isHost: true, device: 'pc' }, 'pc', false), true);
  assert.equal(leads({ isHost: true, device: 'pc' }, 'handy', true), false);
  assert.equal(leads({ isHost: true }, 'pc', true), true);
  assert.equal(leads({ isHost: true }, 'pc', false), false);
  assert.equal(leads({ isHost: false, device: 'pc' }, 'pc', true), false);
  assert.equal(leads(null, 'pc', true), false);
});

test('isStale: überholte Antworten derselben Jam gelten nicht', () => {
  const known = { id: 'x', version: 5, serverTime: 100 };
  assert.equal(isStale(known, { id: 'x', version: 4, serverTime: 200 }), true);
  assert.equal(isStale(known, { id: 'x', version: 5, serverTime: 90 }), true);
  assert.equal(isStale(known, { id: 'x', version: 5, serverTime: 110 }), false);
  assert.equal(isStale(known, { id: 'x', version: 6, serverTime: 90 }), false);
  assert.equal(isStale(known, { id: 'y', version: 1, serverTime: 0 }), false, 'andere Jam');
  assert.equal(isStale(null, known), false);
});
