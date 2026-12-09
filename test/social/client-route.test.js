import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createSocial, isLanHost } from '../../server/social.js';

// Der Zugang der App zum Vergleichsdienst (server/social.js) mit ersetztem fetch: Es geht nie ein echter Aufruf raus.

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const HEALTH = { service: 'musikapp-social', version: 6, social: true };
const TOKEN = 'geheim-token';

// answers: URL-Anfang → Antwort-Objekt (oder null = nicht erreichbar)
function stub(answers) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const hit = Object.entries(answers).find(([prefix]) => String(url).startsWith(prefix));
    if (!hit || hit[1] === null) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(hit[1]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return calls;
}
const client = (base, opts) => createSocial({ data: { jellyfin: { token: TOKEN } } }, () => base, opts);
const authed = (calls) => calls.filter((c) => c.init.headers?.Authorization);

test('antworten Proxy-Pfad und Port 4320 beide, geht der Zugang nur an den Proxy-Pfad', async () => {
  const calls = stub({ 'http://jf.local:8096/musikapp-social/health': HEALTH, 'http://jf.local:4320/health': HEALTH, 'http://jf.local:8096/musikapp-social/v1/me': { ok: 1 } });
  const social = client('http://jf.local:8096');
  assert.deepEqual(await social.call('/v1/me'), { ok: 1 });
  const sent = authed(calls);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'http://jf.local:8096/musikapp-social/v1/me');
});

test('ein älterer Dienst am Proxy-Pfad hat trotzdem Vorrang vor dem direkten Weg', async () => {
  const calls = stub({ 'http://jf.local:8096/musikapp-social/health': { service: 'musikapp-social', version: 4 }, 'http://jf.local:4320/health': HEALTH, 'http://jf.local:8096/musikapp-social/stats': { ok: 1 } });
  await client('http://jf.local:8096').call('/stats');
  assert.deepEqual(authed(calls).map((c) => c.url), ['http://jf.local:8096/musikapp-social/stats']);
});

test('antwortet nur Port 4320 am selben Host, wird er benutzt (http und Heimnetz)', async () => {
  const calls = stub({ 'http://192.168.1.5:8096/musikapp-social/health': null, 'http://192.168.1.5:4320/health': HEALTH, 'http://192.168.1.5:4320/v1/me': { ok: 2 } });
  assert.deepEqual(await client('http://192.168.1.5:8096').call('/v1/me'), { ok: 2 });
  assert.equal(authed(calls)[0].url, 'http://192.168.1.5:4320/v1/me');
});

test('bei einer öffentlichen https-Adresse wird Port 4320 nie angefragt, kein Rückfall auf Klartext', async () => {
  const calls = stub({ 'https://musik.example.org/musikapp-social/health': null, 'http://musik.example.org:4320/health': HEALTH });
  const social = client('https://musik.example.org');
  assert.equal(await social.call('/v1/me'), null);
  assert.equal(await social.available(), false);
  assert.deepEqual(calls.filter((c) => c.url.includes(':4320')), []);
  assert.deepEqual(authed(calls), []);
});

test('auch bei einer https-Adresse im Heimnetz (.local, Name ohne Punkt, IP) gibt es keinen Rückfall auf Klartext', async () => {
  for (const host of ['nas.local', 'nas', 'jf.lan', '192.168.1.5']) {
    const calls = stub({ [`https://${host}/musikapp-social/health`]: null, [`http://${host}:4320/health`]: HEALTH, [`http://${host}:4320/x`]: { ok: 3 } });
    const social = client(`https://${host}`);
    assert.equal(await social.call('/x'), null, host);
    assert.deepEqual(calls.filter((c) => c.url.startsWith('http://')), [], host);
    assert.deepEqual(authed(calls), [], host);
  }
});

test('https-Adresse mit Proxy-Pfad funktioniert weiter, auch im Heimnetz', async () => {
  const calls = stub({ 'https://nas.local/musikapp-social/health': HEALTH, 'https://nas.local/musikapp-social/x': { ok: 4 } });
  assert.deepEqual(await client('https://nas.local').call('/x'), { ok: 4 });
  assert.equal(authed(calls)[0].url, 'https://nas.local/musikapp-social/x');
});

test('der Zugang geht nie an einen anderen Host als den der Jellyfin-Adresse und Weiterleitungen werden nicht befolgt', async () => {
  const calls = stub({ 'http://jf.local:8096/musikapp-social/health': HEALTH, 'http://jf.local:8096/musikapp-social/a': { ok: 1 }, 'http://jf.local:8096/musikapp-social/v1/me': { ok: 1 }, 'http://jf.local:8096/musikapp-social/upload': { ok: 1 } });
  const social = client('http://jf.local:8096');
  await social.call('/a');
  await social.forward('/v1/me');
  await social.upload('x.mp3', 'daten', 5).catch(() => {});
  for (const c of authed(calls)) assert.equal(new URL(c.url).hostname, 'jf.local');
  for (const c of calls) assert.equal(c.init.redirect, 'manual', c.url);
});

test('ein Fremder, der sich als Dienst meldet, bekommt den Zugang nicht, wenn er nicht am Jellyfin-Host sitzt', async () => {
  // Ein Dienst an einem anderen Port derselben Adresse wird nicht gesucht
  const calls = stub({ 'http://jf.local:8096/musikapp-social/health': null, 'http://jf.local:9999/health': HEALTH, 'http://jf.local:4320/health': null });
  assert.equal(await client('http://jf.local:8096').call('/v1/me'), null);
  assert.deepEqual(authed(calls), []);
});

test('isLanHost erkennt Heimnetz-Adressen', () => {
  for (const host of ['192.168.0.2', '10.1.2.3', '172.16.0.1', '172.31.255.1', '127.0.0.1', '[::1]', '::1', 'fd12:3456::1', 'fe80::1', 'nas', 'jellyfin.local', 'box.lan', 'x.home.arpa']) assert.equal(isLanHost(host), true, host);
  for (const host of ['172.32.0.1', '8.8.8.8', '192.169.0.1', 'musik.example.org', '2001:db8::1', 'localhost.example.com']) assert.equal(isLanHost(host), false, host);
});
