import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMock, startService, dispose, assertNoPlayback, USERS } from './helpers.js';
import { createStore } from '../../social/store.js';

const { alice, bob } = USERS;
const PAIR = [alice.id, bob.id].sort().join('_');
const TOTAL = 130; // drei Seiten zu je 50: 81-130, 31-80, 1-30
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

// Ein Verlauf mit TOTAL Nachrichten, schon beim Start vorhanden (die Obergrenzen je Minute gelten für den Test nicht)
function seed(total = TOTAL) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-social-hist-'));
  fs.mkdirSync(path.join(dir, 'chat'));
  const lines = Array.from({ length: total }, (_, i) => JSON.stringify({ id: i + 1, from: i % 2 ? bob.id : alice.id, at: 1000 + i, type: 'text', text: `m${i + 1}` }));
  fs.writeFileSync(path.join(dir, 'chat', `${PAIR}.jsonl`), `${lines.join('\n')}\n`);
  const social = {
    profiles: {},
    relations: { [PAIR]: { state: 'friends', since: 1 } },
    threads: { [PAIR]: { last: total, unread: {}, lastAt: 1000 + total, lastFrom: bob.id, lastType: 'text', lastPreview: `m${total}` } },
  };
  fs.writeFileSync(path.join(dir, 'social.json'), JSON.stringify(social));
  return dir;
}
const start = async (env) => {
  const service = await startService(mock, { dir: seed(), env });
  services.push(service);
  return service;
};
const ids = (res) => res.body.messages.map((m) => m.id);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const url = `/v1/threads/${bob.id}/messages`;

test('erstes Öffnen: die neuesten Nachrichten, aufsteigend, mit hasMore', async () => {
  const s = await start();
  const res = await s.get('alice', url);
  assert.equal(res.status, 200);
  assert.deepEqual(ids(res), range(81, 130));
  assert.equal(res.body.hasMore, true);
  assert.equal(res.body.last, 130);
  assert.equal(res.body.messages.at(-1).text, 'm130');
});

test('before: ältere Seiten, lückenlos bis zum Anfang, ohne Duplikate', async () => {
  const s = await start();
  const second = await s.get('alice', `${url}?before=81`);
  assert.deepEqual(ids(second), range(31, 80));
  assert.equal(second.body.hasMore, true);
  const third = await s.get('alice', `${url}?before=31`);
  assert.deepEqual(ids(third), range(1, 30));
  assert.equal(third.body.hasMore, false);
  assert.deepEqual((await s.get('alice', `${url}?before=1`)).body, { messages: [], last: 130, hasMore: false });
  assert.deepEqual((await s.get('alice', `${url}?before=0`)).body.messages, []);
  // Eine Nummer mitten in der Seite und eine hinter dem Ende
  assert.deepEqual(ids(await s.get('alice', `${url}?before=60`)), range(10, 59));
  assert.deepEqual(ids(await s.get('alice', `${url}?before=99999`)), range(81, 130));
  // Alle drei Seiten zusammen sind der ganze Verlauf
  const all = [...ids(third), ...ids(second), ...range(81, 130)];
  assert.deepEqual(all, range(1, TOTAL));
});

test('after: von vorn nachladen, hasMore meldet, ob noch Neueres kommt', async () => {
  const s = await start();
  const first = await s.get('alice', `${url}?after=0`);
  assert.deepEqual(ids(first), range(1, 50));
  assert.equal(first.body.hasMore, true);
  assert.deepEqual(ids(await s.get('alice', `${url}?after=50`)), range(51, 100));
  const tail = await s.get('alice', `${url}?after=100`);
  assert.deepEqual(ids(tail), range(101, 130));
  assert.equal(tail.body.hasMore, false);
  assert.deepEqual(ids(await s.get('alice', `${url}?after=120`)), range(121, 130));
  assert.deepEqual((await s.get('alice', `${url}?after=130`)).body, { messages: [], last: 130, hasMore: false });
  assert.deepEqual((await s.get('alice', `${url}?after=99999`)).body.messages, []);
  // Neue Nachricht: erscheint am Ende der neuesten Seite und über after
  assert.equal((await s.post('alice', url, { type: 'text', text: 'neu' })).body.message.id, 131);
  assert.deepEqual(ids(await s.get('alice', url)), range(82, 131));
  assert.deepEqual(ids(await s.get('alice', `${url}?after=130`)), [131]);
  assert.deepEqual(ids(await s.get('bob', `${url.replace(bob.id, alice.id)}?before=82`)), range(32, 81));
});

test('ungültige oder fehlende Angaben: 400 bei Unbrauchbarem, leer oder fehlend heißt neueste Seite', async () => {
  const s = await start({ WAIT_MS: '300' });
  for (const query of ['after=abc', 'after=-1', 'after=1.5', 'after=1e3', 'after=0x10', 'after=%20', 'after=99999999999999999', 'before=abc', 'before=-5', 'before=2.0', 'after=1&before=2', 'after=5&before=5']) {
    const res = await s.get('alice', `${url}?${query}`);
    assert.equal(res.status, 400, query);
    assert.equal(typeof res.body.error, 'string', query);
  }
  assert.deepEqual(ids(await s.get('alice', `${url}?after=`)), range(81, 130), 'leer wie fehlend');
  assert.deepEqual(ids(await s.get('alice', `${url}?before=`)), range(81, 130));
  assert.deepEqual(ids(await s.get('alice', `${url}?after=007`)), range(8, 57), 'führende Nullen sind gültig');
  // wait: ungültig ist 400, fehlend wartet auf Neues statt den Verlauf zu liefern
  const wait = `/v1/threads/${bob.id}/wait`;
  assert.equal((await s.get('alice', `${wait}?after=abc`)).status, 400);
  const idle = await s.get('alice', wait);
  assert.deepEqual([idle.status, idle.body.messages, idle.body.last], [200, [], 130]);
  assert.deepEqual(ids(await s.get('alice', `${wait}?after=128`)), [129, 130]);
  // Fremde bekommen auch bei ungültigen Angaben nur 404
  assert.equal((await s.get('carol', `/v1/threads/${alice.id}/messages?after=abc`)).status, 404);
});

test('Playlist-Karten und Nachrichtenarten bleiben auf jeder Seite gleich aufgebaut', async () => {
  const s = await start();
  const page = (await s.get('alice', `${url}?before=11`)).body.messages;
  assert.deepEqual(Object.keys(page[0]), ['id', 'from', 'at', 'type', 'text']);
});

test('Zwischenspeicher: ein unveränderter Verlauf wird nicht erneut geparst, Änderungen werden erkannt', () => {
  const dir = seed();
  const store = createStore(dir, { log: { error() {} } });
  const file = path.join(dir, 'chat', `${PAIR}.jsonl`);
  const real = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = (name, ...rest) => {
    if (String(name) === file) reads += 1;
    return real(name, ...rest);
  };
  try {
    for (let i = 0; i < 6; i++) assert.equal(store.readPage(PAIR, { limit: 50 }).messages.length, 50);
    assert.equal(reads, 1, 'sechs Polls, ein Einlesen');
    // Eigene Nachrichten gehen gleich in den Zwischenspeicher
    reads = 0;
    const id = store.appendMessage(PAIR, { from: alice.id, at: 1, type: 'text', text: 'eigene' });
    assert.equal(id, TOTAL + 1);
    assert.equal(store.readPage(PAIR, { after: TOTAL }).messages[0].text, 'eigene');
    assert.equal(store.readPage(PAIR, { limit: 50 }).messages.at(-1).id, TOTAL + 1);
    assert.equal(reads <= 1, true, `höchstens das Einlesen für die ID-Prüfung, war ${reads}`);
    // Eine fremde Änderung an der Datei wird erkannt
    reads = 0;
    fs.appendFileSync(file, `${JSON.stringify({ id: TOTAL + 2, from: bob.id, at: 2, type: 'text', text: 'von außen' })}\n`);
    assert.equal(store.readPage(PAIR, { after: TOTAL + 1 }).messages[0].text, 'von außen');
    assert.equal(reads, 1);
    assert.equal(store.readPage(PAIR, { limit: 50 }).messages.length, 50);
    assert.equal(reads, 1);
    // Löschen räumt auf
    store.deleteThread(PAIR);
    assert.deepEqual(store.readPage(PAIR, { limit: 50 }), { messages: [], hasMore: false });
  } finally {
    fs.readFileSync = real;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
