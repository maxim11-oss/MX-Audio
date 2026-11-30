// Aufruf: node --test test/playTrouble.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SKIPS, RETRY_MS, nextPlayable, nextStep, troubleKind } from '../web/src/playTrouble.js';

test('troubleKind trennt Netz von kaputter Datei', () => {
  assert.equal(troubleKind(2, 200), 'network');
  for (const status of [null, undefined, 408, 429, 500, 502, 503]) assert.equal(troubleKind(4, status), 'network', String(status));
  for (const status of [401, 404, 410, 416]) assert.equal(troubleKind(4, status), 'file', String(status));
  for (const status of [200, 206]) assert.equal(troubleKind(4, status), 'unclear');
  assert.equal(troubleKind(3, 206), 'unclear');
});

test('nextStep: Netz wird erneut versucht, dann angehalten', () => {
  RETRY_MS.forEach((delay, tries) => assert.deepEqual(nextStep({ kind: 'network', wants: true, tries }), { action: 'retry', delay }));
  assert.equal(nextStep({ kind: 'network', wants: true, tries: RETRY_MS.length }).action, 'stop');
});

test('nextStep: kaputte Titel werden übersprungen, aber nicht endlos', () => {
  for (let skips = 0; skips < MAX_SKIPS; skips++) assert.equal(nextStep({ kind: 'file', wants: true, skips, hasNext: true }).action, 'skip');
  assert.equal(nextStep({ kind: 'file', wants: true, skips: MAX_SKIPS, hasNext: true }).action, 'stop');
  assert.equal(nextStep({ kind: 'file', wants: true, hasNext: false }).action, 'stop');
});

test('nextStep: ein Aussetzer bekommt einen zweiten Versuch, danach gilt die Datei als kaputt', () => {
  assert.equal(nextStep({ kind: 'unclear', wants: true, hasNext: true }).action, 'retry');
  assert.equal(nextStep({ kind: 'unclear', wants: true, tries: 1, hasNext: true }).action, 'skip');
  assert.equal(nextStep({ kind: 'unclear', wants: true, tries: 1, hasNext: false }).action, 'stop');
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
