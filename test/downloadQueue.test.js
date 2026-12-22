// Aufruf: node --test test/downloadQueue.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TRIES, addedLater, nextJob, tryAgain } from '../web/src/downloadQueue.js';

const job = (id, more) => ({ track: { id }, manual: false, ...more });

test('Angetipptes kommt vor Automatischem, Laufendes nicht noch einmal', () => {
  const queue = [job('a'), job('b', { manual: true, busy: true }), job('c', { manual: true })];
  assert.equal(nextJob(queue).job.track.id, 'c');
  assert.equal(nextJob(queue.slice(0, 2)).job.track.id, 'a');
  assert.deepEqual(nextJob([]), { job: null, wait: null });
});

test('Im Mobilfunk mit „nur WLAN“: Favoriten warten, sperren aber den angetippten Titel nicht', () => {
  const queue = [job('a'), job('b', { manual: true })];
  assert.equal(nextJob(queue, { wifiOnly: true }).job.track.id, 'b');
  assert.deepEqual(nextJob([job('a')], { wifiOnly: true }), { job: null, wait: null });
});

test('Ein gescheiterter Titel wartet, hält andere nicht auf und gibt irgendwann auf', () => {
  const broken = job('a', { manual: true });
  assert.equal(tryAgain(broken, 15000, 1000), true);
  assert.equal(nextJob([broken, job('b')], { now: 2000 }).job.track.id, 'b');
  assert.deepEqual(nextJob([broken], { now: 2000 }), { job: null, wait: 14000 });
  assert.equal(nextJob([broken], { now: 16000 }).job, broken);
  let more = 0;
  while (tryAgain(broken, 1, 0)) more += 1;
  assert.equal(more, MAX_TRIES - 2);
});

test('Neu in der Playlist gilt als nicht angetippt, auch beim nächsten Abgleich noch', () => {
  const has = (id) => id === 'a';
  const before = { ids: ['a', 'b'] };
  assert.deepEqual(addedLater(before, ['a', 'b', 'c'], has), ['c']);
  assert.deepEqual(addedLater({ ids: ['a', 'b', 'c'], later: ['c'] }, ['a', 'b', 'c'], has), ['c']);
  assert.deepEqual(addedLater({ ids: ['a', 'b', 'c'], later: ['c'] }, ['a', 'b', 'c'], () => true), []);
  assert.deepEqual(addedLater(undefined, ['a'], () => false), []);
});
