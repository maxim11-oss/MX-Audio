import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDesktopSaver, mergeDesktop } from '../web/src/pages/settings/desktopSaver.js';

// Anfragen, die der Test von Hand beantwortet
function setup() {
  const calls = [];
  const shown = [];
  const failed = [];
  const saver = createDesktopSaver({
    request: (method, body) => new Promise((resolve, reject) => calls.push({ method, body, resolve, reject })),
    set: (state) => shown.push(state),
    fail: (err) => failed.push(err),
  });
  return { calls, shown, failed, saver, last: () => shown[shown.length - 1] };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('mergeDesktop: vor der ersten Antwort (null) kein Absturz bei discord und remote', () => {
  assert.deepEqual(mergeDesktop(null, { discord: { enabled: true } }).discord, { enabled: true });
  assert.deepEqual(mergeDesktop(null, { remote: { enabled: true } }).remote, { enabled: true });
  assert.deepEqual(mergeDesktop({ discord: { clientId: 'a' } }, { discord: { enabled: true } }).discord, { clientId: 'a', enabled: true });
});

test('Speichern zeigt den Wert sofort und übernimmt die Antwort', async () => {
  const { calls, saver, last } = setup();
  const done = saver.save({ background: true });
  assert.equal(last().background, true);
  calls[0].resolve({ background: true, version: '1' });
  await done;
  assert.deepEqual(last(), { background: true, version: '1' });
});

test('Fehler: zurück auf den bestätigten Stand und Meldung', async () => {
  const { calls, saver, last, failed } = setup();
  const load = saver.refresh();
  calls[0].resolve({ autostart: false });
  await load;
  const done = saver.save({ autostart: true });
  assert.equal(last().autostart, true);
  calls[1].reject(new Error('weg'));
  await done;
  assert.equal(last().autostart, false);
  assert.equal(failed.length, 1);
});

test('Zwei schnelle Klicks: die ältere Antwort überschreibt den neueren Wert nicht', async () => {
  const { calls, saver, last } = setup();
  const first = saver.save({ background: true });
  const second = saver.save({ background: false });
  calls[1].resolve({ background: false });
  await second;
  calls[0].resolve({ background: true });
  await first;
  assert.equal(last().background, false);
});

test('Scheitert der ältere Klick nach dem neueren, bleibt der neuere Wert stehen', async () => {
  const { calls, saver, last, failed } = setup();
  const first = saver.save({ background: true });
  const second = saver.save({ background: false });
  calls[1].resolve({ background: false });
  await second;
  calls[0].reject(new Error('weg'));
  await first;
  assert.equal(last().background, false);
  assert.equal(failed.length, 1);
});

test('Nachfragen gilt nicht, wenn inzwischen gespeichert wurde', async () => {
  const { calls, saver, last } = setup();
  const poll = saver.refresh();
  const save = saver.save({ autostart: true });
  calls[0].resolve({ autostart: false });
  await poll;
  assert.equal(last().autostart, true);
  calls[1].resolve({ autostart: true });
  await save;
  await tick();
  assert.equal(last().autostart, true);
});

test('A ok, B scheitert (B zuerst): A bleibt stehen', async () => {
  const { calls, saver, last, failed } = setup();
  const load = saver.refresh();
  calls[0].resolve({ a: false, b: false });
  await load;
  const first = saver.save({ a: true });
  const second = saver.save({ b: true });
  calls[2].reject(new Error('weg'));
  await second;
  assert.equal(last().a, true);
  assert.equal(last().b, false);
  calls[1].resolve({ a: true, b: false });
  await first;
  assert.deepEqual(last(), { a: true, b: false });
  assert.equal(failed.length, 1);
});

test('A scheitert, B ok: B bleibt, A fällt zurück', async () => {
  const { calls, saver, last } = setup();
  const load = saver.refresh();
  calls[0].resolve({ a: false, b: false });
  await load;
  const first = saver.save({ a: true });
  const second = saver.save({ b: true });
  calls[1].reject(new Error('weg'));
  await first;
  assert.equal(last().b, true);
  calls[2].resolve({ a: false, b: true });
  await second;
  assert.deepEqual(last(), { a: false, b: true });
});

test('Ältere Antwort nach der neueren verwirft deren Wert nicht', async () => {
  const { calls, saver, last } = setup();
  const first = saver.save({ a: true });
  const second = saver.save({ b: true });
  calls[1].resolve({ a: false, b: true });
  await second;
  calls[0].resolve({ a: true, b: false });
  await first;
  assert.equal(last().a, true);
  assert.equal(last().b, true);
});

test('Erster Speichervorgang scheitert vor der ersten Abfrage: nie null, danach Nachfrage', async () => {
  const { calls, saver, shown } = setup();
  const done = saver.save({ a: true });
  calls[0].reject(new Error('weg'));
  await done;
  assert.ok(shown.every((s) => s !== null));
  assert.equal(calls[1].method, 'GET');
  calls[1].resolve({ a: false });
  await tick();
  assert.deepEqual(shown[shown.length - 1], { a: false });
});
