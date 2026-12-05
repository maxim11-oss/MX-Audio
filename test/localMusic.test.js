import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createLocalMusic, guessFromPath, idOf, walk } from '../server/localMusic.js';

// Eine echte, kurze WAV-Datei (eine Sekunde Stille, 8 kHz mono), damit music-metadata wirklich liest
function wav(seconds = 1) {
  const rate = 8000;
  const data = rate * seconds * 2;
  const buf = Buffer.alloc(44 + data);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + data, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(data, 40);
  return buf;
}

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-local-'));
  const music = path.join(root, 'Musik');
  fs.mkdirSync(path.join(music, 'Daft Punk', 'Discovery'), { recursive: true });
  fs.mkdirSync(path.join(music, '.versteckt'), { recursive: true });
  fs.writeFileSync(path.join(music, 'Daft Punk', 'Discovery', '01. One More Time.wav'), wav());
  fs.writeFileSync(path.join(music, 'Daft Punk', 'Discovery', 'cover.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  fs.writeFileSync(path.join(music, 'Daft Punk', 'Discovery', 'notizen.txt'), 'kein Lied');
  fs.writeFileSync(path.join(music, '.versteckt', 'geheim.wav'), wav());
  const data = path.join(root, 'daten');
  fs.mkdirSync(data);
  const store = { data: {}, saved: 0, save() { this.saved += 1; } };
  return { root, music, data, store };
}

async function serve(local) {
  const app = express();
  app.use(express.json());
  app.use('/api/local', local.router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/local`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { base, post, close: () => server.close() };
}

test('Namen raten: Albumkünstler/Album/NN. Titel, CDs und "Künstler - Titel"', () => {
  assert.deepEqual(guessFromPath('/m/Daft Punk/Discovery/01. One More Time.mp3'), { title: 'One More Time', track: 1, disc: null, album: 'Discovery', artist: 'Daft Punk' });
  assert.deepEqual(guessFromPath('/m/A/B/2-05. Lied.flac'), { title: 'Lied', track: 5, disc: 2, album: 'B', artist: 'A' });
  const pair = guessFromPath('/m/Downloads/Kanye West - Runaway.mp3');
  assert.equal(pair.title, 'Runaway');
  assert.equal(pair.artist, 'Kanye West');
});

test('walk findet nur Musik und überspringt versteckte Ordner', async () => {
  const { music } = setup();
  const files = await walk(music);
  assert.equal(files.length, 1);
  assert.match(files[0], /One More Time\.wav$/);
});

test('Ordner hinzufügen, einlesen, Datei mit Spulen ausliefern, Cover aus dem Ordner', async () => {
  const { music, data, store } = setup();
  const local = createLocalMusic(store, data);
  const { base, post, close } = await serve(local);
  try {
    assert.equal((await post('/folders', { path: 'relativ/pfad' })).status, 400);
    assert.equal((await post('/folders', { path: path.join(music, 'gibtsnicht') })).status, 400);
    const res = await post('/folders', { path: music });
    assert.equal(res.status, 200);
    const view = await res.json();
    assert.deepEqual(store.data.localFolders, [music]);
    assert.equal(view.folders[0].count, 1);
    const [track] = view.tracks;
    assert.equal(track.title, 'One More Time');
    assert.equal(track.album, 'Discovery');
    assert.deepEqual(track.artists, ['Daft Punk']);
    assert.equal(track.durationMs, 1000);
    assert.equal(track.picture, true);
    // Pfade gehen nie an die Oberfläche
    assert.equal(JSON.stringify(view).includes(path.join('Discovery', '01.')), false);
    // Doppelt oder ein Unterordner davon: abgewiesen
    assert.equal((await post('/folders', { path: path.join(music, 'Daft Punk') })).status, 409);

    const part = await fetch(`${base}/file/${track.id}`, { headers: { Range: 'bytes=0-3' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-type'), 'audio/wav');
    assert.equal(Buffer.from(await part.arrayBuffer()).toString(), 'RIFF');
    assert.equal((await fetch(`${base}/file/${'0'.repeat(24)}`)).status, 404);
    assert.equal((await fetch(`${base}/file/..%2F..%2Fetc%2Fpasswd`)).status, 404);

    const cover = await fetch(`${base}/cover/${track.id}`);
    assert.equal(cover.status, 200);
    assert.equal((await cover.arrayBuffer()).byteLength, 4);

    // Zwischenspeicher: beim zweiten Einlesen wird die Datei nicht neu gelesen
    let reads = 0;
    const again = createLocalMusic(store, data, { read: async () => (reads++, { title: 'x' }) });
    await again.scan();
    assert.equal(reads, 0);
    assert.equal(again.view().tracks[0].title, 'One More Time');

    const removed = await (await post('/folders/remove', { path: music })).json();
    assert.equal(removed.tracks.length, 0);
    assert.deepEqual(store.data.localFolders, []);
  } finally {
    close();
  }
});

test('Kennung hängt am Pfad', () => {
  assert.equal(idOf('/a/b.mp3'), idOf('/a/b.mp3'));
  assert.notEqual(idOf('/a/b.mp3'), idOf('/a/c.mp3'));
  assert.match(idOf('/a/b.mp3'), /^[0-9a-f]{24}$/);
});
