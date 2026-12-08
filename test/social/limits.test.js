import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMock, startService, dispose, befriend, assertNoPlayback, USERS, PLAYLISTS, TRACKS } from './helpers.js';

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
const retryAfter = (res) => Number(res.headers.get('retry-after'));

test('20 Nachrichten je Minute, die 21. bekommt 429 mit Retry-After; andere Konten sind frei', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const url = `/v1/threads/${bob.id}/messages`;
  for (let i = 1; i <= 20; i++) assert.equal((await s.post('alice', url, { type: 'text', text: `n${i}` })).status, 200, `Nachricht ${i}`);
  const blocked = await s.post('alice', url, { type: 'text', text: 'zu viel' });
  assert.equal(blocked.status, 429);
  assert.equal(Number.isInteger(retryAfter(blocked)) && retryAfter(blocked) >= 1 && retryAfter(blocked) <= 60, true, `Retry-After ${blocked.headers.get('retry-after')}`);
  assert.equal(typeof blocked.body.error, 'string');
  // Auch Songs zählen
  assert.equal((await s.post('alice', url, { type: 'track', trackId: TRACKS.one.id })).status, 429);
  // Bob hat sein eigenes Kontingent
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'ich darf' })).status, 200);
  // Die abgelehnte Nachricht ist nicht angekommen
  assert.equal((await s.get('bob', `/v1/threads/${alice.id}/messages`)).body.messages.length, 21);
});

test('120 Anfragen je Minute und Konto', async () => {
  const s = await fresh();
  const codes = [];
  for (let batch = 0; batch < 6; batch++) codes.push(...(await Promise.all(Array.from({ length: 20 }, () => s.get('alice', '/v1/me')))).map((r) => r.status));
  assert.equal(codes.length, 120);
  assert.deepEqual([...new Set(codes)], [200]);
  const blocked = await s.get('alice', '/v1/me');
  assert.equal(blocked.status, 429);
  assert.equal(retryAfter(blocked) >= 1, true);
  assert.equal((await s.get('alice', '/v1/friends')).status, 429, 'für alle /v1-Routen');
  assert.equal((await s.get('bob', '/v1/me')).status, 200, 'anderes Konto');
});

test('10 Freundschaftsanfragen je Stunde', async () => {
  const s = await fresh();
  for (let i = 1; i <= 10; i++) assert.equal((await s.post('alice', '/v1/friends/requests', { userId: bob.id })).status, 200, `Anfrage ${i}`);
  const blocked = await s.post('alice', '/v1/friends/requests', { userId: bob.id });
  assert.equal(blocked.status, 429);
  assert.equal(retryAfter(blocked) > 60, true, 'Fenster ist eine Stunde');
  assert.equal(retryAfter(blocked) <= 3600, true);
  // Bob kann trotzdem anfragen (eigenes Kontingent) und das nimmt Alices Anfrage an
  assert.deepEqual((await s.post('bob', '/v1/friends/requests', { userId: alice.id })).body, { state: 'friends' });
});

test('5 Freigaben je Stunde', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  PLAYLISTS.slice(0, 6).forEach((id, i) => mock.addPlaylist(id, alice, `Liste ${i}`));
  for (let i = 0; i < 5; i++) assert.equal((await s.post('alice', '/v1/shares', { playlistId: PLAYLISTS[i], friendId: bob.id })).status, 201, `Freigabe ${i + 1}`);
  const blocked = await s.post('alice', '/v1/shares', { playlistId: PLAYLISTS[5], friendId: bob.id });
  assert.equal(blocked.status, 429);
  assert.equal(retryAfter(blocked) > 60, true);
  assert.equal(mock.state.playlists.get(PLAYLISTS[5]).shares.size, 0, 'bei Jellyfin wurde nichts gesetzt');
  // Dasselbe nochmals freigeben kostet nichts
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: PLAYLISTS[0], friendId: bob.id })).status, 200);
});

test('höchstens 100 Freunde und 20 offene Anfragen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-social-seed-'));
  const fake = (n) => n.toString(16).padStart(32, '0');
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const relations = {};
  // Alice hat 100 Freunde (erfundene Kennungen); Bob hat 20 offene Anfragen an erfundene Konten
  for (let n = 1; n <= 100; n++) relations[key(alice.id, fake(n))] = { state: 'friends', since: 1 };
  for (let n = 101; n <= 120; n++) relations[key(bob.id, fake(n))] = { state: 'pending', from: bob.id, at: 1 };
  fs.writeFileSync(path.join(dir, 'social.json'), JSON.stringify({ profiles: {}, relations, threads: {} }));
  const s = await fresh({ dir });
  const full = await s.post('alice', '/v1/friends/requests', { userId: USERS.carol.id });
  assert.equal(full.status, 409);
  const many = await s.post('bob', '/v1/friends/requests', { userId: USERS.carol.id });
  assert.equal(many.status, 409);
  // Carol (frei) fragt Bob an: Bob kann annehmen, aber Alice (voll) kann nicht annehmen
  await s.post('carol', '/v1/friends/requests', { userId: alice.id });
  assert.equal((await s.post('alice', `/v1/friends/requests/${USERS.carol.id}/accept`)).status, 409);
  assert.equal((await s.post('carol', '/v1/friends/requests', { userId: bob.id })).status, 200);
  assert.equal((await s.post('bob', `/v1/friends/requests/${USERS.carol.id}/accept`)).status, 200);
  // Eine Anfrage zurückziehen schafft wieder Platz
  assert.equal((await s.del('bob', `/v1/friends/${fake(101)}`)).status, 200);
  assert.deepEqual((await s.post('bob', '/v1/friends/requests', { userId: alice.id })).body, { state: 'outgoing' });
});

test('falsche Anmeldungen: je Adresse begrenzt, X-Forwarded-For nur vom eingetragenen Proxy', async () => {
  // Ohne TRUSTED_PROXY zählt die direkte Gegenstelle, ein gefälschter Header hilft nicht
  const direct = await fresh({ env: { LOGIN_FAIL_MAX: '5' } });
  for (let i = 0; i < 5; i++) {
    const bad = await direct.get('ee'.repeat(16), '/v1/me', { headers: { 'X-Forwarded-For': `10.0.0.${i}` } });
    assert.equal(bad.status, 401);
  }
  const locked = await direct.get('ee'.repeat(16), '/v1/me', { headers: { 'X-Forwarded-For': '10.9.9.9' } });
  assert.equal(locked.status, 429);
  assert.equal(retryAfter(locked) >= 1, true);
  // Die Sperre gilt nur für diesen Zugang von dieser Adresse, gültige Konten bleiben frei (siehe hardening.test.js)
  assert.equal((await direct.get('alice', '/v1/me')).status, 200);
  assert.notEqual((await direct.get('alice', '/stats')).status, 429, 'auch die alten Routen');
  assert.equal((await direct.get(null, '/health')).status, 200, 'health bleibt offen');

  // Hinter dem eingetragenen Proxy zählt der Eintrag aus dem Header
  const proxied = await fresh({ env: { LOGIN_FAIL_MAX: '5', TRUSTED_PROXY: '127.0.0.1' } });
  for (let i = 0; i < 5; i++) assert.equal((await proxied.get('ee'.repeat(16), '/v1/me', { headers: { 'X-Forwarded-For': '203.0.113.7' } })).status, 401);
  assert.equal((await proxied.get('ee'.repeat(16), '/v1/me', { headers: { 'X-Forwarded-For': '203.0.113.7' } })).status, 429);
  assert.equal((await proxied.get('alice', '/v1/me', { headers: { 'X-Forwarded-For': '203.0.113.7' } })).status, 200, 'gültiges Konto hinter derselben Adresse');
  assert.equal((await proxied.get('alice', '/v1/me', { headers: { 'X-Forwarded-For': '203.0.113.8' } })).status, 200, 'ein anderer Client hinter demselben Proxy');
  // Ein Angreifer, der einen eigenen Eintrag vorne anhängt, ändert nichts: der letzte Eintrag stammt vom Proxy
  assert.equal((await proxied.get('ee'.repeat(16), '/v1/me', { headers: { 'X-Forwarded-For': '198.51.100.1, 203.0.113.7' } })).status, 429);
});

test('erfolgreiche Anmeldungen sperren nie, auch nicht viele', async () => {
  const s = await fresh({ env: { LOGIN_FAIL_MAX: '3' } });
  for (let i = 0; i < 10; i++) assert.equal((await s.get('alice', '/v1/unread')).status, 200);
});
