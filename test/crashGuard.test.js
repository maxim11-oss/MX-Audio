// Aufruf: node --test test/crashGuard.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ERROR_KEY, createCrashLog, createRestartLimiter, describeCrash, injectionScript, installCrashHandlers, mergeErrors } from '../server/crashGuard.js';

test('Neustart-Begrenzung: höchstens drei in fünf Minuten', () => {
  let now = 0;
  const limiter = createRestartLimiter({ max: 3, windowMs: 300_000, now: () => now });
  assert.equal(limiter.allow(), true);
  now += 1000;
  assert.equal(limiter.allow(), true);
  now += 1000;
  assert.equal(limiter.allow(), true);
  now += 1000;
  assert.equal(limiter.allow(), false);
  assert.equal(limiter.allow(), false);
  // Nach Ablauf des Fensters (vom ersten Neustart an) geht es wieder
  now = 300_000;
  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), false);
  limiter.reset();
  assert.equal(limiter.allow(), true);
});

test('Fehlertext enthält Meldung und Herkunft, auch für Nicht-Fehler', () => {
  const text = describeCrash(new RangeError('zu groß'));
  assert.match(text, /^RangeError: zu groß/);
  assert.match(text, /crashGuard\.test\.js/);
  assert.equal(describeCrash('nur Text'), 'nur Text');
});

test('Einträge des Hauptprozesses kommen vor die der Anzeige und die Liste bleibt begrenzt', () => {
  const merged = mergeErrors([{ at: 1 }, { at: 2 }, { at: 3 }], [{ at: 10 }, { at: 9 }, { at: 8 }], 5);
  assert.deepEqual(merged.map((e) => e.at), [8, 9, 10, 1, 2]);
  assert.deepEqual(mergeErrors('kaputt', [{ at: 1 }]), [{ at: 1 }]);
});

test('Skript für das Fenster nennt den Speicherschlüssel der Anzeige-Fehler und ist gültiges JavaScript', () => {
  const script = injectionScript([{ at: 1, source: 'Test', text: 'a"b\n</script>' }]);
  assert.ok(script.includes(ERROR_KEY));
  assert.doesNotThrow(() => new Function(script));
});

test('Protokoll schreibt in die Datei und hält Einträge für die Oberfläche bereit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-'));
  const log = createCrashLog(dir, { now: () => 1_700_000_000_000 });
  log.record('Hauptprozess', new Error('kaputt'));
  log.record('Versprechen', new Error('noch einer'));
  const text = fs.readFileSync(log.file, 'utf8');
  assert.match(text, /Hauptprozess/);
  assert.match(text, /Error: noch einer/);
  assert.equal(log.hasPending(), true);
  const taken = log.take();
  assert.equal(taken.length, 2);
  assert.equal(taken[0].source, 'Versprechen');
  assert.equal(log.hasPending(), false);
  fs.rmSync(dir, { recursive: true });
});

test('Protokoll scheitert nie, auch wenn der Ordner nicht beschreibbar ist', () => {
  // Ein Ordner „unterhalb“ einer Datei lässt sich nicht anlegen
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-'));
  fs.writeFileSync(path.join(dir, 'datei'), '');
  const log = createCrashLog(path.join(dir, 'datei', 'unten'));
  assert.doesNotThrow(() => log.record('x', new Error('y')));
  assert.equal(log.hasPending(), true);
  fs.rmSync(dir, { recursive: true });
});

test('Handler fangen Fehler und Versprechen ab statt den Prozess zu beenden', () => {
  const handlers = {};
  const target = { on: (name, fn) => (handlers[name] = fn) };
  const seen = [];
  const quiet = console.error;
  console.error = () => {};
  try {
    installCrashHandlers({ record: (source, error) => seen.push([source, error.message]) }, target);
    handlers.uncaughtException(new Error('a'));
    handlers.unhandledRejection('b');
  } finally {
    console.error = quiet;
  }
  assert.deepEqual(seen, [['Hauptprozess', 'a'], ['Versprechen (Hauptprozess)', 'b']]);
});
