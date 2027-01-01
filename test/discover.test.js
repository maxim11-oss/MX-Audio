// Musik, die noch fehlt (server/discover.js, discoverRule.js), mit Deezer und Jellyfin als Attrappe.
// Aufruf: node --test test/discover.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createDiscover } from '../server/discover.js';
import { missingArtists, missingReleases, ownedIndex, seedArtists } from '../server/discoverRule.js';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const one = (title, date, extra) => ({ artist: 'Band', title, date, type: 'Album', image: null, ...extra });

test('Ausgangspunkte: Gehörtes und Gemochtes, ohne Sammelnamen', () => {
  const by = (name, PlayCount) => ({ AlbumArtist: name, UserData: { PlayCount } });
  assert.deepEqual(seedArtists({ played: [by('Selten', 2), by('Oft', 40), by('Various Artists', 50)], liked: [by('Herz')], artists: ['Gefolgt', ''] }, 3), ['Oft', 'Herz', 'Gefolgt']);
});

test('Neu erschienen: nur Fehlendes der letzten 90 Tage, neueste zuerst, höchstens zwei je Künstler', () => {
  const owned = ownedIndex({ albums: [{ name: 'Habe ich', artists: ['Band'] }], tracks: [{ title: 'Single da', artist: 'Band feat. Gast' }] });
  const list = [one('Alt', '2026-01-01'), one('Zukunft', '2027-02-01'), one('Habe ich (Deluxe Edition)', '2027-01-01'), one('Single da', '2027-01-02', { type: 'Single' }), one('A', '2026-12-01'), one('B', '2027-01-05'), one('B - Single', '2027-01-05', { type: 'Single' }), one('C', '2026-11-01'), one('D', '2026-12-24', { artist: 'Andere' })];
  assert.deepEqual(missingReleases(list, owned, NOW).map((x) => x.title), ['B', 'D', 'A']);
});

test('Ähnliche Künstler: nur fehlende, mehrfach genannte zuerst', () => {
  const owned = ownedIndex({ albums: [{ name: 'X', artists: ['Hab ich'] }] });
  const group = (seed, ...names) => ({ seed, related: names.map((name) => ({ id: name, name })) });
  const out = missingArtists([group('Eins', 'Hab ich', 'Einmal', 'Doppelt'), group('Zwei', 'Doppelt')], owned);
  assert.deepEqual(out, [{ id: 'Doppelt', name: 'Doppelt', because: ['Eins', 'Zwei'] }, { id: 'Einmal', name: 'Einmal', because: ['Eins'] }]);
});

const album = (title, release_date, extra) => ({ title, release_date, record_type: 'album', cover_big: 'https://bild/a.jpg', fans: 1, ...extra });
function world({ deezer } = {}) {
  const asked = [];
  const albums = [{ Id: 'j1', Name: 'Erstes', AlbumArtist: 'Band' }];
  const answers = deezer || ((route) => {
    if (route.startsWith('search/artist')) return [{ id: 1, name: 'Band', nb_fan: 900 }, { id: 2, name: 'BAND', nb_fan: 5 }, { id: 3, name: 'Bandage' }];
    // Der bekanntere Namensvetter hat nichts von dem, was hier liegt
    if (route.startsWith('artist/1/albums')) return [album('Fremd', '2027-01-08')];
    if (route.startsWith('artist/2/albums')) return [album('Erstes', '2020-01-01'), album('Neu', '2027-01-05')];
    if (route === 'artist/2/related?limit=20') return [{ id: 9, name: 'Nachbar', picture_big: 'https://bild/artist//x.jpg' }];
    if (route.startsWith('artist/9/albums')) return [album('Klein', '2019-01-01', { fans: 3 }), album('Groß', '2018-01-01', { fans: 99 }), album('Hit', '2026-01-01', { fans: 999, record_type: 'single' })];
    return [];
  });
  const music = {
    account: () => 'ich',
    libraryTracks: async () => [],
    library: async (route, params) => {
      if (params.includeItemTypes === 'MusicAlbum') return { Items: albums };
      if (params.filters === 'IsPlayed') return { Items: [{ AlbumArtist: 'Band', UserData: { PlayCount: 9 } }] };
      return { Items: [] };
    },
  };
  const discover = createDiscover(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-discover-')), music, {
    gap: 0,
    now: () => NOW,
    fetchImpl: async (url) => {
      asked.push(url);
      return { ok: true, json: async () => ({ data: await answers(url.replace('https://api.deezer.com/', '')) }) };
    },
  });
  const get = async () => {
    const app = express().use('/', discover.router);
    const server = await new Promise((resolve) => {
      const started = app.listen(0, '127.0.0.1', () => resolve(started));
    });
    const body = await (await fetch(`http://127.0.0.1:${server.address().port}/`, { headers: { Connection: 'close' } })).json();
    server.close();
    return body;
  };
  return { asked, albums, discover, get };
}

test('Regale: Die erste Antwort wartet nicht auf Deezer, danach steht das Fehlende da, auch nach außen nur Künstlernamen', async () => {
  const { asked, discover, get } = world();
  assert.deepEqual(await get(), { releases: [], artists: [], pending: true });
  await discover.settled();
  const done = await get();
  assert.deepEqual(done.releases, [{ artist: 'Band', title: 'Neu', type: 'Album', date: '2027-01-05', image: 'https://bild/a.jpg' }]);
  assert.deepEqual(done.artists, [{ name: 'Nachbar', image: null, because: ['Band'], album: { title: 'Groß', type: 'Album', date: '2018-01-01', image: 'https://bild/a.jpg' } }]);
  assert.equal(done.pending, false);
  const before = asked.length;
  await get();
  assert.equal(asked.length, before);
  assert.ok(asked.every((url) => /\/(search\/artist\?q=Band&limit=10|artist\/\d+\/(albums|related)\?limit=\d+)$/.test(url)), asked.join('\n'));
});

test('Deezer weg: kein Regal und kein Dauerklopfen', async () => {
  const { asked, discover, get } = world({ deezer: () => { throw new Error('weg'); } });
  await get();
  await discover.settled();
  const count = asked.length;
  assert.deepEqual(await get(), { releases: [], artists: [], pending: false });
  assert.ok(count <= 3);
  assert.equal(asked.length, count);
});
