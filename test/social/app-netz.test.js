// web/src/social.js, server/social.js und server/friends.js bei wackligem Netz: nichts doppelt, nichts verloren, und nach
// einem Aussetzer geht es gleich weiter.
/* global window, document */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createSocial } from '../../server/social.js';
import { mountFriends } from '../../server/friends.js';
import { pause } from './helpers.js';

const bob = 'b'.repeat(32);
const storage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
globalThis.document = Object.assign(new EventTarget(), { hidden: false });
globalThis.localStorage ??= storage;
const social = await import('../../web/src/social.js');

let calls;
let answer; // (Pfad, Anfrage) → { status, body } oder 'weg' (Verbindung reißt ab) oder Promise
const realFetch = globalThis.fetch;
const json = (body, status = 200) => ({ status, body });
beforeEach(() => {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace('/api/music/social', '');
    const call = { method: init.method, path, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const reply = await Promise.race([
      answer(path, call),
      new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Abbruch'), { name: 'AbortError' })))),
    ]);
    if (reply === 'weg') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  };
});
let stop = [];
afterEach(() => {
  for (const end of stop.reverse()) end();
  stop = [];
  globalThis.fetch = realFetch;
});
const never = new Promise(() => {});
const until = async (check, what) => {
  const end = performance.now() + 4000;
  while (!check()) {
    if (performance.now() > end) throw new Error(`Zeitüberschreitung: ${what}`);
    await pause(5);
  }
};
const text = (id, from = 'x') => ({ id, from, at: id, type: 'text', text: `m${id}` });
const waits = () => calls.filter((call) => call.path.includes('/wait')).map((call) => Number(/after=(\d+)/.exec(call.path)[1]));

test('was der Freund kurz vor der eigenen Nachricht schrieb, geht nicht verloren', async () => {
  answer = (path) => {
    if (path.includes('/wait')) return never;
    if (path.includes('/read')) return json({ ok: true });
    if (path.endsWith('/messages')) return json({ message: text(6) });
    if (path.includes('/messages?')) return json({ messages: [text(4)], last: 4, hasMore: false });
    return json({});
  };
  stop.push(social.startSocial(), social.openChat(bob));
  await until(() => waits().length === 1, 'erstes Warten');
  // Nachricht 5 des Freundes ist beim Dienst, die Antwort kam im Funkloch nicht an. Jetzt schreibt man selbst (6).
  await social.sendText(bob, 'hallo');
  // Das Fenster war kurz weg: Die Abfrage beginnt neu, und zwar hinter 4, nicht hinter 6
  globalThis.document.hidden = true;
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  await pause(20);
  globalThis.document.hidden = false;
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  await until(() => waits().length === 2, 'zweites Warten');
  assert.deepEqual(waits(), [4, 4]);
});

test('ein zweiter Versuch nach einer verlorenen Antwort trägt dieselbe Kennung, eine neue Nachricht eine andere', async () => {
  let reply = 'weg';
  answer = () => reply;
  await assert.rejects(social.sendText(bob, 'hallo'), /Keine Verbindung/);
  reply = json({ error: 'social_unavailable' }, 503);
  await assert.rejects(social.sendText(bob, 'hallo'));
  reply = json({ message: text(1) });
  await social.sendText(bob, 'hallo');
  await social.sendText(bob, 'hallo');
  reply = json({ error: 'Ungültige Anfrage.' }, 400);
  await assert.rejects(social.sendText(bob, 'hallo'));
  await assert.rejects(social.sendText(bob, 'hallo'));
  const cids = calls.map((call) => call.body.cid);
  assert.match(cids[0], /^[0-9a-f]{24}$/);
  assert.equal(cids[1], cids[0]);
  assert.equal(cids[2], cids[0]);
  assert.equal(new Set(cids.slice(2)).size, 4, 'angekommen oder abgelehnt: jedes Mal eine neue Kennung');
});

test('ist das Netz zurück, fragt die App sofort wieder, nicht erst nach der Pause', async () => {
  answer = () => 'weg';
  stop.push(social.startSocial());
  await until(() => calls.length === 1, 'erste Abfrage');
  await pause(20);
  answer = () => json({ total: 0, byFriend: {} });
  globalThis.window.dispatchEvent(new Event('online'));
  await until(() => calls.length === 2, 'Abfrage gleich nach der Rückkehr');
  await pause(20);
  globalThis.window.dispatchEvent(new Event('online'));
  await pause(20);
  assert.equal(calls.length, 2, 'ohne Störung löst das Ereignis nichts aus');
});

test('ein Aussetzer bei drei Listen zugleich blendet Freunde nicht aus', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5_000_000 });
  answer = (path) => (path === '/unread' ? json({ total: 0, byFriend: {} }) : json({ error: 'social_unavailable' }, 503));
  stop.push(social.startSocial());
  await until(() => calls.length === 1, 'Start');
  await pause(20);
  await social.refreshLists();
  // Nach der Pause (15 s) fragt das zurückkehrende Fenster sofort. Gälte der Dienst als fehlend, bliebe es still.
  answer = () => json({ total: 0, byFriend: {} });
  t.mock.timers.tick(16_000);
  const before = calls.length;
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  await until(() => calls.length > before, 'Abfrage beim Zurückkommen');
});

test('der Dienst antwortet kurz nicht: nach Sekunden wieder gesucht, nicht erst nach einer Minute', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let up = true;
  let probes = 0;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/health')) probes += 1;
    if (!up) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(String(url).endsWith('/health') ? { service: 'musikapp-social', version: 6, social: true } : { ok: 1 }));
  };
  const client = createSocial({ data: { jellyfin: { token: 'a'.repeat(32) } } }, () => 'https://jf.example');
  // Drei Anfragen beim Start suchen gemeinsam
  await Promise.all([client.call('/a'), client.call('/b'), client.forward('/v1/me')]);
  assert.equal(probes, 1);
  up = false;
  await assert.rejects(client.call('/a'));
  assert.equal(await client.call('/a'), null);
  up = true;
  assert.equal(await client.call('/a'), null, 'nicht bei jeder Anfrage neu suchen');
  t.mock.timers.tick(6000);
  assert.deepEqual(await client.call('/a'), { ok: 1 });

  // Einen Dienst, den es nie gab, sucht die App weiter nur jede Minute
  up = false;
  const none = createSocial({ data: { jellyfin: { token: 'a'.repeat(32) } } }, () => 'https://ohne.example');
  await none.call('/a');
  probes = 0;
  t.mock.timers.tick(6000);
  await none.call('/a');
  assert.equal(probes, 0);
});

test('„Geteilt mit“: Die Durchleitung lässt die Playlist-Routen durch und sonst nichts Neues', async () => {
  const routes = {};
  const sent = [];
  const router = Object.fromEntries(['get', 'post', 'put', 'delete'].map((method) => [method, (path, guard, handler) => (routes[method] = handler)]));
  mountFriends(router, { requireJellyfin: null, social: { forward: async (path) => (sent.push(path), { status: 200, data: { ok: 1 } }) } });
  const run = async (method, path) => {
    const res = { status: (code) => ((res.code = code), res), json: () => res, set() {} };
    await routes[method]({ path: `/social${path}`, query: {}, body: {} }, res);
    return res.code;
  };
  assert.equal(await run('get', `/playlists/${bob}/members`), 200);
  assert.equal(await run('post', `/playlists/${bob}/added`), 200);
  assert.deepEqual(sent, [`/v1/playlists/${bob}/members`, `/v1/playlists/${bob}/added`]);
  assert.equal(await run('get', '/playlistsx'), 404);
  assert.equal(await run('get', '/playlists/../me'), 404);
});

test('nach Ende und Neubeginn der Freundschaft ersetzt der neue Verlauf den alten', async () => {
  let messages = [text(2), text(9)];
  answer = (path) => {
    if (path.includes('/wait')) return never;
    if (path.includes('before=')) return json({ messages: [], hasMore: false });
    if (path.includes('/messages?')) return json({ messages, last: messages.at(-1).id, hasMore: true });
    return json({});
  };
  stop.push(social.startSocial());
  const close = social.openChat(bob);
  stop.push(close);
  await until(() => waits().length === 1, 'alter Verlauf geladen');
  close();
  messages = [text(5)];
  stop.push(social.openChat(bob));
  await until(() => waits().length === 2, 'neuer Verlauf geladen');
  await social.loadOlder(bob);
  const older = calls.find((call) => call.path.includes('before='));
  assert.equal(new URLSearchParams(older.path.split('?')[1]).get('before'), '5');
});

test('eine erfolgreiche Antwort hebt die vom Dienst gesetzte 429-Pause nicht auf', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5_000_000 });
  answer = () => json({ total: 0 });
  stop.push(social.startSocial());
  await until(() => calls.length === 1, 'erste Abfrage');
  answer = () => json({ retryAfter: 30 }, 429);
  await social.refreshUnread();
  // Eine andere, schon angestoßene Abfrage kommt erfolgreich zurück.
  answer = () => json({ total: 0 });
  await social.refreshUnread();
  const before = calls.length;
  window.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls.length, before);
  t.mock.timers.tick(30_001);
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls.length, before + 1);
});
