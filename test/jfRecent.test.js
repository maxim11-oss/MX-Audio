// Aufruf: node --test test/jfRecent.test.js
// jfRecent (web/src/api.js): Eine gespeicherte Antwort gilt nur, wenn sie nach dem genannten Zeitpunkt angefragt wurde
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';

const memory = new Map();
const cached = new Map();
let asked = 0;
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)), removeItem: (key) => memory.delete(key) };
globalThis.window = new EventTarget();
globalThis.caches = { open: async () => ({ put: async (key, res) => cached.set(key, await res.text()), match: async (key) => (cached.has(key) ? new Response(cached.get(key)) : undefined), delete: async (key) => cached.delete(key) }) };
globalThis.fetch = async () => Response.json({ Items: [{ Id: `antwort ${(asked += 1)}` }] });
const { api, jf, jfRecent, setReachable } = await import('../web/src/api.js');
setReachable(true);

const FAVORITES = ['Items', { isFavorite: true }];
const id = (data) => data.Items[0].Id;

test('frische Antwort wiederverwenden, ältere und nach einer Änderung überholte nicht', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100000 });
  // Die Ablage wartet auf eine Leerlaufphase
  const idle = async () => {
    t.mock.timers.tick(1000);
    for (let i = 0; i < 5; i++) await setImmediate();
  };
  assert.equal(id(await jfRecent(...FAVORITES, 0)), 'antwort 1');
  await idle();
  assert.equal(id(await jfRecent(...FAVORITES, 50000)), 'antwort 1');
  // Änderung im selben Augenblick oder später: neu fragen
  assert.equal(id(await jfRecent(...FAVORITES, 100000)), 'antwort 2');
  await idle();
  // jf fragt immer
  assert.equal(id(await jf(...FAVORITES)), 'antwort 3');
  await idle();
  assert.equal(id(await jfRecent(...FAVORITES, 100500)), 'antwort 3');
  // Nach einer Anmeldung gilt nichts Gemerktes
  await api('/music/connect', { method: 'POST', body: {} });
  assert.notEqual(id(await jfRecent(...FAVORITES, 0)), 'antwort 3');
});
