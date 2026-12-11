// Aufruf: node --test test/startGate.test.js
// Startreihenfolge (web/src/startGate.js) und gebündelte GETs in api() (web/src/api.js)
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createGate, visibleCoversSettled } from '../web/src/startGate.js';

// Geprüft werden Zeitgeber mit unref (sie halten das Programm nicht am Leben). Node 22 (GitHub Actions) bricht einen
// Test, der nur auf so einen wartet, sonst ab; dieser hier hält den Lauf solange offen.
const alive = setInterval(() => {}, 1000);
after(() => clearInterval(alive));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('das Tor öffnet auf Meldung, spätestens nach der Höchstzeit', async () => {
  const early = createGate(5000);
  assert.equal(early.isOpen(), false);
  early.open();
  assert.equal(early.isOpen(), true);
  await early.promise;
  const late = createGate(30);
  await late.promise;
  assert.equal(late.isOpen(), true);
});

test('sichtbare Cover müssen fertig sein, Cover außerhalb nicht', () => {
  const img = (top, complete, size = 100) => ({ complete, getBoundingClientRect: () => ({ top, bottom: top + size, left: 0, right: size, width: size, height: size }) });
  const doc = (list) => ({ querySelectorAll: () => list });
  const view = { innerHeight: 800, innerWidth: 400 };
  assert.equal(visibleCoversSettled(doc([img(10, true), img(200, true)]), view), true);
  assert.equal(visibleCoversSettled(doc([img(10, true), img(200, false)]), view), false);
  // unter dem Rand und unsichtbar (Größe 0) zählen nicht
  assert.equal(visibleCoversSettled(doc([img(10, true), img(900, false), img(50, false, 0)]), view), true);
  assert.equal(visibleCoversSettled(doc([]), view), true);
});

// api(): gleiche GETs gleichzeitig teilen sich eine Anfrage
globalThis.window = Object.assign(new EventTarget(), { Capacitor: undefined });
globalThis.CustomEvent = class extends Event {
  constructor(type, init) {
    super(type);
    this.detail = init?.detail;
  }
};
const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) };
let calls = [];
globalThis.fetch = async (url, options = {}) => {
  calls.push(`${options.method || 'GET'} ${url}`);
  await sleep(20);
  return { status: 200, ok: true, json: async () => ({ list: [1, 2, 3], url: String(url) }) };
};
const { api } = await import('../web/src/api.js');

test('gleichzeitige gleiche GETs gehen einmal raus, jeder bekommt seine eigene Kopie', async () => {
  calls = [];
  const [a, b, c] = await Promise.all([api('/stats?range=7'), api('/stats?range=7'), api('/stats?range=365')]);
  assert.equal(calls.filter((call) => call.endsWith('range=7')).length, 1);
  assert.equal(calls.length, 2);
  a.list.push(4);
  assert.deepEqual(b.list, [1, 2, 3]);
  assert.equal(c.url, '/api/stats?range=365');
});

test('nach dem Ende wird nichts gemerkt, POST und GET mit Zeitgrenze werden nicht gebündelt', async () => {
  calls = [];
  await api('/x');
  await api('/x');
  assert.equal(calls.length, 2);
  calls = [];
  await Promise.all([api('/y', { method: 'POST', body: {} }), api('/y', { method: 'POST', body: {} }), api('/z', { timeout: 1000 }), api('/z', { timeout: 1000 })]);
  assert.equal(calls.length, 4);
});

test('ein gescheiterter gebündelter GET scheitert für alle und wird nicht festgehalten', async () => {
  const before = globalThis.fetch;
  globalThis.fetch = async () => {
    await sleep(10);
    return { status: 500, ok: false, json: async () => ({ error: 'kaputt' }) };
  };
  const results = await Promise.allSettled([api('/bad'), api('/bad')]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  globalThis.fetch = before;
  assert.equal((await api('/bad')).list.length, 3);
});
