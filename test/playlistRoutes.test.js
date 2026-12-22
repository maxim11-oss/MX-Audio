// Aufruf: node --test test/playlistRoutes.test.js
// Playlists anlegen, ändern und löschen (server/playlists.js): was die Oberfläche bekommt und was genau an Jellyfin geht.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const LIST = 'e'.repeat(32);
const USER = 'a'.repeat(32);
const A = '1'.repeat(32);
const B = '2'.repeat(32);
const JPEG = `/9j/${'A'.repeat(200)}`;

// type: was Jellyfin unter der Kennung führt; fail: Status, mit dem es jede Änderung ablehnt
async function stage(run, { type = 'Playlist', fail = 0 } = {}) {
  const seen = [];
  const jellyfin = await listen((req, res) => {
    // Der Dienst fehlt hier; Fragen nach ihm sind keine Anfragen an Jellyfin
    if (req.url.startsWith('/musikapp-social')) return res.writeHead(404).end();
    let body = '';
    req.on('data', (chunk) => (body += chunk)).on('end', () => {
      seen.push([req.method, req.url, body].filter(Boolean).join(' '));
      if (fail && req.method !== 'GET') return res.writeHead(fail).end();
      if (req.method !== 'GET' && req.url !== '/Playlists') return res.writeHead(204).end();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(req.url === '/Playlists' ? { Id: LIST } : { Id: LIST, Type: type, Name: 'Alt' }));
    });
  });
  const url = `http://127.0.0.1:${jellyfin.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: USER, userName: 'x' }, deviceId: 'd' }, save() {} };
  const music = createMusic(store, url, { enrichAll: (data) => data, start() {} });
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/music', music.router);
  const server = await listen(app);
  const ask = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/music${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  try {
    await run({ ask, seen, store, music });
  } finally {
    for (const one of [server, jellyfin]) {
      one.close();
      one.closeAllConnections();
    }
  }
}

test('Anlegen, füllen, umbenennen, schieben, Titel entfernen', async () => {
  await stage(async ({ ask, seen, store }) => {
    assert.deepEqual(await ask('POST', '/playlists', { name: ' Neu ', ids: [A, 'quatsch'] }), [200, { id: LIST, name: 'Neu' }]);
    assert.deepEqual(await ask('POST', `/playlists/${LIST}/items`, { ids: [A, B] }), [200, { ok: true }]);
    assert.deepEqual(await ask('POST', `/playlists/${LIST}/rename`, { name: 'Anders' }), [200, { ok: true, name: 'Anders' }]);
    assert.deepEqual(await ask('POST', `/playlists/${LIST}/move`, { entryId: A, index: 3 }), [200, { ok: true }]);
    assert.deepEqual(await ask('DELETE', `/playlists/${LIST}/items`, { entryIds: [A, B] }), [200, { ok: true }]);
    assert.deepEqual(seen, [
      `POST /Playlists {"Name":"Neu","Ids":["${A}"],"UserId":"${USER}","MediaType":"Audio","IsPublic":false}`,
      `POST /Playlists/${LIST}/Items?ids=${A},${B}&userId=${USER}`,
      `POST /Playlists/${LIST} {"Name":"Anders"}`,
      `POST /Playlists/${LIST}/Items/${A}/Move/3`,
      `DELETE /Playlists/${LIST}/Items?entryIds=${A},${B}`,
    ]);
    // Die neue Playlist wartet auf die Oberfläche und wird genau einmal abgeholt
    assert.deepEqual(store.data.libraryInbox, [LIST]);
    assert.deepEqual(await ask('POST', '/library-inbox'), [200, { ids: [LIST] }]);
    assert.deepEqual(await ask('POST', '/library-inbox'), [200, { ids: [] }]);
  });
});

test('Beschreibung, Cover setzen und entfernen, löschen', async () => {
  await stage(async ({ ask, seen, store }) => {
    store.data.imports = { [LIST]: { items: [] } };
    assert.deepEqual(await ask('POST', `/playlists/${LIST}/details`, { description: ' Text ' }), [200, { ok: true, name: 'Alt', description: 'Text' }]);
    assert.deepEqual(await ask('POST', `/playlists/${LIST}/image`, { data: `data:image/jpeg;base64,${JPEG}` }), [200, { ok: true }]);
    assert.deepEqual(store.data.customCovers, { [LIST]: true });
    assert.deepEqual(await ask('DELETE', `/playlists/${LIST}/image`), [200, { ok: true }]);
    assert.deepEqual(store.data.customCovers, {});
    assert.deepEqual(await ask('DELETE', `/playlists/${LIST}`), [200, { ok: true }]);
    assert.deepEqual(store.data.imports, {});
    const read = `GET /Items/${LIST}?userId=${USER}`;
    const empty = '"LockedFields":[],"Genres":[],"GenreItems":[],"Tags":[],"Studios":[],"People":[],"TaggedItems":[],"ProviderIds":{}';
    assert.deepEqual(seen, [
      read,
      `POST /Items/${LIST} {"Id":"${LIST}","Type":"Playlist","Name":"Alt","Overview":"Text",${empty}}`,
      read,
      `POST /Items/${LIST}/Images/Primary ${JPEG}`,
      `DELETE /Items/${LIST}/Images/Primary`,
      read,
      `DELETE /Items/${LIST}`,
    ]);
  });
});

test('Was keine Playlist ist, wird nie geändert oder gelöscht', async () => {
  await stage(
    async ({ ask, seen }) => {
      const no = [400, { error: 'Das ist keine Playlist.' }];
      assert.deepEqual(await ask('DELETE', `/playlists/${LIST}`), no);
      assert.deepEqual(await ask('POST', `/playlists/${LIST}/details`, { name: 'x' }), no);
      assert.deepEqual(await ask('POST', `/playlists/${LIST}/image`, { data: JPEG }), no);
      assert.ok(seen.every((line) => line.startsWith('GET ')));
    },
    { type: 'MusicAlbum' }
  );
});

test('Ungültiges geht gar nicht erst an Jellyfin, Ablehnungen kommen als Text an', async () => {
  await stage(async ({ ask, seen, store }) => {
    for (const [method, path, body] of [
      ['POST', '/playlists', { name: ' ' }],
      ['POST', `/playlists/${LIST}/items`, { ids: ['x'] }],
      ['POST', '/playlists/quatsch/rename', { name: 'x' }],
      ['POST', `/playlists/${LIST}/move`, { entryId: A, index: -1 }],
      ['POST', `/playlists/${LIST}/image`, { data: 'A'.repeat(200) }],
      ['DELETE', `/playlists/${LIST}/items`, { entryIds: [] }],
      ['DELETE', '/playlists/quatsch'],
    ]) assert.equal((await ask(method, path, body))[0], 400, `${method} ${path}`);
    assert.deepEqual(seen, []);
    store.data.jellyfin = null;
    assert.equal((await ask('POST', '/playlists', { name: 'x' }))[0], 409);
  });
  await stage(async ({ ask }) => assert.deepEqual(await ask('POST', `/playlists/${LIST}/rename`, { name: 'x' }), [502, { error: 'Jellyfin erlaubt das diesem Konto nicht.' }]), { fail: 403 });
  await stage(async ({ ask }) => assert.deepEqual(await ask('POST', '/playlists', { name: 'x' }), [502, { error: 'Jellyfin meldet Fehler 500.' }]), { fail: 500 });
});

test('Zugang für den Spotify-Abgleich', async () => {
  await stage(async ({ seen, store, music }) => {
    const { playlists } = music;
    assert.equal(playlists.ready(), true);
    assert.equal(await playlists.create('Mix', [A]), LIST);
    assert.deepEqual(store.data.libraryInbox, [LIST]);
    await playlists.add(LIST, [B]);
    await playlists.remove(LIST, [A]);
    assert.deepEqual(await playlists.all(), []);
    assert.deepEqual(await playlists.items(LIST), []);
    assert.deepEqual(await music.syncPlaylistCovers(async () => null), { updated: 0 });
    assert.deepEqual(seen, [
      `POST /Playlists {"Name":"Mix","Ids":["${A}"],"UserId":"${USER}","MediaType":"Audio","IsPublic":false}`,
      `POST /Playlists/${LIST}/Items?ids=${B}&userId=${USER}`,
      `DELETE /Playlists/${LIST}/Items?entryIds=${A}`,
      `GET /Items?userId=${USER}&includeItemTypes=Playlist&recursive=true`,
      `GET /Playlists/${LIST}/Items?userId=${USER}&limit=10000&enableImages=false&enableUserData=false`,
    ]);
  });
});
