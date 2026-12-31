// Aufruf: node --test test/serviceRoutes.test.js
// Routen, die beim Vergleichsdienst nachfragen: Angeheftetes und Bibliothek (available: false ohne Dienst) sowie
// Geräte, Upload und Wiedergaben (409 ohne oder mit zu altem Dienst, nie 401: das meldete die App ab).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { accountList } from '../server/accountList.js';
import { createMusic } from '../server/music.js';
import { createPins } from '../server/pins.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const stop = (server) => {
  server.close();
  server.closeAllConnections();
};
const JSON_BODY = { 'Content-Type': 'application/json' };
const send = (url, method, body) => fetch(url, { method, headers: JSON_BODY, body: JSON.stringify(body) });

for (const [name, create, field] of [['pins', createPins, 'pins'], ['library', (social) => accountList(social, 'library', 'items'), 'items']]) {
  test(`/${name}: Liste lesen und schreiben, ohne Dienst available: false`, async (t) => {
    const calls = [];
    let answer = async () => ({ [field]: [1], at: 5 });
    const social = { call: (...args) => (calls.push(args), answer()) };
    const server = await listen(express().use(express.json()).use(create(social)));
    t.after(() => stop(server));
    const url = `http://127.0.0.1:${server.address().port}/`;

    const got = await fetch(url);
    assert.equal(got.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await got.json(), { available: true, [field]: [1], at: 5 });
    assert.deepEqual(calls, [[`/${name}`, { timeout: 10000 }]]);

    assert.equal((await send(url, 'PUT', { [field]: 'x' })).status, 400);
    assert.equal(calls.length, 1);
    assert.equal((await send(url, 'PUT', { [field]: [2], sonst: 1 })).status, 200);
    assert.deepEqual(calls[1], [`/${name}`, { timeout: 10000, method: 'PUT', body: { [field]: [2] } }]);

    answer = async () => null;
    assert.deepEqual(await (await fetch(url)).json(), { available: false });
    answer = async () => Promise.reject(Object.assign(new Error('alt'), { status: 404 }));
    assert.deepEqual(await (await fetch(url)).json(), { available: false });
    answer = async () => Promise.reject(new Error('Der Vergleichsdienst antwortet nicht.'));
    const failed = await fetch(url);
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: 'Der Vergleichsdienst antwortet nicht.' });
  });
}

test('/pins/wait: nur Zahlen gehen durch, mit langer Frist', async (t) => {
  const calls = [];
  const server = await listen(express().use(createPins({ call: async (...args) => (calls.push(args), { pins: 4 }) })));
  t.after(() => stop(server));
  const got = await fetch(`http://127.0.0.1:${server.address().port}/wait?pins=3.7&library=x`);
  assert.deepEqual(await got.json(), { available: true, pins: 4 });
  assert.deepEqual(calls, [['/sync/wait?pins=3&library=0', { timeout: 40000 }]]);
});

// Ein Server spielt Jellyfin und unter /musikapp-social den Dienst; service: [Status, JSON] oder null (kein Dienst)
async function stage(t, service) {
  const seen = [];
  const upstream = await listen((req, res) => {
    const path = req.url.replace('/musikapp-social', '');
    const [status, body] = !service || path === req.url ? [404, {}] : path === '/health' ? [200, { service: 'musikapp-social', version: 6, social: true }] : service;
    if (path !== '/health' && path !== req.url) seen.push(`${req.method} ${path}`);
    res.writeHead(status, JSON_BODY).end(JSON.stringify(body));
  });
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const music = createMusic(store, url, { enrichAll: (data) => data, start() {} });
  const server = await listen(express().use(express.json()).use('/music', music.router));
  t.after(() => [server, upstream].forEach(stop));
  return { seen, at: `http://127.0.0.1:${server.address().port}/music` };
}
const read = async (res) => [res.status, (await res.json()).error];

test('Geräte: Antwort geht durch, „Gerät weg“ bleibt 404, zu alter oder fehlender Dienst ist 409', async (t) => {
  const put = async (service) => {
    const { at, seen } = await stage(t, service);
    const res = await send(`${at}/devices/tab`, 'PUT', {});
    return { res, seen };
  };
  const ok = await put([200, { devices: [] }]);
  assert.deepEqual(await ok.res.json(), { devices: [] });
  assert.deepEqual(ok.seen, ['PUT /devices/tab']);
  assert.deepEqual(await read((await put([404, { error: 'Dieses Gerät ist nicht gemeldet.' }])).res), [404, 'Dieses Gerät ist nicht gemeldet.']);
  const old = await read((await put([404, { error: 'Unbekannte Anfrage.' }])).res);
  assert.equal(old[0], 409);
  assert.match(old[1], /zu alt/);
  assert.equal((await put([400, { error: 'Falsch.' }])).res.status, 400);
  assert.equal((await put(null)).res.status, 409);
});

test('Upload bestätigen: Status des Dienstes, aber nie 401', async (t) => {
  for (const [status, wanted] of [[200, 200], [401, 403], [404, 404], [422, 422]]) {
    const { at, seen } = await stage(t, [status, { error: 'Text' }]);
    assert.deepEqual(await read(await send(`${at}/upload/finish?id=1`, 'POST', {})), [wanted, 'Text']);
    assert.deepEqual(seen, ['POST /upload/finish?id=1']);
  }
});

test('Wer hat was gehört, Teilen im Vergleich: 409 ohne Dienst und bei zu altem Dienst', async (t) => {
  const id = 'b'.repeat(32);
  for (const path of [`/plays/who?id=${id}`, `/plays/in?artist=${id}`]) {
    assert.deepEqual(await (await fetch((await stage(t, [200, { total: 3 }])).at + path)).json(), { total: 3 });
    const old = await read(await fetch((await stage(t, [404, { error: 'Unbekannte Anfrage.' }])).at + path));
    assert.equal(old[0], 409);
    assert.match(old[1], /zu alt/);
    assert.equal((await fetch((await stage(t, null)).at + path)).status, 409);
  }
  const share = async (service, body = { share: true }) => (await send(`${(await stage(t, service)).at}/friends/sharing`, 'PUT', body)).status;
  assert.equal(await share([200, { sharing: true }]), 200);
  assert.equal(await share([200, {}], { share: 'ja' }), 400);
  assert.equal(await share(null), 409);
});

test('Rückblick bleibt ohne Vergleichsdienst oder bei unbekannter Route verfügbar', async (t) => {
  for (const service of [null, [404, {}], [500, {}], [200, { range: 'lastYear', top: { ids: [], artists: [] } }]]) {
    const { seen, at } = await stage(t, service);
    const res = await fetch(at + '/special?range=lastYear');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), service?.[0] === 200 ? { range: 'lastYear' } : {});
    assert.deepEqual(seen, service ? ['GET /special?range=lastYear'] : []);
  }
});
