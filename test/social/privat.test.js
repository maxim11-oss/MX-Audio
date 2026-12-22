// Blockieren und „Top-Künstler“ aus gelten auch im Vergleich, und die Durchleitung zu Lidarr lässt nur Anfragen zu.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startMock, startService, dispose, assertNoPlayback, USERS, TRACKS } from './helpers.js';

const { alice, bob, carol } = USERS;
const ARTIST = 'a'.repeat(31) + '1';
let mock;
let s;
let lidarr;
const asked = []; // was bei Lidarr ankommt
before(async () => {
  mock = await startMock();
  mock.state.last = [alice, bob, carol].map((user) => [user.id, TRACKS.one.id, 60]);
  lidarr = http.createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const route = `${req.method} ${req.url.replace('/api/v1/', '')}`;
    if (req.method !== 'GET') asked.push([route, JSON.parse(text)]);
    const lists = { 'GET rootfolder': [{ id: 1, path: '/musik/' }], 'GET qualityprofile': [{ id: 1 }, { id: 4 }], 'GET metadataprofile': [{ id: 2 }] };
    res.end(JSON.stringify(lists[route] || { ok: true }));
  });
  await new Promise((resolve) => lidarr.listen(0, '127.0.0.1', resolve));
  s = await startService(mock, { env: { LIDARR_URL: `http://127.0.0.1:${lidarr.address().port}`, LIDARR_API_KEY: 'ab'.repeat(16) } });
});
after(async () => {
  await dispose(s);
  lidarr.close();
  assertNoPlayback(mock, assert);
  await mock.close();
});

const names = (list) => list.map((user) => user.name).sort();
// Alles, worin ein Konto andere mit Hördaten sieht
const seen = async (who) => ({
  compare: names((await s.get(who, '/compare')).body.users),
  group: names((await s.get(who, '/compare')).body.group.top[0].listeners),
  who: names((await s.get(who, `/plays/who?ids=${TRACKS.one.id}`)).body.people),
  in: names((await s.get(who, `/plays/in?range=30&artist=${ARTIST}`)).body.people),
});

test('Blockieren wirkt im Vergleich in beide Richtungen, Dritte sehen weiter beide', async () => {
  const both = { compare: ['Alice', 'Bob', 'Carol'], group: ['Alice', 'Bob'], who: ['Alice', 'Bob'], in: ['Alice', 'Bob'] };
  assert.deepEqual(await seen('alice'), both);
  await s.put('alice', `/v1/blocks/${bob.id}`);
  assert.deepEqual(await seen('bob'), { compare: ['Bob', 'Carol'], group: ['Bob'], who: ['Bob'], in: ['Bob'] });
  assert.deepEqual(await seen('alice'), { compare: ['Alice', 'Carol'], group: ['Alice'], who: ['Alice'], in: ['Alice'] });
  assert.deepEqual(await seen('carol'), both);
  await s.get('bob', `/plays?scope=all&ids=${TRACKS.one.id}`);
  const sql = mock.calls(/submit_custom_query/).at(-1).body.CustomQueryString;
  assert.ok(sql.includes(`UserId NOT IN ('${alice.id}')`), 'auch die Summe aller Konten lässt sie aus');
  await s.del('alice', `/v1/blocks/${bob.id}`);
  assert.deepEqual(await seen('bob'), both);
});

test('„Top-Künstler und Top-Titel“ aus: Im Vergleich bleiben sie bei anderen leer, bei sich selbst nicht', async () => {
  const entry = async (who) => (await s.get(who, '/compare')).body.users.find((user) => user.id === alice.id);
  assert.equal((await entry('bob')).topArtists.length, 1);
  await s.put('alice', '/v1/me', { showTop: false });
  const other = await entry('bob');
  assert.deepEqual([other.topArtists, other.topTrack, other.plays], [[], null, 5]);
  const own = await entry('alice');
  assert.equal(own.topArtists.length, 1);
  assert.equal(own.topTrack.id, TRACKS.one.id);
  await s.put('alice', '/v1/me', { showTop: true });
});

test('Lidarr: Anfragen der App gehen durch, alles andere nicht', async () => {
  const artist = { artistName: 'Band', foreignArtistId: 'x', qualityProfileId: 4, metadataProfileId: 2, rootFolderPath: '/musik/', monitored: true, addOptions: { monitor: 'none' } };
  const send = async (method, target, body) => {
    asked.length = 0;
    const res = await s.req('alice', method, `/lidarr/${target}`, body);
    return [res.status, asked[0]?.[1] ?? null];
  };
  // So schickt es server/requests.js
  assert.deepEqual(await send('PUT', 'album/monitor', { albumIds: [3], monitored: true }), [200, { albumIds: [3], monitored: true }]);
  assert.deepEqual(await send('POST', 'command', { name: 'AlbumSearch', albumIds: [3] }), [200, { name: 'AlbumSearch', albumIds: [3] }]);
  assert.deepEqual(await send('POST', 'artist', artist), [200, artist]);
  const album = { title: 'Album', foreignAlbumId: 'y', monitored: true, addOptions: { searchForNewAlbum: true }, artist };
  assert.deepEqual(await send('POST', 'album', album), [200, album]);
  assert.equal((await s.get('alice', '/lidarr/rootfolder')).status, 200);

  assert.deepEqual(await send('PUT', 'album/monitor', { albumIds: [3], monitored: false }), [403, null]);
  assert.deepEqual(await send('PUT', 'album/monitor', { albumIds: 'alle', monitored: true }), [400, null]);
  assert.deepEqual(await send('POST', 'command', { name: 'RssSync' }), [403, null]);
  for (const wrong of [{ rootFolderPath: '/etc' }, { rootFolderPath: '/musik/../etc' }, { rootFolderPath: undefined }, { qualityProfileId: 9 }, { metadataProfileId: 9 }]) {
    assert.deepEqual(await send('POST', 'artist', { ...artist, ...wrong }), [403, null], JSON.stringify(wrong));
    assert.deepEqual(await send('POST', 'album', { ...album, artist: { ...artist, ...wrong } }), [403, null], JSON.stringify(wrong));
  }
  assert.deepEqual(await send('POST', 'album', { title: 'ohne Künstler' }), [400, null]);
  assert.deepEqual(await send('POST', 'artist', { ...artist, path: '/etc/x', folder: '../x' }), [200, artist], 'ein eigener Pfad fällt weg');
});
