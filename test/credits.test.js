import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fold, bare } from '../server/fold.js';
import { matchTracks } from '../server/match.js';
import { createCredits, userAgent } from '../server/credits.js';
import { parseSong, pickHit } from '../server/genius.js';

test('fold: Namen in allen Schriften ergeben nie einen leeren Schlüssel', () => {
  for (const name of ['宇多田ヒカル', '!!!', 'Σταύρος', 'Mø', '夜に駆ける', 'YOASOBI', '??? ', 'ガ']) assert.notEqual(fold(name), '', name);
  assert.notEqual(fold('宇多田ヒカル'), fold('夜に駆ける'));
  assert.equal(fold('!!!'), '!!!');
  assert.notEqual(fold('!!!'), fold('???'));
  // Mø ist nicht M; Sonderbuchstaben werden abgebildet
  assert.equal(fold('Mø'), 'mo');
  assert.notEqual(fold('Mø'), fold('M'));
  assert.equal(fold('Æon Straße'), 'aeonstrasse');
  assert.equal(fold('Łódź'), 'lodz');
  // Akzente, Satzzeichen, Groß/Klein wie bisher
  assert.equal(fold('Beyoncé'), fold('BEYONCE'));
  assert.equal(fold('A$AP Rocky'), 'a$aprocky');
  assert.equal(fold('Tyler, The Creator'), 'tylerthecreator');
  assert.equal(fold('Σταύρος'), 'σταυροσ');
  assert.equal(fold('Ёлка'), 'елка');
  // Kana mit Dakuten bleiben unterscheidbar
  assert.notEqual(fold('ガ'), fold('カ'));
  assert.equal(fold(''), '');
  assert.equal(fold(null), '');
  assert.equal(fold('  '), '');
});

test('bare: Klammerzusätze fallen weg, eine reine Klammer zählt ganz', () => {
  assert.equal(bare('Song (Live) [Remastered]'), 'song');
  assert.equal(bare('(Intro)'), 'intro');
  assert.equal(bare('夜に駆ける (Radio Edit)'), fold('夜に駆ける'));
});

const mb = (title, position, length, extra = {}) => ({ title, position, length, recording: { title }, ...extra });

test('Titelabgleich: nachgestellt landet nichts beim falschen Titel (nicht-lateinische Titel)', () => {
  const release = { media: [{ position: 1, tracks: [mb('夜に駆ける', 1, 261000), mb('愛のうた', 2, 200000)] }] };
  const matched = matchTracks(release, [
    { id: 'a', name: '愛のうた' },
    { id: 'b', name: '夜に駆ける' },
  ]);
  assert.equal(matched.get('a').entry.title, '愛のうた');
  assert.equal(matched.get('b').entry.title, '夜に駆ける');
  // Ein Titel, der nirgends vorkommt, bekommt nichts
  assert.equal(matchTracks(release, [{ id: 'c', name: '!!!' }]).size, 0);
});

test('Titelabgleich: leerer Schlüssel ordnet nie zu', () => {
  const release = { media: [{ position: 1, tracks: [mb('', 1, 100000), mb('   ', 2, 100000)] }] };
  assert.equal(matchTracks(release, [{ id: 'x', name: '' }, { id: 'y', name: '  ' }]).size, 0);
});

test('Titelabgleich: Intro/Interlude/Live über Disc und Position', () => {
  const release = {
    media: [
      { position: 1, tracks: [mb('Intro', 1, 60000), mb('Song', 2, 200000), mb('Interlude', 3, 40000)] },
      { position: 2, tracks: [mb('Intro', 1, 80000), mb('Song (Live)', 2, 300000)] },
    ],
  };
  const matched = matchTracks(release, [
    { id: 'd1t1', name: 'Intro', disc: 1, pos: 1, seconds: 60 },
    { id: 'd1t2', name: 'Song', disc: 1, pos: 2, seconds: 201 },
    { id: 'd2t1', name: 'Intro', disc: 2, pos: 1, seconds: 80 },
    { id: 'd2t2', name: 'Song (Live)', disc: 2, pos: 2, seconds: 299 },
  ]);
  assert.deepEqual([...matched].map(([id, e]) => [id, e.disc, e.pos]), [['d1t1', 1, 1], ['d1t2', 1, 2], ['d2t1', 2, 1], ['d2t2', 2, 2]]);
});

test('Titelabgleich: gleiche Namen ohne Position werden nacheinander vergeben, nach Disc und Länge', () => {
  const release = { media: [{ position: 1, tracks: [mb('Intro', 1, 60000), mb('Intro', 5, 120000)] }] };
  const matched = matchTracks(release, [
    { id: 'lang', name: 'Intro', seconds: 121 },
    { id: 'kurz', name: 'Intro', seconds: 58 },
  ]);
  assert.equal(matched.get('lang').pos, 5);
  assert.equal(matched.get('kurz').pos, 1);
});

test('Titelabgleich: Länge als Gegenprobe (Live-Fassung an gleicher Stelle, ±10 s)', () => {
  const release = { media: [{ position: 1, tracks: [mb('Song', 1, 200000)] }] };
  // Gleiche Stelle, gleicher Name ohne Klammer, aber 100 s länger: eine andere Aufnahme
  assert.equal(matchTracks(release, [{ id: 'live', name: 'Song (Live)', disc: 1, pos: 1, seconds: 300 }]).size, 0);
  assert.equal(matchTracks(release, [{ id: 'ok', name: 'Song', disc: 1, pos: 1, seconds: 209 }]).size, 1);
  assert.equal(matchTracks(release, [{ id: 'no', name: 'Song', disc: 1, pos: 1, seconds: 211 }]).size, 0);
});

test('Titelabgleich: Position gilt auch bei anderer Schreibweise, wenn die Länge passt; ohne Länge nicht', () => {
  const release = { media: [{ position: 1, tracks: [mb('Yoru ni Kakeru', 1, 261000)] }] };
  assert.equal(matchTracks(release, [{ id: 'a', name: '夜に駆ける', disc: 1, pos: 1, seconds: 262 }]).size, 1);
  assert.equal(matchTracks(release, [{ id: 'a', name: '夜に駆ける', disc: 1, pos: 1 }]).size, 0);
});

// ---- MusicBrainz-Warteschlange mit falscher Uhr ----
function fakeClock() {
  let time = 1_000_000;
  return { now: () => time, wait: async (ms) => { time += ms; }, advance: (ms) => { time += ms; } };
}
const reply = (status, body = {}, headers = {}) => ({ status, ok: status < 400, headers: { get: (name) => headers[name.toLowerCase()] ?? null }, json: async () => body });

test('MusicBrainz: gleichzeitige Aufrufe stehen in einer Schlange, höchstens eine Anfrage pro Sekunde', async () => {
  const clock = fakeClock();
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ at: clock.now(), url, agent: options.headers['User-Agent'] });
    return reply(200, { ok: url });
  };
  const credits = createCredits(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), { fetchImpl, now: clock.now, wait: clock.wait });
  const results = await Promise.all([credits.musicbrainz('a'), credits.musicbrainz('b'), credits.musicbrainz('c')]);
  assert.deepEqual(results.map((r) => r.ok.split('/').pop()), ['a', 'b', 'c']);
  assert.equal(calls.length, 3);
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i].at - calls[i - 1].at >= 1000, `Abstand ${calls[i].at - calls[i - 1].at} ms`);
  // Reihenfolge bleibt erhalten, ein Fehler stoppt die Schlange nicht
  assert.deepEqual(calls.map((c) => c.url.split('/').pop()), ['a', 'b', 'c']);
});

test('MusicBrainz: Fehler einer Anfrage blockiert die folgenden nicht', async () => {
  const clock = fakeClock();
  const fetchImpl = async (url) => (url.endsWith('bad') ? reply(404) : reply(200, { fine: true }));
  const credits = createCredits(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), { fetchImpl, now: clock.now, wait: clock.wait });
  const [first, second] = await Promise.allSettled([credits.musicbrainz('bad'), credits.musicbrainz('good')]);
  assert.equal(first.status, 'rejected');
  assert.equal(first.reason.status, 404);
  assert.equal(second.status, 'fulfilled');
});

test('MusicBrainz: bei 503 gilt Retry-After, einmal wiederholen', async () => {
  const clock = fakeClock();
  const calls = [];
  let first = true;
  const fetchImpl = async () => {
    calls.push(clock.now());
    if (first) {
      first = false;
      return reply(503, {}, { 'retry-after': '7' });
    }
    return reply(200, { done: true });
  };
  const credits = createCredits(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), { fetchImpl, now: clock.now, wait: clock.wait });
  const [a, b] = await Promise.all([credits.musicbrainz('x'), credits.musicbrainz('y')]);
  assert.equal(a.done, true);
  assert.equal(b.done, true);
  assert.equal(calls.length, 3);
  assert.ok(calls[1] - calls[0] >= 7000);
  assert.ok(calls[2] - calls[1] >= 1000);
});

test('MusicBrainz: zweites 503 gibt auf; Retry-After als Datum', async () => {
  const clock = fakeClock();
  const calls = [];
  const fetchImpl = async () => {
    calls.push(clock.now());
    return reply(503, {}, { 'retry-after': new Date(clock.now() + 3000).toUTCString() });
  };
  const credits = createCredits(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), { fetchImpl, now: clock.now, wait: clock.wait });
  await assert.rejects(credits.musicbrainz('x'), (err) => err.status === 503);
  assert.equal(calls.length, 2);
  assert.ok(calls[1] - calls[0] >= 2000);
});

test('MusicBrainz: User-Agent mit Version und Projektseite, ohne E-Mail', async () => {
  const clock = fakeClock();
  let agent = '';
  const fetchImpl = async (url, options) => {
    agent = options.headers['User-Agent'];
    return reply(200, {});
  };
  const credits = createCredits(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), { fetchImpl, now: clock.now, wait: clock.wait });
  await credits.musicbrainz('x');
  assert.match(agent, /^MX-Audio\/\S+ \( https:\/\/github\.com\/maxim11-oss\/MX-Audio \)$/);
  assert.equal(userAgent(), agent);
  assert.ok(!agent.includes('@'));
});

// ---- Gäste (credits.json): Album mit Treffer, aber ohne Gäste wird neu geprüft ----
const jellyfinFor = (album, tracks) => async (pathname, params) => (params.parentId ? { Items: tracks } : { Items: [album] });

test('Gäste: Album ohne Gäste kommt nach 14 und nach 60 Tagen wieder dran, mit Gästen nie', async () => {
  const clock = fakeClock();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-'));
  let withGuests = false;
  const fetchImpl = async (url) => {
    if (url.includes('/release?')) return reply(200, { releases: [{ id: 'r1', score: 100, 'track-count': 1 }] });
    return reply(200, { media: [{ position: 1, tracks: [mb('Song', 1, 100000, { 'artist-credit': withGuests ? [{ name: 'A' }, { name: 'B' }] : [{ name: 'A' }] })] }] });
  };
  const credits = createCredits(dir, { fetchImpl, now: clock.now, wait: clock.wait });
  const album = { Id: 'al', Name: 'Album', AlbumArtist: 'A' };
  const jellyfin = jellyfinFor(album, [{ Id: 't', Name: 'Song', IndexNumber: 1, ParentIndexNumber: 1 }]);
  const realNow = Date.now;
  let day = 0;
  Date.now = () => realNow() + day * 86400000;
  try {
    await credits.fill(jellyfin);
    const asked = () => fetchCount;
    let fetchCount = 0;
    const counting = async (...args) => { fetchCount++; return jellyfin(...args); };
    day = 13;
    await credits.fill(counting);
    assert.equal(fetchCount, 1, 'vor 14 Tagen: nur die Albumliste');
    day = 15;
    fetchCount = 0;
    await credits.fill(counting);
    assert.equal(fetchCount, 2, 'nach 14 Tagen: erneut gefragt');
    day = 15 + 59;
    fetchCount = 0;
    await credits.fill(counting);
    assert.equal(fetchCount, 1, 'vor 60 Tagen nicht');
    day = 15 + 61;
    withGuests = true;
    fetchCount = 0;
    await credits.fill(counting);
    assert.equal(fetchCount, 2, 'nach 60 Tagen erneut');
    // Jetzt mit Gästen: nie wieder
    day = 400;
    fetchCount = 0;
    await credits.fill(counting);
    assert.equal(fetchCount, 1);
    assert.ok(asked() >= 1);
    assert.equal(credits.isDue({ at: 0, n: 1, found: true, tracks: { t: ['A', 'B'] } }), false);
  } finally {
    Date.now = realNow;
  }
});

test('Gäste: Release-Id aus Jellyfin wird direkt geladen, bei 404 Textsuche', async () => {
  const clock = fakeClock();
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.includes('release/dead-mbid')) return reply(404);
    if (url.includes('/release?')) return reply(200, { releases: [{ id: 'r9', score: 100, 'track-count': 1 }] });
    return reply(200, { media: [{ position: 1, tracks: [mb('Song', 1, 100000, { 'artist-credit': [{ name: 'A' }, { name: 'Gast' }] })] }] });
  };
  const credits = createCredits(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), { fetchImpl, now: clock.now, wait: clock.wait });
  const tracks = [{ Id: 't', Name: 'Song', IndexNumber: 1, ParentIndexNumber: 1 }];
  await credits.fill(jellyfinFor({ Id: 'x', Name: 'Album', AlbumArtist: 'A', ProviderIds: { MusicBrainzAlbum: 'good-mbid' } }, tracks));
  assert.ok(urls[0].includes('release/good-mbid?'));
  assert.ok(!urls.some((url) => url.includes('/release?')), 'keine Textsuche mit MBID');
  urls.length = 0;
  await credits.fill(jellyfinFor({ Id: 'y', Name: 'Album', AlbumArtist: 'A', ProviderIds: { MusicBrainzAlbum: 'dead-mbid' } }, tracks));
  assert.ok(urls[0].includes('release/dead-mbid?'));
  assert.ok(urls.some((url) => url.includes('/release?query=')));
  const enriched = credits.enrich({ Type: 'Audio', Id: 't', AlbumId: 'y', Name: 'Song', Artists: ['A'] });
  assert.deepEqual(enriched.Artists, ['A', 'Gast']);
});

test('Gäste: Titel mit gleichem Namen und nicht-lateinische Namen bekommen keine fremden Gäste', async () => {
  const clock = fakeClock();
  const fetchImpl = async (url) => {
    if (url.includes('/release?')) return reply(200, { releases: [{ id: 'r', score: 100, 'track-count': 2 }] });
    return reply(200, {
      media: [{ position: 1, tracks: [mb('夜に駆ける', 1, 261000, { 'artist-credit': [{ name: 'YOASOBI' }, { name: 'Gast' }] }), mb('愛のうた', 2, 200000, { 'artist-credit': [{ name: 'YOASOBI' }] })] }],
    });
  };
  const credits = createCredits(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), { fetchImpl, now: clock.now, wait: clock.wait });
  await credits.fill(jellyfinFor({ Id: 'j', Name: 'Album', AlbumArtist: 'YOASOBI' }, [{ Id: 'a', Name: '愛のうた' }, { Id: 'b', Name: '夜に駆ける' }]));
  assert.deepEqual(credits.enrich({ Type: 'Audio', Id: 'a', AlbumId: 'j', Name: '愛のうた', Artists: ['YOASOBI'] }).Artists, ['YOASOBI']);
  assert.deepEqual(credits.enrich({ Type: 'Audio', Id: 'b', AlbumId: 'j', Name: '夜に駆ける', Artists: ['YOASOBI'] }).Artists, ['YOASOBI', 'Gast']);
});

test('Genius: nicht-lateinische Namen und Titel', () => {
  const hits = [{ type: 'song', result: { id: 7, title: '夜に駆ける', primary_artist: { name: 'YOASOBI' } } }];
  assert.equal(pickHit(hits, '夜に駆ける', 'YOASOBI'), 7);
  assert.equal(pickHit([{ type: 'song', result: { id: 8, title: 'Song', primary_artist: { name: '宇多田ヒカル' } } }], 'Song', '宇多田ヒカル'), 8);
  assert.equal(pickHit([{ type: 'song', result: { id: 9, title: 'Song', primary_artist: { name: '!!!' } } }], 'Song', '???'), null);
  const view = parseSong({ producer_artists: [{ name: '宇多田ヒカル' }, { name: '宇多田ヒカル' }, { name: 'Mø' }, { name: 'M' }] });
  assert.deepEqual(view.people, [['宇多田ヒカル', 'Produzent'], ['Mø', 'Produzent'], ['M', 'Produzent']]);
});

test('Gäste: viele Alben hintereinander schreiben die Datei einmal, am Ende steht alles darin', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'credits-'));
  const file = path.join(dir, 'credits.json');
  const albums = Array.from({ length: 12 }, (_, i) => ({ Id: `al${i}`, Name: `Album ${i}`, AlbumArtist: 'Band' }));
  const credits = createCredits(dir, { wait: async () => {}, fetchImpl: async () => new Response('{"releases":[]}', { status: 200 }) });
  const real = fs.renameSync;
  let writes = 0;
  fs.renameSync = (from, to) => {
    if (to === file) writes++;
    return real(from, to);
  };
  try {
    await credits.fill(async (what, params) => ({ Items: params.parentId ? [{ Id: `t${params.parentId}`, Name: 'Lied', IndexNumber: 1, RunTimeTicks: 1 }] : albums }));
  } finally {
    fs.renameSync = real;
  }
  assert.equal(writes, 1);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).albums).length, 12);
  fs.rmSync(dir, { recursive: true, force: true });
});
