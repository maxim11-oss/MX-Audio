// Der Dienst bei Aussetzern: beschädigte Dateien, Jellyfin mit Fehler 500, doppelt gesendete Nachrichten, gleichzeitige
// Änderungen und Daten, die in Stücken ankommen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { startMock, startService, dispose, befriend, assertNoPlayback, pause, USERS, TRACKS, PLAYLISTS } from './helpers.js';
import { createFriends } from '../../social/friends.js';
import { createUploads } from '../../social/upload.js';
import { pairKey } from '../../social/store.js';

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
const start = async (options) => {
  const service = await startService(mock, options);
  services.push(service);
  return service;
};
const folder = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-robust-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};

test('eine beschädigte Datei hält den Dienst nicht vom Starten ab, das Backup springt ein', async () => {
  const library = { [alice.id]: { items: [{ type: 'album', id: 'x1', addedAt: 1 }], updatedAt: 5 } };
  const dir = folder({
    'pins.json': '', // nach einem Stromausfall leer
    'library.json': '{"halb',
    'backup/library-2026-12-20.json': JSON.stringify(library),
    'lastfm.json': 'nix',
    'wishlists.json': '[]',
  });
  const s = await start({ dir });
  assert.equal((await s.get('alice', '/pins')).body.pins, null);
  assert.deepEqual((await s.get('alice', '/library')).body.library, library[alice.id].items);
  assert.equal((await s.get('alice', '/lastfm-account')).status, 404);
  assert.equal(fs.readdirSync(dir).filter((name) => name.includes('.defekt-')).length, 4, 'die kaputten Dateien liegen noch da');
});

test('sharing.json: ohne lesbaren Stand kein Start (sonst wären ausgeblendete Konten wieder sichtbar), mit Backup schon', async () => {
  const broken = folder({ 'sharing.json': '' });
  await assert.rejects(startService(mock, { dir: broken }), /beschädigt/);
  fs.rmSync(broken, { recursive: true });
  const s = await start({ dir: folder({ 'sharing.json': '', 'backup/sharing-2026-12-20.json': JSON.stringify({ hidden: [bob.id] }) }) });
  assert.equal((await s.get('bob', '/compare')).body.sharing, false);
});

test('Pins, Bibliothek und Wunschlisten bekommen eine tägliche Kopie, Last.fm-Zugänge nicht', async () => {
  const s = await start();
  await s.put('alice', '/pins', { pins: [{ type: 'album', id: 'a1', name: 'A' }] });
  await s.put('alice', '/library', { items: [{ type: 'album', id: 'a1', addedAt: 1 }] });
  await s.put('alice', '/lastfm-account', { username: 'alice', apiKey: 'ab'.repeat(16) });
  const names = fs.readdirSync(s.file('backup')).map((name) => name.replace(/-\d{4}-.*/, ''));
  assert.deepEqual(names.sort(), ['library', 'pins']);
  assert.equal(fs.readdirSync(s.dir).some((name) => name.endsWith('.tmp')), false);
});

test('Umlaute bleiben heil, auch wenn die Anfrage mitten in einem Zeichen geteilt ankommt', async () => {
  const s = await start();
  const raw = Buffer.from(JSON.stringify({ pins: [{ type: 'album', id: 'a1', name: 'Für Elise' }] }));
  const cut = raw.indexOf(0xc3) + 1;
  const { port } = new URL(s.base);
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ port, method: 'PUT', path: '/pins', headers: { Authorization: `Bearer ${alice.token}`, 'Content-Length': raw.length } }, (res) => res.resume().on('end', () => resolve(res.statusCode)));
    req.on('error', reject);
    req.write(raw.subarray(0, cut));
    setTimeout(() => req.end(raw.subarray(cut)), 150);
  });
  assert.equal(status, 200);
  assert.equal((await s.get('alice', '/pins')).body.pins[0].name, 'Für Elise');
});

test('Jellyfin meldet 500: wer schon angemeldet war, chattet weiter; ein unbekannter Zugang kommt nicht hinein', async () => {
  const s = await start({ env: { SESSION_MS: '50' } });
  await befriend(s, 'alice', 'bob');
  await pause(80);
  mock.state.failMe = true;
  try {
    assert.equal((await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'geht trotzdem' })).status, 200);
    assert.equal((await s.get('bob', '/v1/unread')).body.total, 1);
    const asked = mock.calls(/Users\/Me/).length;
    await s.get('alice', '/v1/unread');
    assert.equal(mock.calls(/Users\/Me/).length, asked, 'nicht bei jeder Anfrage erneut nachfragen');
    assert.equal((await s.get('carol', '/v1/unread')).status, 502);
    assert.equal((await s.get('ee'.repeat(16), '/v1/unread')).status, 502);
  } finally {
    mock.state.failMe = false;
  }
});

test('Chat: dieselbe Kennung legt keine zweite Nachricht an, auch nach einem Neustart', async () => {
  let s = await start();
  await befriend(s, 'alice', 'bob');
  const url = `/v1/threads/${bob.id}/messages`;
  const cid = 'c'.repeat(24);
  const first = await s.post('alice', url, { type: 'text', text: 'hallo', cid });
  const again = await s.post('alice', url, { type: 'text', text: 'hallo', cid });
  assert.deepEqual(again.body, first.body);
  assert.equal('cid' in first.body.message, false);
  await s.stop();
  s = await start({ dir: s.dir });
  assert.equal((await s.post('alice', url, { type: 'text', text: 'hallo', cid })).body.message.id, 1);
  const tracks = await Promise.all([1, 2].map(() => s.post('alice', url, { type: 'track', trackId: TRACKS.one.id, cid: 'd'.repeat(24) })));
  assert.deepEqual(tracks.map((res) => res.body.message.id), [2, 2]);
  assert.equal((await s.get('bob', '/v1/unread')).body.total, 2);
  // Der Freund mit derselben Kennung, eine andere Kennung und ältere Apps ohne Kennung: jeweils eine eigene Nachricht
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'hallo', cid })).body.message.id, 3);
  assert.equal((await s.post('alice', url, { type: 'text', text: 'hallo', cid: 'f'.repeat(24) })).body.message.id, 4);
  assert.equal((await s.post('alice', url, { type: 'text', text: 'hallo' })).body.message.id, 5);
  assert.equal((await s.post('alice', url, { type: 'text', text: 'hallo' })).body.message.id, 6);
});

test('fehlt das Bild einer Karte, kommt 404 und kein Pfad des Servers', async () => {
  const pair = pairKey(alice.id, bob.id);
  const dir = folder({
    'social.json': JSON.stringify({ relations: { [pair]: { state: 'friends', since: 1 } }, threads: { [pair]: { last: 1, unread: {} } } }),
    [`chat/${pair}.jsonl`]: `${JSON.stringify({ id: 1, from: bob.id, at: 1, type: 'text', text: 'x', wrapped: true })}\n`,
  });
  const s = await start({ dir });
  const res = await s.get('alice', `/v1/threads/${bob.id}/wrapped/1`);
  assert.equal(res.status, 404);
  assert.equal(JSON.stringify(res.body).includes('ENOENT'), false);
});

test('Playlist zweimal kurz hintereinander teilen ergibt eine Freigabe', async () => {
  mock.addPlaylist(PLAYLISTS[0], alice, 'Mix');
  const s = await start();
  await befriend(s, 'alice', 'bob');
  mock.state.postDelay = 100;
  try {
    await Promise.all([1, 2].map(() => s.post('alice', '/v1/shares', { playlistId: PLAYLISTS[0], friendId: bob.id })));
  } finally {
    mock.state.postDelay = 0;
  }
  assert.equal((await s.get('alice', '/v1/shares')).body.outgoing.length, 1);
});

// Ohne HTTP, damit das Nachschlagen genau im richtigen Moment hängt
function bare() {
  const store = { social: { profiles: {}, relations: {}, threads: {} }, saveSocial() {} };
  const gate = {};
  const held = (name, value) => (gate[name] ? gate[name].then(() => value) : Promise.resolve(value));
  const people = new Map([alice, bob].map((user) => [user.id, { id: user.id, name: user.name, active: true }]));
  const friends = createFriends({
    store,
    directory: { all: async () => people, get: (id) => held('get', people.get(id)) },
    hooks: { onEnd: async () => {} },
    enforce() {},
    lookupTrack: (me, id) => held('lookup', { id }),
    stats: {},
  });
  // Hält das Nachschlagen an; Rückgabe gibt es frei
  const hold = (name) => {
    let free;
    gate[name] = new Promise((resolve) => (free = resolve));
    return () => {
      gate[name] = null;
      free();
    };
  };
  return { store, friends, hold };
}

test('Anfrage annehmen, während der andere blockiert: Der Block gilt', async () => {
  const { store, friends, hold } = bare();
  const key = pairKey(alice.id, bob.id);
  store.social.relations[key] = { state: 'pending', from: alice.id, at: 1 };
  const free = hold('get');
  const accepted = friends.accept(bob, alice.id);
  await friends.block(alice, bob.id);
  free();
  await assert.rejects(accepted, (err) => err.status === 404);
  assert.equal(store.social.relations[key].state, 'blocked');
});

test('Profil auf zwei Geräten zugleich ändern: Keine Änderung geht verloren', async () => {
  const { store, friends, hold } = bare();
  store.social.profiles[alice.id] = { showRecent: true };
  const free = hold('lookup');
  const slow = friends.updateMe(alice, { favoriteTrackId: TRACKS.one.id });
  await friends.updateMe(alice, { showRecent: false });
  free();
  await slow;
  assert.equal(store.social.profiles[alice.id].showRecent, false);
  assert.equal(store.social.profiles[alice.id].favoriteTrackId, TRACKS.one.id);
});

test('nicht bestätigte Uploads verschwinden auch ohne weiteren Upload', async (t) => {
  const has = (await import('node:child_process')).spawnSync('ffmpeg', ['-version']).status === 0;
  if (!has) return t.skip('ffmpeg fehlt');
  const root = folder({});
  const wav = path.join(root, 'ton.wav');
  (await import('node:child_process')).spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=0.2', wav]);
  const data = fs.readFileSync(wav);
  const dir = path.join(root, 'Uploads');
  const uploads = createUploads({ dir, users: alice.id, ffprobePath: 'ffprobe', ffmpegPath: 'ffmpeg', check: () => null, pendingFor: 200, jellyfin: async () => ({ ok: true }), log: { error() {} } });
  const { Readable } = await import('node:stream');
  await uploads.receive(alice, 'ton.wav', Object.assign(Readable.from([data]), { headers: { 'content-length': String(data.length) } }), { review: true });
  assert.equal(fs.readdirSync(path.join(dir, '.incoming')).length, 1);
  await pause(700);
  assert.equal(fs.readdirSync(path.join(dir, '.incoming')).length, 0);
  fs.rmSync(root, { recursive: true });
});
