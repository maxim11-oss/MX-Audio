import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { startMock, startService, dispose, befriend, assertNoPlayback, waitFor, USERS, TRACKS } from './helpers.js';
import { createStore, MAX_MESSAGES } from '../../social/store.js';
import { SERVER_TIMEOUTS, createLimits, hardenServer, LIMITS } from '../../social/limits.js';

const { alice, bob } = USERS;
let mock;
const services = [];
before(async () => {
  mock = await startMock();
});
after(async () => {
  for (const service of services) await dispose(service);
  assertNoPlayback(mock, assert);
  await mock.close();
});
const fresh = async (opts) => {
  const service = await startService(mock, opts);
  services.push(service);
  return service;
};
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mx-social-hard-'));
const quiet = { error() {} };
const BAD = (n) => n.toString(16).padStart(2, '0').repeat(16);

// ── Befund 6: Sperre je Adresse und Zugang ──
test('Fehlversuche mit einem Zugang sperren nur diesen, nicht die anderen Konten hinter derselben Adresse', async () => {
  const s = await fresh({ env: { LOGIN_FAIL_MAX: '5' } });
  for (let i = 0; i < 5; i++) assert.equal((await s.get(BAD(0xee), '/v1/me')).status, 401);
  assert.equal((await s.get(BAD(0xee), '/v1/me')).status, 429);
  // Ein anderer falscher Zugang hat sein eigenes Kontingent
  assert.equal((await s.get(BAD(0xdd), '/v1/me')).status, 401);
  // Gültige Konten sind frei, auch vor und nach vielen Fehlversuchen anderer
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
  assert.equal((await s.get('bob', '/v1/me')).status, 200);
  for (let i = 1; i <= 30; i++) await s.get(BAD(0x20 + i), '/v1/me');
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
  assert.equal((await s.get('carol', '/v1/me')).status, 200, 'ein Konto, das noch nie angefragt hat');
});

test('Zugänge in ungültiger Form werden nicht gezählt', async () => {
  const s = await fresh({ env: { LOGIN_FAIL_MAX: '3' } });
  for (let i = 0; i < 10; i++) assert.equal((await s.get('x', '/v1/me')).status, 401);
  assert.equal((await s.get(null, '/v1/me')).status, 401);
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
});

test('ein bestätigter Zugang bleibt bei vielen Anfragen frei', async () => {
  const s = await fresh({ env: { LOGIN_FAIL_MAX: '2' } });
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
  for (let i = 0; i < 10; i++) assert.equal((await s.get('alice', '/v1/me')).status, 200);
});

test('Limits: Sperre je Adresse und Zugang, Ablauf nach dem Fenster', () => {
  let t = 0;
  const limits = createLimits({ now: () => t, loginMax: 2, loginWindow: 1000 });
  limits.loginFailed('1.1.1.1', 'a');
  limits.loginFailed('1.1.1.1', 'a');
  assert.ok(limits.loginBlocked('1.1.1.1', 'a') >= 1);
  assert.equal(limits.loginBlocked('1.1.1.1', 'b'), 0);
  assert.equal(limits.loginBlocked('2.2.2.2', 'a'), 0);
  t = 1500;
  assert.equal(limits.loginBlocked('1.1.1.1', 'a'), 0);
});

// ── Befund 5: Mengenbegrenzung für die alten Routen ──
test('die alten Routen haben eine Obergrenze je Konto, andere Konten und /health nicht', async () => {
  const s = await fresh();
  const [, max] = LIMITS.api;
  const codes = [];
  for (let done = 0; done < max; done += 50) codes.push(...(await Promise.all(Array.from({ length: 50 }, () => s.get('alice', '/pins')))).map((r) => r.status));
  assert.deepEqual([...new Set(codes)], [200]);
  const blocked = await s.get('alice', '/pins');
  assert.equal(blocked.status, 429);
  assert.equal(Number(blocked.headers.get('retry-after')) >= 1, true);
  assert.equal((await s.get('bob', '/pins')).status, 200);
  assert.equal((await s.get(null, '/health')).status, 200);
  // /v1 hat seinen eigenen Zähler und ist von der Sperre der alten Routen unberührt
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
});

test('Wartende (Long-Poll) zählen nicht gegen die Obergrenze', async () => {
  const s = await fresh();
  for (let i = 0; i < 5; i++) assert.equal((await s.get('alice', '/sync/wait?pins=1&library=1')).status, 200); // Stand weicht ab: sofort
  // /devices/<id>/wait ist ohne gemeldetes Gerät 404, aber nicht 429
  const id = 'a'.repeat(32);
  assert.equal((await s.get('alice', `/devices/${id}/wait`)).status, 404);
});

test('fresh=1 bei /plays: über der Grenze gibt es die gespeicherte Antwort statt Fehler', async () => {
  const s = await fresh();
  const url = `/plays?ids=${TRACKS.one.id}&fresh=1`;
  const [, max] = LIMITS.fresh;
  for (let i = 0; i < max + 5; i++) assert.equal((await s.get('alice', url)).status, 200);
});

// ── Befund 7: Zeitlimits ──
test('Zeitlimits des Servers: Uploads dürfen länger als Nodes Standard von 5 Minuten dauern', () => {
  assert.equal(SERVER_TIMEOUTS.requestTimeout >= 15 * 60_000, true);
  assert.equal(SERVER_TIMEOUTS.headersTimeout <= 60_000, true);
  assert.equal(SERVER_TIMEOUTS.keepAliveTimeout <= 10_000, true);
  const server = hardenServer(http.createServer());
  assert.equal(server.requestTimeout, SERVER_TIMEOUTS.requestTimeout);
  assert.equal(server.headersTimeout, SERVER_TIMEOUTS.headersTimeout);
  assert.equal(server.keepAliveTimeout, SERVER_TIMEOUTS.keepAliveTimeout);
  assert.equal(server.maxConnections, SERVER_TIMEOUTS.maxConnections);
  assert.equal(hardenServer(http.createServer(), { requestTimeout: undefined }).requestTimeout, SERVER_TIMEOUTS.requestTimeout);
  assert.equal(hardenServer(http.createServer(), { requestTimeout: 5 }).requestTimeout, 5);
  // Der Dienst setzt sie tatsächlich
  assert.match(fs.readFileSync(new URL('../../social/service.js', import.meta.url), 'utf8'), /hardenServer\(server/);
});

// ── Befund 12: Schalter "Hördaten teilen" gilt auch fürs Profil ──
test('wer seine Hördaten nicht teilt, zeigt Freunden weder "läuft gerade" noch "zuletzt gehört", sich selbst aber alles', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  mock.state.sessions = [{ UserId: bob.id, NowPlayingItem: { Id: TRACKS.one.id, Type: 'Audio' }, PlayState: { IsPaused: false } }];
  mock.state.recent[bob.id] = [[TRACKS.one.id, '2026-01-02 10:00:00']];
  await s.put('bob', '/v1/me', { showNow: true, showRecent: true });
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}`)).body.now.item.name, 'Erster Song');
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/recent`)).body.visible, true);

  assert.equal((await s.put('bob', '/sharing', { share: false })).status, 200);
  const profile = (await s.get('alice', `/v1/profiles/${bob.id}`)).body;
  assert.equal('now' in profile, false);
  assert.deepEqual((await s.get('alice', `/v1/profiles/${bob.id}/recent`)).body, { visible: false, items: [] });
  // Alle bisherigen Felder bleiben
  for (const key of ['id', 'name', 'bio', 'favoriteTrackId', 'pinnedPlaylistIds', 'showNow', 'showRecent', 'showTop', 'since']) assert.equal(key in profile, true, key);
  // Das eigene Profil sieht man weiter komplett
  assert.equal((await s.get('bob', `/v1/profiles/${bob.id}`)).body.now.item.name, 'Erster Song');
  assert.equal((await s.get('bob', `/v1/profiles/${bob.id}/recent`)).body.visible, true);

  // Wieder teilen: alles wie vorher
  await s.put('bob', '/sharing', { share: true });
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}`)).body.now.item.name, 'Erster Song');
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/recent`)).body.visible, true);
});

// ── Befund 13: Verlauf begrenzen, gebündelt und atomar schreiben ──
test('Verlauf je Chat: die ältesten Nachrichten fallen heraus, Nummern bleiben fortlaufend', () => {
  const dir = tempDir();
  const store = createStore(dir, { log: quiet, saveDelay: 0, maxMessages: 20, trimSlack: 5 });
  const key = 'a_b';
  for (let n = 1; n <= 60; n++) assert.equal(store.appendMessage(key, { from: 'a', at: n, type: 'text', text: `m${n}` }), n);
  const lines = fs.readFileSync(path.join(dir, 'chat', `${key}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length <= 25, true, `Datei hat ${lines.length} Zeilen`);
  assert.equal(lines.length >= 20, true);
  assert.equal(lines.at(-1).id, 60);
  assert.equal(fs.existsSync(path.join(dir, 'chat', `${key}.jsonl.tmp`)), false);
  const newest = store.readPage(key, { limit: 50 });
  assert.equal(newest.messages.at(-1).id, 60);
  assert.equal(newest.messages.length <= 25, true);
  // Nach einem Neustart (frischer Speicher) stimmt die nächste Nummer weiter
  const again = createStore(dir, { log: quiet, saveDelay: 0, maxMessages: 20, trimSlack: 5 });
  assert.equal(again.appendMessage(key, { from: 'a', at: 61, type: 'text', text: 'neu' }), 61);
});

test('Verlauf: Standardgrenze ist 2000 und eine Konstante', () => {
  assert.equal(MAX_MESSAGES, 2000);
});

test('social.json wird gebündelt geschrieben, flush() schreibt Ausstehendes sofort', async () => {
  const dir = tempDir();
  const store = createStore(dir, { log: quiet, saveDelay: 60 });
  const file = path.join(dir, 'social.json');
  for (let i = 0; i < 20; i++) {
    store.social.profiles.x = { n: i };
    store.saveSocial();
  }
  assert.equal(fs.existsSync(file), false, 'noch nicht geschrieben');
  await waitFor(() => fs.existsSync(file), 'gebündeltes Schreiben');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).profiles.x.n, 19, 'der neueste Stand');
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  store.social.profiles.x = { n: 'spät' };
  store.saveSocial();
  store.flush();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).profiles.x.n, 'spät');
});

test('beim Beenden (SIGTERM) wird ausstehendes social.json weggeschrieben', async () => {
  const s = await fresh({ env: { SAVE_DELAY_MS: '600000' } });
  assert.equal((await s.put('alice', '/v1/me', { bio: 'vor dem Ende' })).status, 200);
  assert.equal(fs.existsSync(s.file('social.json')) && JSON.stringify(s.readJson('social.json')).includes('vor dem Ende'), false, 'noch nicht geschrieben');
  await s.stop();
  assert.equal(s.readJson('social.json').profiles[alice.id].bio, 'vor dem Ende');
});

// ── Befund 14 ──
test('zu große Anfrage bei readJson-Routen: 413 statt Verbindungsabbruch', async () => {
  const s = await fresh();
  const big = await s.put('alice', '/sharing', { share: true, pad: 'x'.repeat(50_000) });
  assert.equal(big.status, 413);
  assert.equal(typeof big.body.error, 'string');
  // Der Dienst läuft weiter
  assert.equal((await s.put('alice', '/sharing', { share: true })).status, 200);
});

test('sharing.json ist nur für den Besitzer lesbar', async () => {
  const s = await fresh();
  await s.put('alice', '/sharing', { share: false });
  assert.equal(fs.statSync(s.file('sharing.json')).mode & 0o077, 0);
});

test('viele verschiedene Zugänge leeren den Zwischenspeicher gültiger Konten nicht', async () => {
  const s = await fresh();
  await s.get('alice', '/v1/me');
  const before = mock.calls(/\/Users\/Me/).length;
  for (let i = 1; i <= 40; i++) await s.get(BAD(0x20 + i), '/v1/me');
  await s.get('alice', '/v1/me');
  assert.equal(mock.calls(/\/Users\/Me/).length - before, 40, 'Alice kam aus dem Zwischenspeicher');
});

test('Dockerfile: kein root, Healthcheck', () => {
  const docker = fs.readFileSync(new URL('../../social/Dockerfile', import.meta.url), 'utf8');
  assert.match(docker, /^USER node$/m);
  assert.match(docker, /^HEALTHCHECK /m);
  assert.match(docker, /\/health/);
});
