// Aufruf: node --test test/privateSession.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSession, beginSession, extendSession, SESSION_HOURS } from '../web/src/privateSessionData.js';

const NOW = 1700000000000;
const HOUR = 60 * 60 * 1000;

test('readSession: mit JSON-Text', () => {
  const raw = JSON.stringify({ until: NOW + 1000, showNow: true, showRecent: false });
  const result = readSession(raw, NOW);
  assert.deepEqual(result, { until: NOW + 1000, showNow: true, showRecent: false, restore: true, expired: false });
});

test('readSession: mit Objekt', () => {
  const raw = { until: NOW + 2000, showNow: false, showRecent: true };
  const result = readSession(raw, NOW);
  assert.deepEqual(result, { until: NOW + 2000, showNow: false, showRecent: true, restore: true, expired: false });
});

test('readSession: kaputtes JSON (null)', () => {
  const raw = '{"invalid": json}';
  const result = readSession(raw, NOW);
  assert.strictEqual(result, null);
});

test('readSession: ohne until (null)', () => {
  const raw = { showNow: true };
  const result = readSession(raw, NOW);
  assert.strictEqual(result, null);
});

test('readSession: abgelaufen (expired true)', () => {
  const raw = { until: NOW - 1000, showNow: true, showRecent: false };
  const result = readSession(raw, NOW);
  assert.deepEqual(result, { until: NOW - 1000, showNow: true, showRecent: false, restore: true, expired: true });
});

test('readSession: abgelaufen (genau bei until === now)', () => {
  const raw = { until: NOW, showNow: true, showRecent: false };
  const result = readSession(raw, NOW);
  assert.deepEqual(result, { until: NOW, showNow: true, showRecent: false, restore: true, expired: true });
});

test('readSession: showNow fehlt → true', () => {
  const raw = { until: NOW + 1000, showRecent: false };
  const result = readSession(raw, NOW);
  assert.strictEqual(result.showNow, true);
});

test('readSession: showRecent fehlt → false', () => {
  const raw = { until: NOW + 1000, showNow: true };
  const result = readSession(raw, NOW);
  assert.strictEqual(result.showRecent, false);
});

test('beginSession: übernimmt showNow false und showRecent true aus dem Profil', () => {
  const profile = { showNow: false, showRecent: true };
  const result = beginSession(profile, NOW);
  assert.deepEqual(result, { until: NOW + SESSION_HOURS * HOUR, showNow: false, showRecent: true, restore: true });
});

test('beginSession: ohne Profil showNow true/showRecent false', () => {
  const result = beginSession(null, NOW);
  assert.deepEqual(result, { until: NOW + SESSION_HOURS * HOUR, showNow: true, showRecent: false, restore: false });
});

test('extendSession: behält showNow/showRecent und setzt until neu', () => {
  const session = { until: NOW - 1000, showNow: false, showRecent: true };
  const result = extendSession(session, NOW);
  assert.deepEqual(result, { until: NOW + SESSION_HOURS * HOUR, showNow: false, showRecent: true });
});

test('readSession: restore false bleibt erhalten (ohne Profil begonnen)', () => {
  assert.equal(readSession({ until: NOW + 1000, restore: false }, NOW).restore, false);
});
