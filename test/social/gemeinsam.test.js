import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { commonListening } from '../../social/gemeinsam.js';
import { startMock, startService, dispose, befriend, assertNoPlayback, USERS } from './helpers.js';

// „Was wir gemeinsam hören“: die reine Rechnung (gemeinsam.js) und der Weg über /v1/profiles/{id}/common mit den Rechten.

const song = (id, name, artistId, artistName, ms = 200000) => [id, { id, name, artist: artistName, artistId, artistName, albumId: `alb-${id}`, hasImage: true, song: `${name.toLowerCase()}\u0000${artistName.toLowerCase()}`, ms }];
const plays = (entries) => new Map(Object.entries(entries));

// ── Rechnung ──
const library = new Map([
  song('s1', 'Lied A', 'xx', 'Band X'),
  song('s1b', 'Lied A', 'xx', 'Band X', 201000), // Album-Version derselben Aufnahme (±2 s)
  song('s1r', 'Lied A', 'xx', 'Band X', 260000), // Radio-Edit/Live: eigener Song
  song('s2', 'Lied B', 'xx', 'Band X'),
  song('s3', 'Lied C', 'yy', 'Band Y'),
  song('s4', 'Lied D', 'zz', 'Band Z'),
  song('s5', 'Lied E', 'ww', 'Band W'),
  song('s5b', 'Lied E', 'ww', 'Band W', 199500),
  song('s6', 'Lied F', 'vv', 'Band V'),
  song('s7', 'Lied G', 'vv', 'Band V'),
  song('s8', 'Lied H', 'vv', 'Band V', 0), // Länge unbekannt: nie mit einer anderen Version zusammen
  song('s8b', 'Lied H', 'vv', 'Band V', 0),
]);
const info = (id) => library.get(id) || null;

test('Rechnung: Versionen eines Songs zählen zusammen, sortiert nach dem kleineren Wert', () => {
  const mine = plays({ s1: 2, s1b: 3, s2: 9, s3: 1, s1r: 4 });
  const theirs = plays({ s1: 6, s2: 1, s3: 30, s1b: 1, s1r: 0 });
  const out = commonListening(mine, theirs, info);
  // Lied A (Single + Album): 5 und 7; Lied B 9 und 1; Lied C 1 und 30; Radio-Edit hört der Freund nie
  assert.deepEqual(out.tracks.map((t) => [t.name, t.mine, t.theirs]), [['Lied A', 5, 7], ['Lied C', 1, 30], ['Lied B', 9, 1]]);
  assert.deepEqual(out.tracks.map((t) => t.id), ['s1', 's3', 's2'], 'der Vertreter ist die meistgehörte Version');
  // Künstler: X 18 und 8, Y 1 und 30; nach dem kleineren Wert zuerst X (8), dann Y (1)
  assert.deepEqual(out.artists.map((a) => [a.id, a.name, a.mine, a.theirs]), [['xx', 'Band X', 18, 8], ['yy', 'Band Y', 1, 30]]);
});

test('Rechnung: der kleinere Wert zählt, nicht die Summe; Gleichstand nach Summe, dann Name', () => {
  const mine = plays({ s2: 50, s3: 10, s4: 10, s5: 10 });
  const theirs = plays({ s2: 2, s3: 9, s4: 9, s5: 12 });
  const names = commonListening(mine, theirs, info).tracks.map((t) => t.name);
  // min: B 2, C 9, D 9, E 10 → E, dann C und D (gleiche Summe 19: nach Name), dann B; nur drei bleiben
  assert.deepEqual(names, ['Lied E', 'Lied C', 'Lied D']);
});

test('Rechnung: höchstens 3 Songs und nur, was beide gehört haben', () => {
  const mine = plays({ s1: 1, s2: 1, s3: 1, s4: 1, s5: 1, s6: 9 });
  const theirs = plays({ s1: 1, s2: 1, s3: 1, s4: 1, s5: 1 });
  const out = commonListening(mine, theirs, info);
  assert.equal(out.tracks.length, 3);
  assert.equal(out.tracks.some((t) => t.id === 's6'), false, 'nur ich: gemeinsam ist es nicht');
  assert.equal(out.artists.some((a) => a.id === 'vv'), false);
});

test('Rechnung: Tipp ist der meistgehörte Song des Freundes ab 3 Wiedergaben, den ich über alle Versionen nie hörte', () => {
  const mine = plays({ s5b: 1, s1: 4 });
  const theirs = plays({ s5: 20, s6: 4, s7: 3, s8: 2, s1: 9 });
  const out = commonListening(mine, theirs, info);
  assert.equal(out.tip.id, 's6', 'Lied E zählt nicht: eine andere Version habe ich gehört; Lied G hat weniger Wiedergaben');
  assert.deepEqual(out.tip, { id: 's6', name: 'Lied F', artist: 'Band V', albumId: 'alb-s6', hasImage: true, plays: 4 });
  // Genau 3 reichen, 2 nicht
  assert.equal(commonListening(plays({}), plays({ s7: 3 }), info).tip.id, 's7');
  assert.equal(commonListening(plays({}), plays({ s7: 2 }), info).tip, null);
});

test('Rechnung: Tipp über Versionen des Freundes zusammengezählt, die meistgehörte Version steht dafür', () => {
  const out = commonListening(plays({}), plays({ s1: 2, s1b: 2 }), info);
  assert.equal(out.tip.plays, 4, '2 + 2 reichen als Song');
  assert.equal(out.tip.id, 's1', 'bei Gleichstand die kleinere Kennung');
  // Hat man eine Version selbst gehört, gibt es keinen Tipp
  assert.equal(commonListening(plays({ s1b: 1 }), plays({ s1: 8 }), info).tip, null);
});

test('Rechnung: leere Fälle', () => {
  const none = { artists: [], tracks: [], tip: null };
  assert.deepEqual(commonListening(plays({}), plays({}), info), none);
  assert.deepEqual(commonListening(plays({ s1: 5 }), plays({}), info), none, 'der Freund hat nichts gehört');
  // Nichts Gemeinsames, Freund hört nur Wenig
  assert.deepEqual(commonListening(plays({ s1: 5 }), plays({ s3: 2 }), info), none);
  // Unbekannte Titel (aus der Bibliothek gelöscht) fallen weg
  assert.deepEqual(commonListening(plays({ gone: 5 }), plays({ gone: 5 }), info), none);
  // Ohne eigene Wiedergaben bleibt der Tipp
  assert.equal(commonListening(plays({}), plays({ s3: 5 }), info).tip.id, 's3');
});

test('Rechnung: ohne Länge werden Titel nicht zusammengelegt, Kandidaten für Künstler sind begrenzt', () => {
  const out = commonListening(plays({ s8: 2, s8b: 2 }), plays({ s8: 2, s8b: 2 }), info);
  assert.equal(out.tracks.length, 2);
  const many = new Map(Array.from({ length: 10 }, (_, i) => song(`m${i}`, `Song ${i}`, `art${i}`, `Künstler ${i}`)));
  const both = plays(Object.fromEntries([...many.keys()].map((id, i) => [id, i + 1])));
  const big = commonListening(both, both, (id) => many.get(id) || null);
  assert.equal(big.artists.length, 6);
  assert.equal(big.artists[0].name, 'Künstler 9');
  assert.equal(big.tracks.length, 3);
});

// ── Dienst ──
const { alice, bob, carol } = USERS;
const ID = (letter) => letter.repeat(32);
let mock;
const services = [];
before(async () => {
  mock = await startMock();
  // Zwei Versionen von Lied A, ein Lied nur bei Bob (Tipp), eines nur bei Alice
  mock.addTrack({ id: ID('1'), name: 'Lied A', artist: 'Band X', artistId: ID('d') });
  mock.addTrack({ id: ID('2'), name: 'Lied A', artist: 'Band X', artistId: ID('d'), ms: 201000, albumId: ID('c') });
  mock.addTrack({ id: ID('3'), name: 'Lied B', artist: 'Band X', artistId: ID('d') });
  mock.addTrack({ id: ID('4'), name: 'Nur Bob', artist: 'Band Y', artistId: ID('e') });
  mock.addTrack({ id: ID('5'), name: 'Nur Alice', artist: 'Band Z', artistId: ID('f') });
  mock.addTrack({ id: ID('6'), name: 'Nur Carol', artist: 'Band X', artistId: ID('d') });
});
after(async () => {
  for (const service of services) await dispose(service);
  assertNoPlayback(mock, assert);
  await mock.close();
});
beforeEach(() => {
  mock.state.perItem = [
    [alice.id, ID('1'), 4],
    [alice.id, ID('3'), 2],
    [alice.id, ID('5'), 7],
    [bob.id, ID('2'), 6],
    [bob.id, ID('3'), 9],
    [bob.id, ID('4'), 5],
    [carol.id, ID('6'), 40],
    [carol.id, ID('4'), 40],
  ];
});
const fresh = async () => {
  const service = await startService(mock);
  services.push(service);
  await befriend(service, 'alice', 'bob');
  return service;
};

test('/profiles/{id}/common: Künstler, Songs und Tipp, nur Zahlen von Alice und Bob', async () => {
  const s = await fresh();
  const res = await s.get('alice', `/v1/profiles/${bob.id}/common`);
  assert.equal(res.status, 200);
  assert.equal(res.body.visible, true);
  assert.deepEqual(res.body.artists, [{ id: ID('d'), name: 'Band X', mine: 6, theirs: 15, hasImage: true }]);
  // Lied A: Single (Alice 4) und Album-Version (Bob 6) sind ein Song, 4 und 6; die meistgehörte Version steht dafür
  assert.deepEqual(res.body.tracks.map((t) => [t.id, t.name, t.mine, t.theirs]), [[ID('2'), 'Lied A', 4, 6], [ID('3'), 'Lied B', 2, 9]]);
  assert.equal(res.body.tip.name, 'Nur Bob');
  assert.equal(res.body.tip.plays, 5);
  // Carol (40 Wiedergaben) taucht nirgends auf
  assert.equal(JSON.stringify(res.body).includes('Carol'), false);
  assert.equal(JSON.stringify(res.body).includes(carol.id), false);
  assert.equal(res.body.tracks.some((t) => t.name === 'Nur Carol'), false);
  // Aus Bobs Sicht dreht sich die Rechnung um: Der Tipp ist Alices „Nur Alice“
  const back = await s.get('bob', `/v1/profiles/${alice.id}/common`);
  assert.equal(back.body.tip.name, 'Nur Alice');
  assert.deepEqual(back.body.artists.map((a) => [a.mine, a.theirs]), [[15, 6]]);
});

test('/profiles/{id}/common: ohne Freundschaft, für Unbekannte und für sich selbst 404', async () => {
  const s = await fresh();
  assert.equal((await s.get('alice', `/v1/profiles/${carol.id}/common`)).status, 404, 'Carol ist kein Freund');
  assert.equal((await s.get('carol', `/v1/profiles/${bob.id}/common`)).status, 404);
  assert.equal((await s.get('alice', `/v1/profiles/${alice.id}/common`)).status, 404, 'das eigene Profil hat das nicht');
  assert.equal((await s.get('alice', `/v1/profiles/${'f'.repeat(32)}/common`)).status, 404);
  assert.equal((await s.get('alice', '/v1/profiles/kaputt/common')).status, 404);
  assert.equal((await s.get(null, `/v1/profiles/${bob.id}/common`)).status, 401);
  // Freundschaft beendet: sofort kein Zugriff mehr
  await s.del('alice', `/v1/friends/${bob.id}`);
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/common`)).status, 404);
});

test('/profiles/{id}/common: nichts, wenn der Freund Top-Listen oder Hördaten nicht zeigt', async () => {
  const s = await fresh();
  const hidden = { visible: false, artists: [], tracks: [], tip: null };
  assert.equal((await s.put('bob', '/v1/me', { showTop: false })).status, 200);
  assert.deepEqual((await s.get('alice', `/v1/profiles/${bob.id}/common`)).body, hidden, 'showTop aus');
  await s.put('bob', '/v1/me', { showTop: true });
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/common`)).body.visible, true);
  assert.equal((await s.put('bob', '/sharing', { share: false })).status, 200);
  assert.deepEqual((await s.get('alice', `/v1/profiles/${bob.id}/common`)).body, hidden, 'Hördaten nicht geteilt');
  await s.put('bob', '/sharing', { share: true });
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/common`)).body.visible, true);
});

test('/profiles/{id}/common: ohne Gemeinsames kommt eine leere, gültige Antwort', async () => {
  const s = await fresh();
  mock.state.perItem = [[alice.id, ID('5'), 3], [bob.id, ID('4'), 2]];
  const res = await s.get('alice', `/v1/profiles/${bob.id}/common`);
  assert.deepEqual(res.body, { visible: true, artists: [], tracks: [], tip: null });
});
