// Aufruf: node --test test/coalesce.test.js
// Gleiche JSON-Anfragen an /jf/* teilen sich eine Anfrage an Jellyfin (server/coalesce.js); die Versionsliste und die
// Statistik werden über die Routen von createMusic geprüft.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';
import { createCoalescer } from '../server/coalesce.js';

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

test('coalesce: zwei gleichzeitige Aufrufe, ein Start; danach wird nichts gemerkt', async () => {
  const sharing = createCoalescer();
  let starts = 0;
  const start = async () => (starts++, await tick(5), { n: starts });
  const a = sharing.join('k', start);
  const b = sharing.join('k', start);
  assert.equal(a.shared(), true);
  assert.deepEqual(await a.result, await b.result);
  assert.equal(starts, 1);
  assert.equal(sharing.size(), 0);
  // nach dem Ende: neue Anfrage, neues Ergebnis
  assert.deepEqual(await sharing.join('k', start).result, { n: 2 });
  // andere Schlüssel teilen nichts
  await Promise.all([sharing.join('x', start).result, sharing.join('y', start).result]);
  assert.equal(starts, 4);
});

test('coalesce: Abbruch erst, wenn alle gegangen sind', async () => {
  const sharing = createCoalescer();
  let signal;
  const start = (s) => ((signal = s), new Promise((resolve) => setTimeout(resolve, 30, 'fertig')));
  const a = sharing.join('k', start);
  const b = sharing.join('k', start);
  await tick(1);
  a.leave();
  assert.equal(signal.aborted, false);
  assert.equal(await b.result, 'fertig');
  // alle weg: die Anfrage bricht ab, die nächste startet neu
  const c = sharing.join('z', start);
  const d = sharing.join('z', start);
  await tick(1);
  const aborted = signal;
  c.leave();
  d.leave();
  d.leave();
  assert.equal(aborted.aborted, true);
  assert.equal(sharing.size(), 0);
});

test('coalesce: Fehler gehen an alle, nichts bleibt hängen', async () => {
  const sharing = createCoalescer();
  const start = async () => Promise.reject(new Error('kaputt'));
  const a = sharing.join('k', start);
  const b = sharing.join('k', start);
  await assert.rejects(a.result, /kaputt/);
  await assert.rejects(b.result, /kaputt/);
  assert.equal(sharing.size(), 0);
});

// ── über die Routen ──
const listen = (handler, port = 0) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(port, '127.0.0.1', () => resolve(server));
  });
const user = 'a'.repeat(32);
const song = (n) => ({ Id: String(n).padStart(32, '0'), Name: `Titel ${n}`, Artists: ['K'], AlbumArtist: 'K', RunTimeTicks: 1e9, Album: 'Alb' });

// Ein Jellyfin, das mitzählt, was bei ihm ankommt; respond(req, res) darf verzögern
// port: derselbe Jellyfin wie bei einem früheren Aufruf (gleiche Adresse nach einem Neustart)
async function setup({ respond, dataDir, port } = {}) {
  const seen = [];
  const closed = [];
  const upstream = await listen((req, res) => {
    seen.push(req.url);
    req.on('close', () => !res.writableEnded && closed.push(req.url));
    if (respond) return respond(req, res, seen.length);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ Items: [song(1)] }));
  }, port);
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: user, userName: 'x' }, deviceId: 'd' }, save() {} };
  const music = createMusic(store, url, { enrichAll: (data) => data, enrich: (item) => item, start() {} }, 'PC', null, { dataDir });
  const app = express();
  app.use(express.json());
  app.use('/music', music.router);
  const server = await listen(app);
  const at = `http://127.0.0.1:${server.address().port}/music`;
  return {
    seen,
    closed,
    at,
    port: upstream.address().port,
    store,
    close() {
      server.close();
      server.closeAllConnections();
      upstream.close();
      upstream.closeAllConnections();
    },
  };
}
const slowJson = (ms, body = { Items: [song(1)] }) => (req, res) => setTimeout(() => (res.writeHead(200, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(body))), ms);
const LIST = '/jf/Items?userId=me&includeItemTypes=MusicAlbum&recursive=true&limit=12';

test('/jf: zwei gleichzeitige gleiche Listen, eine Anfrage an Jellyfin, beide bekommen die Antwort', async () => {
  const env = await setup({ respond: slowJson(60) });
  try {
    const [a, b, c] = await Promise.all([fetch(env.at + LIST), fetch(env.at + LIST), fetch(env.at + LIST + '&startIndex=12')]);
    assert.deepEqual([a.status, b.status, c.status], [200, 200, 200]);
    assert.deepEqual(await a.json(), { Items: [song(1)] });
    assert.deepEqual(await b.json(), { Items: [song(1)] });
    // userId=me wurde ersetzt, die gleiche Anfrage ist die gleiche
    assert.equal(env.seen.length, 2);
    assert.ok(env.seen[0].includes(`userId=${user}`));
    // danach nichts gemerkt: eine neue Anfrage geht wieder an Jellyfin
    await (await fetch(env.at + LIST)).json();
    assert.equal(env.seen.length, 3);
  } finally {
    env.close();
  }
});

test('/jf: bricht einer ab, bekommt der andere trotzdem die Antwort; brechen alle ab, bricht Jellyfins Anfrage ab', async () => {
  const env = await setup({ respond: slowJson(150) });
  try {
    const stop = new AbortController();
    const quitter = fetch(env.at + LIST, { signal: stop.signal }).catch((err) => err.name);
    const stayer = fetch(env.at + LIST);
    await tick(40);
    stop.abort();
    assert.equal(await quitter, 'AbortError');
    const got = await stayer;
    assert.equal(got.status, 200);
    assert.deepEqual(await got.json(), { Items: [song(1)] });
    assert.equal(env.seen.length, 1);
    assert.deepEqual(env.closed, []);

    // beide weg: Jellyfins Anfrage wird abgebrochen
    const one = new AbortController();
    const two = new AbortController();
    const a = fetch(env.at + LIST + '&x=1', { signal: one.signal }).catch(() => {});
    const b = fetch(env.at + LIST + '&x=1', { signal: two.signal }).catch(() => {});
    await tick(40);
    one.abort();
    await tick(20);
    assert.equal(env.closed.length, 0, 'einer wartet noch');
    two.abort();
    await Promise.all([a, b]);
    await tick(60);
    assert.equal(env.closed.length, 1);
  } finally {
    env.close();
  }
});

test('/jf: Bilder und Musik werden nicht geteilt', async () => {
  const image = 'a'.repeat(32);
  const env = await setup({
    respond: (req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      setTimeout(() => res.end(Buffer.from('bild')), 40);
    },
  });
  try {
    const url = `${env.at}/jf/Items/${image}/Images/Primary?maxWidth=200`;
    const [a, b] = await Promise.all([fetch(url), fetch(url)]);
    assert.equal(await a.text(), 'bild');
    assert.equal(await b.text(), 'bild');
    assert.equal(env.seen.length, 2);
    assert.equal(a.headers.get('cache-control'), 'private, max-age=604800');
  } finally {
    env.close();
  }
});

test('/jf: Fehlerantworten (kein JSON, 404) und Jellyfin-Ausfall kommen bei allen an', async () => {
  const env = await setup({
    respond: (req, res) => {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      setTimeout(() => res.end('nicht da'), 30);
    },
  });
  try {
    const [a, b] = await Promise.all([fetch(env.at + LIST), fetch(env.at + LIST)]);
    assert.deepEqual([a.status, b.status], [404, 404]);
    assert.equal(await a.text(), 'nicht da');
    assert.equal(await b.text(), 'nicht da');
    assert.equal(env.seen.length, 1);
  } finally {
    env.close();
  }
  const dead = await setup();
  dead.store.data.server = 'http://127.0.0.1:1';
  try {
    const [a, b] = await Promise.all([fetch(dead.at + LIST), fetch(dead.at + LIST)]);
    assert.deepEqual([a.status, b.status], [502, 502]);
  } finally {
    dead.close();
  }
});

// ── Versionsliste über die Routen ──
function libraryServer(items) {
  return (req, res) => {
    const url = new URL(req.url, 'http://x');
    const since = url.searchParams.get('minDateLastSaved');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ Items: since ? items.filter((item) => item.late) : items }));
  };
}

test('/library: Liste auf der Platte, nach dem Neustart ohne Jellyfin; fresh holt Änderungen; /disconnect verwirft', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'musik-'));
  const items = [song(1), song(2), { ...song(3), late: true }];
  const first = await setup({ respond: libraryServer(items), dataDir });
  try {
    const list = await (await fetch(`${first.at}/library`)).json();
    assert.deepEqual(list.tracks.map((track) => track.title), ['Titel 1', 'Titel 2', 'Titel 3']);
    assert.deepEqual(Object.keys(list.tracks[0]), ['id', 'title', 'artist', 'album']);
    assert.equal(first.seen.length, 1);
    assert.ok(first.seen[0].includes('limit=2000&') || first.seen[0].endsWith('limit=2000'));
    assert.equal(fs.existsSync(path.join(dataDir, 'versions.json')), true);
  } finally {
    first.close();
  }
  // Neustart (neue Instanz, gleicher Ordner): keine Abfrage nötig
  const second = await setup({ respond: libraryServer(items), dataDir, port: first.port });
  try {
    // Nur Abfragen der Titelliste zählen: auf einem langsamen Runner kann sonst eine späte Hintergrundanfrage
    // der ersten Instanz (gleicher Port) mitgezählt werden (Android-Lauf zu 0.10.18: 1 statt 0)
    const libraryAsks = () => second.seen.filter((url) => url.includes('includeItemTypes=Audio'));
    assert.equal((await (await fetch(`${second.at}/library`)).json()).tracks.length, 3);
    assert.equal(libraryAsks().length, 0);
    // fresh=1: echte Auffrischung, nur mit Änderungen
    assert.equal((await (await fetch(`${second.at}/library?fresh=1`)).json()).tracks.length, 3);
    assert.equal(libraryAsks().length, 1);
    assert.ok(libraryAsks()[0].includes('minDateLastSaved='));
    assert.equal((await fetch(`${second.at}/disconnect`, { method: 'POST' })).status, 200);
    assert.equal(fs.existsSync(path.join(dataDir, 'versions.json')), false);
  } finally {
    second.close();
  }
});

test('/library: eine Liste, die zu einem anderen Konto gehört, wird nicht benutzt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'musik-'));
  const first = await setup({ respond: libraryServer([song(1)]), dataDir });
  await fetch(`${first.at}/library`);
  first.close();
  const second = await setup({ respond: libraryServer([song(7), song(8)]), dataDir, port: first.port });
  second.store.data.jellyfin.userId = 'b'.repeat(32);
  try {
    const list = await (await fetch(`${second.at}/library`)).json();
    assert.deepEqual(list.tracks.map((track) => track.id), [song(7).Id, song(8).Id]);
    assert.equal(second.seen.length, 1);
  } finally {
    second.close();
  }
});

// ── Statistik ──
test('/stats: gleiche gleichzeitige Anfragen teilen sich eine Auswertung, verschiedene Zeiträume nicht', async () => {
  const env = await setup({
    respond: (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      setTimeout(() => res.end(JSON.stringify(req.method === 'POST' ? { results: [] } : { Items: [] })), 10);
    },
  });
  try {
    const usage = () => env.seen.filter((line) => line.includes('submit_custom_query')).length;
    // Eine einzelne Auswertung zum Vergleich (die Regel „gehört“ ist nach der ersten für eine Minute gemerkt)
    assert.equal((await fetch(`${env.at}/stats?range=7`)).status, 200);
    env.store.data.jellyfin.userId = 'c'.repeat(32);
    const single = usage();
    assert.equal((await fetch(`${env.at}/stats?range=7`)).status, 200);
    const perRun = usage() - single;
    assert.ok(perRun >= 4);
    env.store.data.jellyfin.userId = 'd'.repeat(32);
    const before = usage();
    const both = await Promise.all([fetch(`${env.at}/stats?range=7`), fetch(`${env.at}/stats?range=7`)]);
    assert.deepEqual(both.map((res) => res.status), [200, 200]);
    assert.deepEqual(await both[0].json(), await both[1].json());
    assert.equal(usage() - before, perRun, 'eine Auswertung für beide');
    const mid = usage();
    await Promise.all([fetch(`${env.at}/stats?range=14`), fetch(`${env.at}/stats?range=365`)]);
    assert.ok(usage() - mid >= perRun, 'verschiedene Zeiträume rechnen einzeln');
  } finally {
    env.close();
  }
});
