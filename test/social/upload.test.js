import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { createUploads, pruefeUpload, readAudio, safeName, suggest } from '../../social/upload.js';
import { startMock, startService, USERS } from './helpers.js';

const { alice, bob } = USERS;
const GB = 1024 ** 3;
const has = (binary) => {
  try {
    execFileSync(binary, ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const skip = !(has('ffmpeg') && has('ffprobe')) && 'ffmpeg und ffprobe fehlen';

let work;
before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-upload-'));
});
after(() => fs.rmSync(work, { recursive: true, force: true }));

const sound = (name, extra = []) => {
  const file = path.join(work, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=duration=0.3', ...extra, file]);
  return fs.readFileSync(file);
};
const request = (data, length = data.length) => Object.assign(Readable.from([data]), { headers: { 'content-length': String(length) } });

let counter = 0;
const setup = (options = {}) => {
  const dir = path.join(work, `Music-${(counter += 1)}`, 'Uploads');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const told = [];
  const uploads = createUploads({
    dir,
    users: alice.id,
    ffprobePath: 'ffprobe',
    ffmpegPath: 'ffmpeg',
    check: () => null,
    notifyAfter: 10,
    jellyfin: async (route, init) => {
      told.push([route, JSON.parse(init.body)]);
      return { ok: true };
    },
    log: { error() {} },
    ...options,
  });
  return { dir, uploads, told };
};
const me = { id: alice.id, name: 'Alice' };
const rejects = (promise, status) => assert.rejects(promise, (err) => err.status === status);

test('Upload: Standard ist aus, ohne Ordner oder ohne freigeschaltete Konten', () => {
  assert.equal(createUploads({ users: alice.id }).status(me).allowed, false);
  assert.equal(createUploads({ dir: path.join(work, 'x') }).status(me).allowed, false);
});

test('Upload: nur freigeschaltete Konten', async () => {
  const { uploads, dir } = setup();
  assert.equal(uploads.status({ id: bob.id, name: 'Bob' }).allowed, false);
  await rejects(uploads.receive({ id: bob.id, name: 'Bob' }, 'a.mp3', request(Buffer.from('x'))), 403);
  assert.equal(fs.existsSync(dir), false, 'nichts angelegt');
});

test('Upload: Datei landet unter Konto, Künstler und Album, Jellyfin erfährt davon', { skip }, async () => {
  const { uploads, dir, told } = setup();
  const data = sound('ok.mp3', ['-metadata', 'artist=Künstler/..', '-metadata', 'album=Das Album', '-metadata', 'title=Lied']);
  const result = await uploads.receive(me, '01 Lied.mp3', request(data));
  assert.deepEqual(result, { title: 'Lied', artist: 'Künstler_', album: 'Das Album' });
  const target = path.join(dir, 'Alice', 'Künstler_', 'Das Album', '01 Lied.mp3');
  assert.deepEqual(fs.readFileSync(target), data);
  assert.deepEqual(fs.readdirSync(path.join(dir, '.incoming')), [], 'keine Reste');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(told, [['/Library/Media/Updated', { Updates: [{ Path: target, UpdateType: 'Created' }] }]]);

  // Ein zweites Mal: nichts wird überschrieben
  await rejects(uploads.receive(me, '01 Lied.mp3', request(data)), 409);
  assert.deepEqual(fs.readFileSync(target), data);
});

test('Upload: Pfade im Dateinamen oder in den Angaben führen nie aus dem Ordner', { skip }, async () => {
  const { uploads, dir } = setup();
  const data = sound('evil.flac', ['-metadata', 'artist=..', '-metadata', 'album=../../..']);
  await uploads.receive({ ...me, name: '../..' }, '../../../etc/cron.d/x.flac', request(data));
  const found = fs.readdirSync(dir, { recursive: true }).filter((entry) => entry.endsWith('.flac'));
  assert.equal(found.length, 1);
  assert.equal(found[0].split(path.sep).some((part) => part === '..'), false);
  assert.deepEqual(fs.readdirSync(path.dirname(dir)), ['Uploads'], 'daneben ist nichts entstanden');
});

test('Upload: keine Musik, Video, falsche Endung und abgeschnittene Datei werden abgelehnt', { skip }, async () => {
  const { uploads, dir } = setup();
  await rejects(uploads.receive(me, 'text.mp3', request(Buffer.from('#!/bin/sh\necho hallo\n'))), 415);
  // Eine Liste, die auf andere Dateien zeigt, als Audio getarnt
  await rejects(uploads.receive(me, 'liste.ogg', request(Buffer.from('#EXTM3U\n#EXTINF:1,\n/etc/passwd\n'))), 415);
  const video = sound('film.m4a', ['-f', 'lavfi', '-i', 'testsrc=duration=0.3:size=64x64:rate=5', '-c:v', 'mpeg4', '-f', 'mp4']);
  await rejects(uploads.receive(me, 'film.m4a', request(video)), 415);
  await rejects(uploads.receive(me, 'skript.sh', request(Buffer.from('x'))), 415);
  await rejects(uploads.receive(me, 'kurz.mp3', request(Buffer.from('abc'), 100)), 400);
  await rejects(uploads.receive(me, 'leer.mp3', Object.assign(Readable.from([]), { headers: {} })), 411);
  assert.deepEqual(fs.readdirSync(dir, { recursive: true }), ['.incoming'], 'nichts liegen geblieben');
});

const probe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags:stream_tags', '-of', 'json', file]));
const audioBytes = (file) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a', '-c', 'copy', '-f', 'md5', '-']).toString();
const tagsOf = (file) => {
  const info = probe(file);
  return Object.fromEntries(Object.entries({ ...info.streams?.[0]?.tags, ...info.format?.tags }).map(([key, value]) => [key.toLowerCase(), value]));
};

for (const ext of ['mp3', 'flac', 'm4a', 'ogg', 'opus', 'wav']) {
  test(`Upload prüfen (${ext}): erst nach dem Bestätigen in der Bibliothek, Änderungen stehen in der Datei`, { skip }, async () => {
    const { uploads, dir } = setup();
    const data = sound(`review.${ext}`, ['-metadata', 'title=Alt']);
    const first = await uploads.receive(me, `01 Band - Lied.${ext}`, request(data), { review: true });
    assert.match(first.pending, /^[0-9a-f]{32}$/);
    assert.deepEqual([first.artist, first.title], ['Band', 'Alt'], 'Datei vor Dateiname');
    assert.equal(fs.existsSync(path.join(dir, 'Alice')), false, 'noch nicht in der Bibliothek');

    const result = await uploads.finish(me, first.pending, { artist: 'Neue Band', album: 'Neues Album', title: 'Neuer Titel' });
    assert.deepEqual(result, { title: 'Neuer Titel', artist: 'Neue Band', album: 'Neues Album' });
    const target = path.join(dir, 'Alice', 'Neue Band', 'Neues Album', `01 Band - Lied.${ext}`);
    const tags = tagsOf(target);
    assert.deepEqual([tags.artist, tags.album, tags.title], ['Neue Band', 'Neues Album', 'Neuer Titel']);
    assert.equal(audioBytes(target), audioBytes(path.join(work, `review.${ext}`)), 'Ton unverändert');
    assert.deepEqual(fs.readdirSync(path.join(dir, '.incoming')), [], 'keine Reste');
    await rejects(uploads.finish(me, first.pending, {}), 404);
  });
}

test('Upload prüfen: ohne Änderung bleibt die Datei Byte für Byte, Cover bleibt beim Ändern erhalten', { skip }, async () => {
  const { uploads, dir } = setup();
  const data = sound('gleich.flac', ['-metadata', 'artist=A', '-metadata', 'album=B', '-metadata', 'title=C']);
  const first = await uploads.receive(me, 'gleich.flac', request(data), { review: true });
  await uploads.finish(me, first.pending, { artist: 'A', album: 'B', title: 'C' });
  assert.deepEqual(fs.readFileSync(path.join(dir, 'Alice', 'A', 'B', 'gleich.flac')), data);

  const covered = sound('cover.mp3', ['-f', 'lavfi', '-i', 'color=red:size=32x32:duration=0.1', '-map', '0:a', '-map', '1:v', '-frames:v', '1', '-c:v', 'png', '-disposition:v', 'attached_pic']);
  const second = await uploads.receive(me, 'cover.mp3', request(covered), { review: true });
  await uploads.finish(me, second.pending, { artist: 'Mit', album: 'Bild', title: 'Da' });
  const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', path.join(dir, 'Alice', 'Mit', 'Bild', 'cover.mp3')]).toString();
  assert.match(streams, /video/);
});

test('Upload prüfen: nur das eigene Konto, Verwerfen löscht, vorhandene Datei bleibt', { skip }, async () => {
  const { uploads, dir } = setup({ users: `${alice.id},${bob.id}` });
  const data = sound('meins.mp3', ['-metadata', 'artist=A']);
  const first = await uploads.receive(me, 'meins.mp3', request(data), { review: true });
  await rejects(uploads.finish({ id: bob.id, name: 'Bob' }, first.pending, {}), 404);
  await rejects(uploads.discard({ id: bob.id, name: 'Bob' }, first.pending), 404);
  await uploads.discard(me, first.pending);
  assert.deepEqual(fs.readdirSync(path.join(dir, '.incoming')), []);

  await uploads.receive(me, 'meins.mp3', request(data));
  const again = await uploads.receive(me, 'meins.mp3', request(data), { review: true });
  await rejects(uploads.finish(me, again.pending, {}), 409);
  // Die Datei wartet weiter: mit anderem Album klappt es
  assert.equal((await uploads.finish(me, again.pending, { album: 'Zweites' })).album, 'Zweites');
});

test('Vorschlag aus dem Dateinamen, Angaben der Datei haben Vorrang', () => {
  const empty = { artist: '', album: '', title: '' };
  assert.deepEqual(suggest(empty, '03 - Band - Lied'), { artist: 'Band', album: '', title: 'Lied' });
  assert.deepEqual(suggest(empty, 'Nur ein Name'), { artist: '', album: '', title: 'Nur ein Name' });
  assert.deepEqual(suggest({ artist: 'X', album: 'Y', title: 'Z' }, 'A - B'), { artist: 'X', album: 'Y', title: 'Z' });
});

test('Upload: die Mengen-Regel entscheidet, bevor etwas gespeichert wird', async () => {
  const { uploads, dir } = setup({ check: () => 'Zu viel.' });
  await assert.rejects(uploads.receive(me, 'a.mp3', request(Buffer.from('x'))), (err) => err.status === 413 && err.message === 'Zu viel.');
  assert.deepEqual(fs.readdirSync(dir, { recursive: true }), ['.incoming']);
});

test('Upload: eine übliche Datei passt, wenn Platz da ist; ohne Platz nie', () => {
  assert.equal(pruefeUpload({ dateiBytes: 40 * 1024 ** 2, kontoBytes: 0, freiBytes: 1000 * GB }), null);
  assert.equal(typeof pruefeUpload({ dateiBytes: 40 * 1024 ** 2, kontoBytes: 0, freiBytes: 10 * 1024 ** 2 }), 'string');
});

test('Namen: ohne Trenner, führende Punkte und überlange Teile', () => {
  assert.equal(safeName('  ..versteckt ', 'x'), 'versteckt');
  assert.equal(safeName('a/b\\c:d', 'x'), 'a_b_c_d');
  assert.equal(safeName('..', 'x'), 'x');
  assert.ok(Buffer.byteLength(safeName('ä'.repeat(500), 'x')) <= 180);
  assert.equal(readAudio({ streams: [{ codec_type: 'audio', tags: { ARTIST: 'A' } }], format: { duration: '3' } }).artist, 'A');
  assert.equal(readAudio({ streams: [{ codec_type: 'video' }], format: { duration: '3' } }), null);
});

test('Dienst: /upload verlangt eine Anmeldung und sagt, wer darf', async () => {
  const mock = await startMock();
  const service = await startService(mock, { env: { UPLOAD_DIR: path.join(work, 'dienst', 'Uploads'), UPLOAD_USERS: alice.id } });
  fs.mkdirSync(path.join(work, 'dienst'), { recursive: true });
  try {
    assert.equal((await service.get('alice', '/upload')).body.allowed, true);
    assert.equal((await service.get('bob', '/upload')).body.allowed, false);
    assert.equal((await fetch(`${service.base}/upload`)).status, 401);
    const denied = await fetch(`${service.base}/upload?name=a.mp3`, { method: 'POST', headers: { Authorization: `Bearer ${bob.token}`, 'Content-Type': 'application/octet-stream' }, body: Buffer.alloc(2_000_000) });
    assert.equal(denied.status, 403, 'die Begründung kommt auch bei einer großen Datei an');
  } finally {
    await service.stop();
    await mock.close();
  }
});

test('B4: gehört der Musikordner jemand anderem, gibt es eine klare Fehlermeldung statt eines Absturzes', { skip: process.getuid?.() === 0 && 'als root gibt es kein EACCES' }, async () => {
  const logged = [];
  const { dir, uploads } = setup({ log: { error: (text) => logged.push(text) } });
  fs.chmodSync(path.dirname(dir), 0o555);
  try {
    await assert.rejects(uploads.receive(me, 'a.mp3', request(Buffer.from('x'))), (err) => err.status === 500 && /nicht schreiben/.test(err.message));
    assert.ok(logged.some((line) => /SOCIAL_USER/.test(line)), 'das Protokoll nennt die Lösung');
  } finally {
    fs.chmodSync(path.dirname(dir), 0o755);
  }
});
