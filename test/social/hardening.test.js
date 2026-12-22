import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startMock, startService, dispose, befriend, assertNoPlayback, waitFor, USERS, TRACKS } from './helpers.js';
import { createStore, MAX_MESSAGES } from '../../social/store.js';
import { SERVER_TIMEOUTS, createLimits, dropBody, hardenServer, LIMITS, watchRequest } from '../../social/limits.js';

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

test('Dockerfile: Alles, was service.js lädt, kommt ins Abbild', () => {
  const dir = new URL('../../social/', import.meta.url);
  const copied = fs.readFileSync(new URL('Dockerfile', dir), 'utf8').match(/^COPY (.+) \.\/$/m)[1].split(' ');
  const loaded = new Set(['service.js']);
  for (const name of loaded) {
    const source = fs.readFileSync(new URL(name, dir), 'utf8');
    for (const [, spec] of source.matchAll(/^(?:import|export)\s[^'"]*?['"](\.[^'"]+)['"]/gm)) loaded.add(spec.replace(/^\.\//, ''));
  }
  assert.ok(loaded.has('jam.js') && loaded.has('recap.js'), 'der Test findet die Importe');
  assert.deepEqual([...loaded].filter((name) => !copied.includes(name) && !(copied.includes('*.js') && /^[\w-]+\.js$/.test(name))), []);
});

// ── Runde 2, A1: langsame Verbindungen ohne Anmeldung ──
const rawSocket = (port) =>
  new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => resolve(socket));
    socket.resume();
    socket.on('error', () => {});
    socket.once('error', reject);
  });
const closedWithin = (socket, ms) =>
  new Promise((resolve) => {
    if (socket.destroyed) return resolve(true);
    const timer = setTimeout(() => resolve(false), ms);
    socket.once('close', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

test('A1: ein Upload mit falschem Token und tröpfelndem Rumpf wird nach der 401-Antwort getrennt', async () => {
  const s = await fresh({ env: { REJECT_GRACE_MS: '500' } });
  const socket = await rawSocket(s.port);
  let received = '';
  socket.on('data', (chunk) => (received += chunk));
  socket.write(`POST /upload?name=a.mp3 HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${BAD(0xab)}\r\nContent-Length: 100000000\r\n\r\n`);
  const drip = setInterval(() => socket.write('x'), 100);
  try {
    assert.equal(await closedWithin(socket, 5000), true, 'die Verbindung bleibt nicht offen');
    assert.match(received, /^HTTP\/1\.1 401/);
  } finally {
    clearInterval(drip);
    socket.destroy();
  }
  assert.equal((await s.get(null, '/health')).status, 200);
});

test('A1: ein Rumpf, der zu langsam kommt, bricht nach dem allgemeinen Zeitlimit ab (kein Upload)', async () => {
  const s = await fresh({ env: { REQUEST_TIMEOUT_MS: '800' } });
  const socket = await rawSocket(s.port);
  socket.write(`PUT /v1/me HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${USERS.alice.token}\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{`);
  const drip = setInterval(() => socket.write(' '), 100);
  try {
    assert.equal(await closedWithin(socket, 5000), true);
  } finally {
    clearInterval(drip);
    socket.destroy();
  }
});

test('A1: Kopfzeilen, die nie fertig werden, und stumme Verbindungen werden getrennt', async () => {
  const s = await fresh({ env: { HEADERS_TIMEOUT_MS: '1000' } });
  const silent = await rawSocket(s.port);
  const partial = await rawSocket(s.port);
  partial.write('GET /health HTTP/1.1\r\nHost: x\r\n');
  const drip = setInterval(() => partial.write('X-A: b\r\n'), 100);
  try {
    assert.equal(await closedWithin(silent, 6000), true);
    assert.equal(await closedWithin(partial, 6000), true);
  } finally {
    clearInterval(drip);
    silent.destroy();
    partial.destroy();
  }
});

test('A1: ein verlängerter (angemeldeter) Upload darf länger brauchen als das allgemeine Limit, aber nicht stillstehen', async () => {
  const server = hardenServer(
    http.createServer((req, res) => {
      const watch = watchRequest(req, 600);
      if (req.url === '/long') watch.extend(20_000, 1200);
      req.resume();
      req.on('end', () => res.end('ok'));
    }),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    // Ohne Verlängerung: nach dem allgemeinen Limit getrennt, auch wenn Bytes tröpfeln
    const quick = await rawSocket(port);
    quick.write('POST /quick HTTP/1.1\r\nHost: x\r\nContent-Length: 1000000\r\n\r\n');
    const dripQuick = setInterval(() => quick.write('x'), 100);
    assert.equal(await closedWithin(quick, 3000), true);
    clearInterval(dripQuick);
    // Mit Verlängerung: länger als das allgemeine Limit offen, solange Bytes kommen
    const long = await rawSocket(port);
    long.write('POST /long HTTP/1.1\r\nHost: x\r\nContent-Length: 1000000\r\n\r\n');
    const drip = setInterval(() => long.write('x'), 200);
    assert.equal(await closedWithin(long, 1800), false, 'der Upload läuft weiter');
    clearInterval(drip);
    // Stillstand: nach der Leerlaufzeit getrennt
    assert.equal(await closedWithin(long, 4000), true);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('A1: je Adresse nur begrenzt viele Verbindungen, danach geht es wieder', async () => {
  const s = await fresh({ env: { MAX_CONN_PER_IP: '4' } });
  const held = [];
  for (let i = 0; i < 4; i++) held.push(await rawSocket(s.port));
  // Die fünfte wird sofort getrennt
  const fifth = await rawSocket(s.port);
  assert.equal(await closedWithin(fifth, 2000), true);
  for (const socket of held) socket.destroy();
  let ok = false;
  for (let i = 0; i < 20 && !ok; i++) {
    ok = (await s.get(null, '/health').catch(() => ({ status: 0 }))).status === 200;
    if (!ok) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(ok, true);
});

test('A1: Limits-Helfer: dropBody trennt nur, wenn der Rumpf nicht fertig wird', async () => {
  const server = hardenServer(http.createServer((req, res) => {
    dropBody(req, res, 300);
    res.writeHead(401).end();
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const socket = await rawSocket(server.address().port);
    socket.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\nabc');
    assert.equal(await closedWithin(socket, 3000), true);
    socket.destroy();
    // Ein kleiner, vollständiger Rumpf lässt die Verbindung offen (Keep-Alive)
    const quick = await rawSocket(server.address().port);
    quick.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 3\r\n\r\nabc');
    assert.equal(await closedWithin(quick, 800), false);
    quick.destroy();
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

// ── Runde 2, A2: immer neue Tokens ──
test('A2: viele verschiedene abgelehnte Zugänge einer Adresse werden begrenzt, gültige Konten nie', async () => {
  const s = await fresh({ env: { UNKNOWN_TOKEN_MAX: '8' } });
  // Ein Zugang ist schon bestätigt
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
  const before = mock.state.log.length;
  const statuses = [];
  for (let i = 1; i <= 14; i++) statuses.push((await s.get(BAD(0x30 + i), '/v1/me')).status);
  assert.deepEqual(statuses.slice(0, 8), Array(8).fill(401));
  assert.deepEqual(statuses.slice(8), Array(6).fill(429));
  const asked = mock.state.log.slice(before).length;
  assert.ok(asked <= 8, `nur die ersten 8 gehen an Jellyfin (${asked})`);
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
  // Ein Zugang, den dieser Dienst noch nie bestätigt hat, wartet hinter einer solchen Adresse (Retry-After steht dabei);
  // eine andere Adresse oder der Ablauf des Fensters löst das
  const waiting = await s.get('bob', '/v1/me');
  assert.equal(waiting.status, 429);
  assert.ok(Number(waiting.headers.get('retry-after')) >= 1);
});

test('A2: Limits: die Grenze je Adresse zählt alle abgelehnten Zugänge, läuft ab, und prune läuft nicht bei jedem Aufruf', () => {
  let t = 0;
  const limits = createLimits({ now: () => t, unknownMax: 3, loginWindow: 1000 });
  for (let i = 0; i < 3; i++) limits.loginFailed('1.1.1.1', `t${i}`);
  assert.ok(limits.unknownBlocked('1.1.1.1') >= 1);
  assert.equal(limits.unknownBlocked('2.2.2.2'), 0);
  t = 1500;
  assert.equal(limits.unknownBlocked('1.1.1.1'), 0);
  // Über 20000 Einträge: Aufräumen höchstens alle 5 Sekunden, Ergebnisse bleiben richtig
  const many = createLimits({ now: () => t, loginWindow: 1000 });
  for (let i = 0; i < 20010; i++) many.loginFailed(`ip${i}`, 'x');
  const started = process.hrtime.bigint();
  for (let i = 0; i < 200; i++) many.loginFailed('burst', `k${i}`);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(ms < 1000, `200 Aufrufe über der Grenze brauchen ${ms} ms`);
  t += 6000;
  many.loginFailed('later', 'x');
  assert.equal(many.loginBlocked('ip1', 'x'), 0);
});

// ── Runde 2, B4: Upload ohne Schreibrecht im Musikordner ──
test('B4: Docker-Benutzer ist einstellbar, README und Beispiel nennen es', () => {
  const read = (name) => fs.readFileSync(new URL(`../../social/${name}`, import.meta.url), 'utf8');
  assert.match(read('docker-compose.yml'), /user: "\$\{SOCIAL_USER:-1000:1000\}"/);
  assert.match(read('README.md'), /SOCIAL_USER/);
  assert.match(read('.env.example'), /SOCIAL_USER/);
  assert.match(read('Dockerfile'), /^USER node$/m);
});
