import test from 'node:test';
import assert from 'node:assert/strict';
import { activeDevice, addHold, applyHold, castWindow, createStartDetector, GAP, HOLD_MS, keepSame, optimisticQueue, optimisticStep, prepareQueueTracks, queueSignature, queueTargetIndex, standToTake, STAND_MARGIN, tapAction, upcomingShort } from '../web/src/devicesClaim.js';

test('erstes Abspielen zaehlt, laufende Wiedergabe nicht noch einmal', () => {
  const started = createStartDetector();
  assert.equal(started(false, 0), false);
  assert.equal(started(true, 1000), true);
  assert.equal(started(true, 2000), false);
});

test('kurze Luecke beim Titelwechsel zaehlt nicht', () => {
  const started = createStartDetector();
  started(true, 0);
  started(false, 10000);
  assert.equal(started(true, 10000 + GAP - 1), false);
});

test('nach laengerer Pause zaehlt Weiter wieder', () => {
  const started = createStartDetector();
  started(true, 0);
  started(false, 10000);
  assert.equal(started(false, 11000), false);
  assert.equal(started(true, 10000 + GAP), true);
});

test('Ausschnitt der Warteschlange behaelt den gewaehlten Titel', () => {
  const list = Array.from({ length: 300 }, (_, i) => i);
  const part = castWindow(list, 150, 100, (x) => x);
  assert.equal(part.queue.length, 100);
  assert.equal(part.queue[part.index], 150);
  assert.equal(castWindow(list, 299, 100, (x) => x).queue.at(-1), 299);
});

test('nicht uebertragbare Titel fallen weg, der gewaehlte darf keiner sein', () => {
  const map = (x) => (x % 2 ? x : null);
  assert.deepEqual(castWindow([0, 1, 2, 3], 3, 100, map), { queue: [1, 3], index: 1 });
  assert.equal(castWindow([0, 1, 2, 3], 2, 100, map), null);
});

test('Titel fuer die Warteschlange eines anderen Geraets: Spotify faellt weg, hoechstens limit', () => {
  const map = (x) => (x % 5 ? x : null);
  assert.deepEqual(prepareQueueTracks([1, 2, 5, 3], map, 100), { tracks: [1, 2, 3], skipped: 1 });
  assert.equal(prepareQueueTracks([1, 2, 3, 4], map, 2).tracks.length, 2);
  assert.deepEqual(prepareQueueTracks([5], map, 100), { tracks: [], skipped: 1 });
});

test('kommende Titel in Kurzform: lueckenlos, begrenzt, ohne Spotify', () => {
  const list = [{ id: 'a', name: 'A' }, ...Array.from({ length: 40 }, (_, i) => ({ id: `t${i}`, name: 'N'.repeat(200), artist: 'K', extra: 1 }))];
  const short = upcomingShort(list, 0, 30, 1e6);
  assert.equal(short.length, 30);
  assert.equal(short[0].id, 't0');
  assert.equal(short[0].name.length, 80);
  assert.equal('extra' in short[0], false);
  // Das Budget schneidet ab
  assert.ok(upcomingShort(list, 0, 30, 1000).length < 10);
  // Beim Spotify-Titel ist Schluss, auch wenn danach noch normale kommen
  assert.deepEqual(upcomingShort([{ id: 'a' }, { id: 'b' }, { id: 'c', spotify: true }, { id: 'd' }], 0).map((t) => t.id), ['b']);
  assert.deepEqual(upcomingShort([{ id: 'a' }], 0), []);
});

test('Signatur der Warteschlange aendert sich nur bei den ersten Titeln', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}` }));
  assert.equal(queueSignature(undefined), '');
  assert.equal(queueSignature(ids(10)), queueSignature(ids(10).map((t, i) => (i === 9 ? { id: 'x' } : t))));
  assert.notEqual(queueSignature(ids(10)), queueSignature(ids(9)));
  assert.notEqual(queueSignature(ids(10)), queueSignature([{ id: 'x' }, ...ids(10).slice(1)]));
});

test('Sprung und Entfernen treffen nur, wenn dort noch dieser Titel steht', () => {
  const queue = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  assert.equal(queueTargetIndex(queue, 1, { id: 'd', offset: 2 }), 3);
  assert.equal(queueTargetIndex(queue, 1, { id: 'd', offset: 1 }), -1);
  assert.equal(queueTargetIndex(queue, 1, { id: 'a', offset: -1 }), 0);
  assert.equal(queueTargetIndex(queue, 1, { id: 'x', offset: 5 }), -1);
  assert.equal(queueTargetIndex(queue, 3, { id: 'd', offset: 1 }), -1);
  assert.equal(queueTargetIndex(queue, 1, { id: 'c' }), -1);
  assert.equal(queueTargetIndex(queue, 1, null), -1);
});

test('Stelle uebernehmen: nur wenn ein pausiertes Geraet juenger gespielt hat', () => {
  const other = (id, extra) => ({ id, name: id, track: { id: 'x', name: 'N' }, playing: false, ...extra });
  // Nie hier gespielt: der Stand des anderen gilt
  assert.equal(standToTake([other('pc', { playedAgo: 60000 })], null)?.id, 'pc');
  // Hier juenger gespielt: kein Uebernehmen
  assert.equal(standToTake([other('pc', { playedAgo: 60000 })], 10000), null);
  // Dort juenger gespielt, aber knapp (unter dem Abstand): kein Uebernehmen
  assert.equal(standToTake([other('pc', { playedAgo: 10000 })], 10000 + STAND_MARGIN - 1), null);
  assert.equal(standToTake([other('pc', { playedAgo: 10000 })], 10000 + STAND_MARGIN + 1)?.id, 'pc');
  // Das juengste Geraet gewinnt
  assert.equal(standToTake([other('a', { playedAgo: 50000 }), other('b', { playedAgo: 20000 })], null).id, 'b');
  // Alter Dienst (kein playedAgo), kein Titel, keine Kennung: alles wie heute
  assert.equal(standToTake([other('pc')], null), null);
  assert.equal(standToTake([other('pc', { playedAgo: null })], null), null);
  assert.equal(standToTake([other('pc', { playedAgo: 1, track: null })], null), null);
  assert.equal(standToTake([other('pc', { playedAgo: 1, track: { name: 'N' } })], null), null);
  // Spielt dort etwas, gilt das bisherige Verhalten
  assert.equal(standToTake([other('pc', { playedAgo: 1, playing: true })], null), null);
  assert.equal(standToTake([], null), null);
  // Die Liste war schon aelter: die Zeiten wandern mit
  assert.equal(standToTake([other('pc', { playedAgo: 1000 })], 30000, 40000), null);
});

test('aktives Geraet: verbundenes zuerst, sonst das spielende, solange hier nichts laeuft', () => {
  const others = [{ id: 'a', playing: false }, { id: 'b', playing: true }];
  assert.equal(activeDevice(others, 'a', false).id, 'a');
  assert.equal(activeDevice(others, 'a', true).id, 'a');
  assert.equal(activeDevice(others, null, false).id, 'b');
  assert.equal(activeDevice(others, null, true), null);
  assert.equal(activeDevice(others, 'weg', true), null);
  assert.equal(activeDevice(undefined, null, false), null);
});

test('Tipp in der Geraeteliste: von hier auf ein Geraet, sonst nur verbinden', () => {
  assert.equal(tapAction({ tapped: 'pc', active: null, canCast: true }), 'cast');
  assert.equal(tapAction({ tapped: 'pc', active: null, canCast: false }), 'connect');
  assert.equal(tapAction({ tapped: 'self', active: null, canCast: true }), 'none');
});

test('Tipp in der Geraeteliste: anderes Geraet aktiv, dann zieht es um', () => {
  const active = { id: 'pc', hasTrack: true };
  assert.equal(tapAction({ tapped: 'self', active, canCast: false }), 'pull');
  assert.equal(tapAction({ tapped: 'tablet', active, canCast: true }), 'handoff');
  assert.equal(tapAction({ tapped: 'pc', active, canCast: true }), 'none');
});

test('Tipp in der Geraeteliste: verbundenes Geraet ohne Titel', () => {
  const active = { id: 'pc', hasTrack: false };
  assert.equal(tapAction({ tapped: 'self', active, canCast: true }), 'disconnect');
  assert.equal(tapAction({ tapped: 'tablet', active, canCast: false }), 'connect');
  assert.equal(tapAction({ tapped: 'tablet', active, canCast: true }), 'cast');
});

test('optimistisches Weiter: naechster Titel steht sofort da, Warteschlange kuerzer', () => {
  const device = {
    track: { id: 'a', name: 'Eins', artist: 'X', album: 'Alb', albumId: 'al1', imageId: 'i1' },
    duration: 200,
    upcoming: [{ id: 'b', name: 'Zwei', artist: 'Y', albumId: 'al2', artistId: 'ar2', imageId: 'i2', durationMs: 180000 }, { id: 'c', name: 'Drei', artist: 'Z' }],
  };
  const step = optimisticStep(device, 'next');
  assert.equal(step.position, 0);
  assert.equal(step.track.name, 'Zwei');
  assert.equal(step.track.id, 'b');
  assert.equal(step.track.album, '');
  assert.equal(step.duration, 180);
  assert.deepEqual(step.upcoming.map((t) => t.id), ['c']);
  assert.equal(device.upcoming.length, 2);
});

test('optimistisches Weiter: ohne Warteschlange nur die Stelle, Zurueck immer nur die Stelle', () => {
  const device = { track: { name: 'Eins', artist: 'X' }, duration: 200 };
  assert.deepEqual(optimisticStep(device, 'next'), { position: 0 });
  assert.deepEqual(optimisticStep({ ...device, upcoming: [] }, 'next'), { position: 0 });
  assert.deepEqual(optimisticStep({ ...device, upcoming: [{ id: 'b', name: 'B', artist: 'Y' }] }, 'previous'), { position: 0 });
  assert.equal(optimisticStep(device, 'pause'), null);
  assert.equal(optimisticStep({ track: null }, 'next'), null);
});

// ── Vorgriff halten (MX Connect) ─────────────────────────────
const t = (id) => ({ id, name: id, artist: 'x', durationMs: 200000 });
const pcAt = (id, rest, extra = {}) => ({ id: 'pc', playing: true, position: 10, duration: 200, volume: 0.5, shuffle: false, repeat: 'off', track: t(id), upcoming: rest.map(t), ...extra });

test('Vorgriff: eine Abfrage mit dem alten Stand wirft die Anzeige nicht zurück, die Bestätigung löst ihn', () => {
  const before = pcAt('a', ['b', 'c']);
  const hold = addHold(null, optimisticStep(before, 'next'), 1000);
  const stale = applyHold(pcAt('a', ['b', 'c']), hold, 1350);
  assert.equal(stale.device.track.id, 'b');
  assert.deepEqual(stale.device.upcoming.map((x) => x.id), ['c']);
  assert.ok(stale.hold);
  const fresh = applyHold(pcAt('b', ['c'], { position: 0.4 }), hold, 2000);
  assert.equal(fresh.hold, null);
  assert.equal(fresh.device.position, 0.4);
  // Kommt nie eine Bestätigung, gilt nach der Frist wieder, was das Gerät meldet
  assert.equal(applyHold(pcAt('a', ['b', 'c']), hold, 1000 + HOLD_MS).device.track.id, 'a');
});

test('Vorgriff: mehrere Befehle schnell hintereinander zählen zusammen, die Stelle läuft weiter', () => {
  const one = { ...pcAt('a', ['b', 'c']), ...optimisticStep(pcAt('a', ['b', 'c']), 'next') };
  let hold = addHold(null, optimisticStep(pcAt('a', ['b', 'c']), 'next'), 0);
  hold = addHold(hold, optimisticStep(one, 'next'), 300);
  // Das Gerät hat erst den ersten Befehl ausgeführt
  assert.equal(applyHold(pcAt('b', ['c']), hold, 500).device.track.id, 'c');
  hold = addHold(hold, { shuffle: true }, 2300);
  const { device } = applyHold(pcAt('b', ['c']), hold, 2800);
  assert.equal(Math.round(device.position * 10) / 10, 2.5);
});

test('Vorgriff: Pause gilt sofort, Lautstärke und Spulen bis der Wert ankommt', () => {
  const paused = applyHold(pcAt('a', []), addHold(null, { playing: false }, 0), 200);
  assert.equal(paused.device.playing, false);
  assert.equal(applyHold(pcAt('a', [], { playing: false }), addHold(null, { playing: false }, 0), 200).hold, null);
  assert.equal(applyHold(pcAt('a', []), addHold(null, { position: 90 }, 0), 1000).device.position, 91);
  assert.equal(applyHold(pcAt('a', [], { position: 91.5 }), addHold(null, { position: 90 }, 0), 1000).hold, null);
  assert.equal(applyHold(pcAt('a', []), addHold(null, { volume: 0.9 }, 0), 100).device.volume, 0.9);
});

test('Warteschlange im Vorgriff: entfernen, verschieben, springen, leeren, einreihen', () => {
  const device = pcAt('a', ['b', 'c', 'd']);
  const order = (guess) => guess.upcoming.map((x) => x.id).join('');
  assert.equal(order(optimisticQueue(device, 'removeFromQueue', { id: 'c', offset: 2 })), 'bd');
  assert.equal(order(optimisticQueue(device, 'moveInQueue', { id: 'd', offset: 3, to: 1 })), 'dbc');
  assert.equal(order(optimisticQueue(device, 'moveInQueue', { id: 'b', offset: 1, to: 3 })), 'cdb');
  assert.equal(order(optimisticQueue(device, 'clearQueue')), '');
  assert.equal(order(optimisticQueue(device, 'queueNext', { tracks: [t('x')] })), 'xbcd');
  assert.equal(order(optimisticQueue(device, 'queueAdd', { tracks: [t('x')] })), 'bcdx');
  const jump = optimisticQueue(device, 'jumpTo', { id: 'c', offset: 2 });
  assert.equal(jump.track.id, 'c');
  assert.equal(order(jump), 'd');
  assert.equal(optimisticQueue({ track: t('a') }, 'clearQueue'), null);
});

test('Gleiche Titel und Warteschlangen behalten ihr Objekt', () => {
  const old = pcAt('a', ['b']);
  const next = keepSame(pcAt('a', ['b'], { position: 12 }), old);
  assert.equal(next.track, old.track);
  assert.equal(next.upcoming, old.upcoming);
  assert.equal(next.position, 12);
  assert.notEqual(keepSame(pcAt('a', ['c']), old).upcoming, old.upcoming);
});
