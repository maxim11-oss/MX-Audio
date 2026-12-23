import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMock, startService, dispose, befriend, assertNoPlayback, waitFor, USERS } from './helpers.js';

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
// Steht der Dienst auf einem überlasteten Rechner länger als 30 s still, lehnt Node die schon wartende Anfrage danach mit 408
// ab. Um diese Zeitlimits geht es hier nicht (dafür hardening.test.js), darum lange Fristen.
const PATIENT = { HEADERS_TIMEOUT_MS: '1200000', REQUEST_TIMEOUT_MS: '1200000' };
const start = async ({ env, ...opts } = {}) => {
  const service = await startService(mock, { ...opts, env: { ...PATIENT, ...env } });
  services.push(service);
  return service;
};
// Protokolle aller Dienste, die dieser Lauf gestartet hat. Braucht startService unter Last einen zweiten Anlauf, hat schon der
// erste die Datei gerettet, und nur in dessen Protokoll steht der Rückfall (service.logs kennt bloß den letzten Anlauf).
const logFiles = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(`mx-social-log-${process.pid}-`));
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mx-social-store-'));
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('eine halbe tmp-Datei vom abgebrochenen Schreiben wird ignoriert und überschrieben', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'social.json'), JSON.stringify({ profiles: { [alice.id]: { bio: 'heil' } }, relations: {}, threads: {} }));
  fs.writeFileSync(path.join(dir, 'social.json.tmp'), '{"profiles":{"aaaa');
  fs.writeFileSync(path.join(dir, 'shares.json.tmp'), '{"shares":{"x');
  const s = await start({ dir });
  assert.equal((await s.get('alice', '/v1/me')).body.bio, 'heil');
  assert.equal((await s.put('alice', '/v1/me', { bio: 'neu' })).status, 200);
  assert.equal(fs.existsSync(path.join(dir, 'social.json.tmp')), false, 'tmp wurde umbenannt');
  assert.equal(s.readJson('social.json').profiles[alice.id].bio, 'neu');
});

test('beschädigte Hauptdatei: Rückfall auf das neueste Backup statt Absturz', async () => {
  const dir = tempDir();
  const first = await start({ dir, env: { BACKUP_REFRESH_MS: '150' } });
  await befriend(first, 'alice', 'bob');
  assert.equal((await first.put('alice', '/v1/me', { bio: 'gesichert' })).status, 200);
  // der letzte Stand wird nachgereicht: warten, bis die Kopie ihn enthält, statt fest zu schlafen
  const backupFile = path.join(dir, 'backup', `social-${today()}.json`);
  await waitFor(() => {
    try {
      return fs.readFileSync(backupFile, 'utf8').includes('gesichert');
    } catch {
      return false;
    }
  }, 'Sicherungskopie mit dem letzten Stand', 60000);
  const backup = path.join(dir, 'backup', `social-${today()}.json`);
  assert.equal(fs.existsSync(backup), true, 'tägliche Kopie angelegt');
  await first.stop();

  // Jetzt geht die Hauptdatei kaputt (abgeschnitten mitten im Text)
  const good = fs.readFileSync(path.join(dir, 'social.json'), 'utf8');
  fs.writeFileSync(path.join(dir, 'social.json'), good.slice(0, Math.floor(good.length / 2)));
  const earlier = new Set(logFiles());
  const second = await start({ dir });
  const logs = logFiles().filter((f) => !earlier.has(f)).map((f) => fs.readFileSync(path.join(os.tmpdir(), f), 'utf8'));
  assert.match(logs.join(''), new RegExp(`Rückfall auf social-${today()}`));
  assert.equal((await second.get('alice', '/v1/me')).body.bio, 'gesichert');
  assert.deepEqual((await second.get('alice', '/v1/friends')).body.friends.map((f) => f.id), [bob.id], 'Freundschaft ist wieder da');
  // Die Hauptdatei ist wieder heil, die kaputte liegt daneben
  assert.doesNotThrow(() => second.readJson('social.json'));
  assert.equal(fs.readdirSync(dir).some((f) => f.startsWith('social.json.defekt-')), true);
});

test('beschädigte Hauptdatei ohne Backup: Dienst startet leer und legt die Datei beiseite', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'social.json'), '{kaputt');
  fs.writeFileSync(path.join(dir, 'shares.json'), 'garbage');
  const s = await start({ dir });
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body, { friends: [], incoming: [], outgoing: [], blocked: [] });
  assert.deepEqual((await s.get('alice', '/v1/shares')).body, { outgoing: [], incoming: [] });
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.defekt-')).length, 2);
});

test('Backups: höchstens sieben, die ältesten fliegen raus, fehlende Hauptdatei kommt aus dem Backup', async () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'backup'));
  const old = Array.from({ length: 9 }, (_, i) => `2020-01-0${i + 1}`);
  for (const day of old) fs.writeFileSync(path.join(dir, 'backup', `social-${day}.json`), JSON.stringify({ profiles: {}, relations: {}, threads: {} }));
  const s = await start({ dir });
  await s.put('alice', '/v1/me', { bio: 'x' });
  const kept = fs.readdirSync(path.join(dir, 'backup')).filter((f) => f.startsWith('social-')).sort();
  assert.equal(kept.length, 7);
  assert.equal(kept.at(-1), `social-${today()}.json`);
  assert.equal(kept.includes('social-2020-01-01.json'), false);
  assert.equal(kept.includes('social-2020-01-09.json'), true);
  await s.stop();

  // Die Hauptdatei ist weg: das neueste Backup (von heute) springt ein
  fs.rmSync(path.join(dir, 'social.json'));
  const again = await start({ dir });
  assert.equal((await again.get('alice', '/v1/me')).body.bio, 'x');
});

test('parallele Schreibzugriffe: nichts geht verloren, Nummern bleiben lückenlos, Dateien bleiben lesbar', async () => {
  const s = await start();
  await befriend(s, 'alice', 'bob');
  const sends = [];
  for (let i = 0; i < 12; i++) sends.push(s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: `a${i}` }));
  for (let i = 0; i < 8; i++) sends.push(s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: `b${i}` }));
  const puts = [];
  for (let i = 0; i < 30; i++) puts.push(s.put(i % 2 ? 'alice' : 'bob', '/v1/me', { bio: `bio${i}`, showNow: i % 3 === 0 }));
  const results = await Promise.all([...sends, ...puts]);
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);

  const ids = results.slice(0, 20).map((r) => r.body.message.id).sort((a, b) => a - b);
  assert.deepEqual(ids, Array.from({ length: 20 }, (_, i) => i + 1));
  const pair = [alice.id, bob.id].sort().join('_');
  const lines = fs.readFileSync(path.join(s.dir, 'chat', `${pair}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 20);
  assert.deepEqual(lines.map((l) => l.id), Array.from({ length: 20 }, (_, i) => i + 1), 'in der Reihenfolge des Eintreffens');
  const social = s.readJson('social.json');
  assert.equal(social.threads[pair].last, 20);
  assert.deepEqual([social.threads[pair].unread[bob.id], social.threads[pair].unread[alice.id]], [12, 8]);
  assert.match(social.profiles[alice.id].bio, /^bio\d+$/);
  assert.match(social.profiles[bob.id].bio, /^bio\d+$/);
  assert.equal(fs.existsSync(path.join(s.dir, 'social.json.tmp')), false);
});

test('alles übersteht einen Neustart; eine halb geschriebene letzte Chatzeile bricht nichts', async () => {
  const dir = tempDir();
  const first = await start({ dir });
  await befriend(first, 'alice', 'bob');
  await first.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'bleibt' });
  await first.put('bob', '/v1/me', { bio: 'auch da' });
  await first.stop();

  const pair = [alice.id, bob.id].sort().join('_');
  fs.appendFileSync(path.join(dir, 'chat', `${pair}.jsonl`), '{"id":2,"from":"abc","at":1,"type":"te');
  const second = await start({ dir });
  assert.equal((await second.get('bob', '/v1/me')).body.bio, 'auch da');
  assert.deepEqual((await second.get('bob', '/v1/unread')).body, { total: 1, byFriend: { [alice.id]: 1 } });
  const next = await second.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'danach' });
  assert.equal(next.body.message.id, 2, 'Nummern laufen nach dem Neustart weiter');
  const list = (await second.get('alice', `/v1/threads/${bob.id}/messages`)).body.messages;
  assert.deepEqual(list.map((m) => m.text), ['bleibt', 'danach']);
});

test('Zähler hinkt der Datei hinterher (Absturz nach dem Anhängen): Nummern kollidieren nicht', async () => {
  const dir = tempDir();
  const first = await start({ dir });
  await befriend(first, 'alice', 'bob');
  await first.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'eins' });
  await first.stop();
  const pair = [alice.id, bob.id].sort().join('_');
  fs.appendFileSync(path.join(dir, 'chat', `${pair}.jsonl`), `${JSON.stringify({ id: 2, from: alice.id, at: 5, type: 'text', text: 'zwei' })}\n`);
  const second = await start({ dir });
  const sent = await second.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'drei' });
  assert.equal(sent.body.message.id, 3);
});
