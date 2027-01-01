// Aufruf: node --test test/playTrouble.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOAD_STUCK_MS, MAX_SKIPS, MAX_TRIES, RETRY_MS, frozenStep, frozenWatch, loadStuckWatch, seekStuckWatch, nextPlayable, nextStep, troubleKind } from '../web/src/playTrouble.js';

test('troubleKind trennt Netz von kaputter Datei', () => {
  assert.equal(troubleKind(2, 200), 'network');
  for (const status of [null, undefined, 408, 429, 500, 502, 503]) assert.equal(troubleKind(4, status), 'network', String(status));
  for (const status of [401, 404, 410, 416]) assert.equal(troubleKind(4, status), 'file', String(status));
  for (const status of [200, 206]) assert.equal(troubleKind(4, status), 'unclear');
  assert.equal(troubleKind(3, 206), 'unclear');
});

test('nextStep: Netz wird gut eine halbe Stunde lang erneut versucht, dann angehalten', () => {
  RETRY_MS.forEach((delay, tries) => assert.deepEqual(nextStep({ kind: 'network', wants: true, tries }), { action: 'retry', delay }));
  let waited = 0;
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const step = nextStep({ kind: 'network', wants: true, tries });
    assert.equal(step.action, 'retry', String(tries));
    waited += step.delay;
  }
  assert.ok(waited > 25 * 60_000 && waited < 45 * 60_000, `${waited / 60_000} Minuten`);
  assert.equal(nextStep({ kind: 'network', wants: true, tries: MAX_TRIES }).action, 'stop');
});

test('nextStep: kaputte Titel werden übersprungen, aber nicht endlos', () => {
  for (let skips = 0; skips < MAX_SKIPS; skips++) assert.equal(nextStep({ kind: 'file', wants: true, skips, hasNext: true }).action, 'skip');
  assert.equal(nextStep({ kind: 'file', wants: true, skips: MAX_SKIPS, hasNext: true }).action, 'stop');
  assert.equal(nextStep({ kind: 'file', wants: true, hasNext: false }).action, 'stop');
});

test('nextStep: ein Aussetzer bekommt einen zweiten Versuch, danach gilt die Datei als kaputt', () => {
  assert.equal(nextStep({ kind: 'unclear', wants: true, hasNext: true }).action, 'retry');
  assert.equal(nextStep({ kind: 'unclear', wants: true, tries: 1, last: 'unclear', hasNext: true }).action, 'skip');
  assert.equal(nextStep({ kind: 'unclear', wants: true, tries: 1, last: 'unclear', hasNext: false }).action, 'stop');
});

test('nextStep: Server kommt erst zur Nachfrage zurück, der Titel wird noch einmal geladen statt übersprungen', () => {
  for (const tries of [1, 2, 5]) assert.equal(nextStep({ kind: 'unclear', wants: true, tries, last: 'network', hasNext: true }).action, 'retry', String(tries));
});

test('nextStep: wer pausiert hat, wird nicht wieder angespielt', () => {
  for (const kind of ['network', 'file']) assert.deepEqual(nextStep({ kind, wants: false, hasNext: true }), { action: 'stop' });
});

test('nextPlayable findet den nächsten Titel ohne Netz', () => {
  const queue = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const only = (...ids) => (t) => ids.includes(t.id);
  assert.equal(nextPlayable(queue, 0, only('c')), 2);
  assert.equal(nextPlayable(queue, 2, only('a')), -1);
  assert.equal(nextPlayable(queue, 2, only('a'), true), 0);
  assert.equal(nextPlayable(queue, 1, only('b'), true), -1);
  assert.equal(nextPlayable([], 0, only('a'), true), -1);
});

// Stillstand (11.12.): Element spielt, hat Daten, aber die Zeit steht
const playingDeck = { wants: true, retrying: false, video: false, paused: false, ended: false, seeking: false, hasSrc: true, readyState: 4, currentTime: 0, duration: 281 };

test('frozenWatch: schaut nur hin, wenn gespielt werden soll und Daten da sind', () => {
  assert.equal(frozenWatch(playingDeck), true);
  for (const change of [{ wants: false }, { retrying: true }, { video: true }, { paused: true }, { ended: true }, { seeking: true }, { hasSrc: false }]) {
    assert.equal(frozenWatch({ ...playingDeck, ...change }), false, JSON.stringify(change));
  }
  // Lädt noch: das ist Sache von watchStall
  assert.equal(frozenWatch({ ...playingDeck, readyState: 2 }), false);
  assert.equal(frozenWatch({ ...playingDeck, readyState: 3 }), true);
  // Kurz vor dem Ende darf die Zeit stehen, ohne Länge wird trotzdem geschaut
  assert.equal(frozenWatch({ ...playingDeck, currentTime: 280.8 }), false);
  assert.equal(frozenWatch({ ...playingDeck, duration: NaN }), true);
});

test('frozenStep: ruhende Kette wecken, sonst neu laden', () => {
  assert.equal(frozenStep('suspended'), 'resume');
  assert.equal(frozenStep('interrupted'), 'resume');
  assert.equal(frozenStep('running'), 'reload');
  assert.equal(frozenStep('closed'), 'reload');
  assert.equal(frozenStep(null), 'reload');
});

// Hänger beim Nachladen (12.12., PC eines Freundes): Element soll spielen, wartet auf Daten, und es kommt nichts
test('loadStuckWatch: schaut nur hin, wenn gespielt werden soll und Daten fehlen', () => {
  const waiting = { ...playingDeck, readyState: 2, currentTime: 149.9, duration: 160 };
  assert.equal(loadStuckWatch(waiting), true);
  assert.equal(loadStuckWatch({ ...waiting, readyState: 1 }), true);
  for (const change of [{ wants: false }, { retrying: true }, { video: true }, { paused: true }, { ended: true }, { seeking: true }, { hasSrc: false }]) {
    assert.equal(loadStuckWatch({ ...waiting, ...change }), false, JSON.stringify(change));
  }
  // Volle Daten: das ist Sache von frozenWatch; beide schauen nie gleichzeitig
  for (const readyState of [3, 4]) {
    assert.equal(loadStuckWatch({ ...waiting, readyState }), false);
    assert.equal(frozenWatch({ ...waiting, readyState }), true);
  }
  assert.equal(frozenWatch(waiting), false);
  // Länger als der Wächter über „waiting“ wartet er nicht, kürzer als ein normaler Songstart auch nicht
  assert.ok(LOAD_STUCK_MS <= 20000 && LOAD_STUCK_MS >= 10000);
});

test('Nachladen bleibt beim Sprung an die alte Stelle hängen', () => {
  const stuck = { ...playingDeck, currentTime: 149.9, readyState: 1, seeking: true };
  assert.equal(seekStuckWatch(stuck), true);
  for (const change of [{ paused: true }, { wants: false }, { video: true }, { readyState: 4 }, { retrying: true }]) {
    assert.equal(seekStuckWatch({ ...stuck, ...change }), false);
  }
});
