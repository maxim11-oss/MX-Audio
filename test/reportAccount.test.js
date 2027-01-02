// Aufruf: node --test test/reportAccount.test.js
// Offline Gehörtes gehört zu einem Konto auf einem Server (player/storage.js, player/offlineReports.js, server/music.js):
// Es geht nur mit diesem Konto hinaus und verschwindet beim Wechsel nicht.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';
import { flushReports } from '../web/src/player/offlineReports.js';
import { LATER_KEY, laterReport, noteAccount } from '../web/src/player/storage.js';
import { loadWith } from './hooks.mjs';

const A = 'http://x|a';
const B = 'http://x|b';
const song = (letter) => ({ itemId: letter.repeat(32), positionMs: 180000, paused: false });

function stage(t, old = []) {
  const db = new Map([[LATER_KEY, JSON.stringify(old)]]);
  globalThis.localStorage = { getItem: (key) => db.get(key) ?? null, setItem: (key, value) => db.set(key, value), removeItem: (key) => db.delete(key) };
  t.after(() => delete globalThis.localStorage);
  const sent = [];
  const state = { status: 0 };
  const send = async (event, body) => {
    if (state.status) throw Object.assign(new Error('x'), { status: state.status });
    if (event === 'stop') sent.push([body.account, body.itemId[0]]);
  };
  return { sent, state, later: () => JSON.parse(db.get(LATER_KEY)).map((entry) => entry.itemId[0]), flush: () => flushReports(send, () => {}, () => true) };
}

test('Kontowechsel: Jeder Eintrag wartet auf sein Konto, auch hinter einem fremden', async (t) => {
  const s = stage(t);
  noteAccount(A);
  laterReport(song('1'));
  noteAccount(B, true);
  laterReport(song('2'));
  await s.flush();
  assert.deepEqual(s.sent, [[B, '2']]);
  assert.deepEqual(s.later(), ['1']);
  noteAccount(A, true);
  await s.flush();
  assert.deepEqual(s.sent, [[B, '2'], [A, '1']]);
  assert.deepEqual(s.later(), []);
});

test('Derselbe Benutzer auf einem anderen Server ist ein anderes Konto', async (t) => {
  const s = stage(t);
  noteAccount(A);
  laterReport(song('1'));
  noteAccount('http://y|a', true);
  await s.flush();
  assert.deepEqual([s.sent, s.later()], [[], ['1']]);
});

test('Alte Einträge ohne Konto: gehören dem schon angemeldeten, nach neuer Anmeldung bleiben sie liegen', async (t) => {
  const first = stage(t, [song('1')]);
  await first.flush();
  assert.deepEqual([first.sent, first.later()], [[], ['1']], 'Konto noch unbekannt');
  noteAccount(A, false);
  await first.flush();
  assert.deepEqual(first.sent, [[A, '1']]);
  const second = stage(t, [song('1')]);
  noteAccount(B, true);
  await second.flush();
  noteAccount(B, false);
  await second.flush();
  assert.deepEqual([second.sent, second.later()], [[], ['1']]);
});

test('Lehnt der eigene Server wegen des Kontos ab (409), bleibt der Eintrag', async (t) => {
  const s = stage(t);
  noteAccount(A);
  laterReport(song('1'));
  s.state.status = 409;
  await s.flush();
  assert.deepEqual(s.later(), ['1']);
});

test('api.js kennt das neue Konto, bevor die Anmeldung das Nachmelden auslöst', async (t) => {
  stage(t);
  globalThis.window = new EventTarget();
  t.after(() => delete globalThis.window);
  t.mock.method(globalThis, 'fetch', async (url) => Response.json({ connected: true, account: url.endsWith('/connect') ? B : A }));
  const { api } = await loadWith('api.js', { 'native/server.js': '', 'native/files.js': 'export const jellyfinSession = () => null;' });
  await api('/music/status');
  assert.equal(localStorage.getItem('musikapp.account'), A);
  let seen;
  globalThis.window.addEventListener('app:reachability', () => (seen = localStorage.getItem('musikapp.account')));
  await api('/music/connect', { method: 'POST', body: {} });
  assert.equal(seen, B);
});

test('Der eigene Server schickt eine Meldung nie mit dem Zugang eines anderen Kontos hinaus', async (t) => {
  const seen = [];
  const listen = (handler) => new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
  });
  const jellyfin = await listen((req, res) => {
    seen.push(req.url);
    res.writeHead(204).end();
  });
  const url = `http://127.0.0.1:${jellyfin.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'b'.repeat(32), userName: 'B' }, deviceId: 'd' }, save() {} };
  const app = express().use(express.json()).use('/music', createMusic(store, url, { enrichAll: (data) => data, start() {} }).router);
  const server = await listen(app);
  const ask = async (path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/music${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  const [, { account }] = await ask('/status');
  assert.equal(account, `${url}|${'b'.repeat(32)}`);
  assert.equal((await ask('/report/stop', { ...song('1'), account: `${url}|${'a'.repeat(32)}` }))[0], 409);
  assert.deepEqual(seen, []);
  assert.equal((await ask('/report/stop', { ...song('1'), account }))[0], 200);
  assert.deepEqual(seen, ['/Sessions/Playing/Stopped']);
});
