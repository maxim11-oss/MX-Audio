import test from 'node:test';
import assert from 'node:assert/strict';
import { castWindow, createStartDetector, GAP, prepareQueueTracks, queueSignature, queueTargetIndex, standToTake, STAND_MARGIN, upcomingShort } from '../web/src/devicesClaim.js';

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
