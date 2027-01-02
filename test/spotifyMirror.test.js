// Aufruf: node --test test/spotifyMirror.test.js
// Spotify spiegeln (server/spotifyMirror.js): Der Abgleich ändert nur Playlists, die er selbst angelegt hat. Was nur
// gleich heißt oder Freunden gehört, bleibt unberührt, und ohne Treffer wird nichts geleert.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';
import { createSpotifyMirror } from '../server/spotifyMirror.js';

const ME = 'a'.repeat(32);
const FRIEND = 'f'.repeat(32);
const LIBRARY = ['Eins', 'Zwei', 'Drei'].map((title, i) => ({ id: String(i + 1).repeat(32), title, artist: 'Band', album: 'Platte', durationMs: 1000 }));
const [ONE, TWO, THREE] = LIBRARY.map((track) => track.id);
const song = (name) => ({ track: { name, artists: [{ name: 'Band' }], album: { name: 'Platte' } } });

// spotify: { Id: [Name, Titel] } neben den Lieblingssongs (liked); jellyfin: { Id: { name, ids, owner, users } }
async function stage(t, { liked = [], spotify = {}, jellyfin = {}, mirror = {}, imports = {} }) {
  const lists = new Map(Object.entries(jellyfin));
  const store = { data: { jellyfin: { token: 't', userId: ME }, imports, spotifyMirror: { on: true, lists: mirror, requested: {}, last: null } }, save() {} };
  const broken = { add: false };
  const server = {
    playlists: {
      ready: () => true,
      tracks: async () => LIBRARY,
      all: async () => [...lists].map(([Id, list]) => ({ Id, Name: list.name })),
      own: async (id) => (lists.get(id).owner || ME) === ME,
      create: async (name, ids) => {
        const id = `neu${lists.size}`;
        lists.set(id, { name, ids: [...ids] });
        return id;
      },
      items: async (id) => lists.get(id).ids.map((Id, i) => ({ Id, PlaylistItemId: `${i}:${Id}` })),
      add: async (id, ids) => {
        if (broken.add) throw new Error('Jellyfin meldet Fehler 500.');
        lists.get(id).ids.push(...ids);
      },
      remove: async (id, entries) => {
        lists.get(id).ids = lists.get(id).ids.filter((Id, i) => !entries.includes(`${i}:${Id}`));
      },
    },
    syncPlaylistCovers: async () => {},
  };
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = async (url, options) => {
    const { host, pathname } = new URL(url);
    if (host !== 'api.spotify.com') return real(url, options);
    const items = pathname === '/v1/me/playlists' ? Object.entries(spotify).map(([id, [name]]) => ({ id, name })) : (pathname === '/v1/me/tracks' ? liked : spotify[pathname.split('/')[3]][1]).map(song);
    return Response.json({ items, next: null });
  };
  const { router } = createSpotifyMirror({ store, spotify: { token: async () => 't' }, music: server, requests: { ready: async () => false }, openExternal: () => {} });
  store.data.spotify = { refreshToken: 'r' };
  const app = express().use('/mirror', router);
  const web = await new Promise((resolve) => {
    const one = http.createServer(app).listen(0, '127.0.0.1', () => resolve(one));
  });
  t.after(() => {
    web.close();
    web.closeAllConnections();
  });
  const ask = async (path, method) => (await real(`http://127.0.0.1:${web.address().port}/mirror${path}`, { method })).json();
  const run = async () => {
    let now = await ask('/run', 'POST');
    while (now.running) now = await ask('/', 'GET');
    return now.last;
  };
  return { run, store, broken, ids: (id) => lists.get(id)?.ids, named: (name) => [...lists].filter(([, list]) => list.name === name).map(([id]) => id) };
}

test('Eine gleichnamige Playlist von Hand bleibt, wie sie ist; die Spiegelung legt eine eigene an', async (t) => {
  const s = await stage(t, { liked: ['Eins'], jellyfin: { hand: { name: 'Lieblingssongs', ids: [TWO, THREE] } } });
  assert.equal((await s.run()).error, undefined);
  assert.deepEqual(s.ids('hand'), [TWO, THREE]);
  const made = s.named('Lieblingssongs').find((id) => id !== 'hand');
  assert.deepEqual(s.ids(made), [ONE]);
  // Der zweite Lauf nimmt dieselbe wieder und legt keine dritte an
  await s.run();
  assert.equal(s.named('Lieblingssongs').length, 2);
});

test('Auch eine Playlist, die alle Titel schon enthält, oder ein Import ohne Vermerk zählt nicht als gespiegelt', async (t) => {
  const s = await stage(t, { liked: ['Eins', 'Zwei'], jellyfin: { hand: { name: 'Lieblingssongs', ids: [ONE] } }, imports: { hand: { at: 1, items: [] } } });
  await s.run();
  assert.deepEqual(s.ids('hand'), [ONE]);
});

test('Namen nur aus Emoji oder Satzzeichen landen nicht in einer fremden Playlist', async (t) => {
  const s = await stage(t, { spotify: { feuer: ['🔥', ['Eins']], herz: ['❤️', ['Zwei']] }, jellyfin: { punkte: { name: '...', ids: [THREE] } } });
  await s.run();
  assert.deepEqual(s.ids('punkte'), [THREE]);
  assert.deepEqual(s.ids(s.named('🔥')[0]), [ONE]);
  assert.deepEqual(s.ids(s.named('❤️')[0]), [TWO]);
});

test('Playlists von Freunden bleiben unberührt, auch wenn eine frühere Fassung sie zugeordnet hat', async (t) => {
  const friend = { name: 'Lieblingssongs', ids: [TWO, THREE], owner: FRIEND };
  const s = await stage(t, { liked: ['Eins'], jellyfin: { freund: friend }, mirror: { liked: { playlistId: 'freund', name: 'Lieblingssongs' } }, imports: { freund: { spotify: 'liked', items: [] } } });
  await s.run();
  assert.deepEqual(s.ids('freund'), [TWO, THREE]);
  const made = s.named('Lieblingssongs').find((id) => id !== 'freund');
  assert.deepEqual(s.ids(made), [ONE]);
  assert.equal(s.store.data.spotifyMirror.lists.liked.playlistId, made);
});

test('Ohne einen Treffer wird weder geleert noch angelegt', async (t) => {
  const s = await stage(t, { liked: ['Unbekannt'], spotify: { neu: ['Neu', ['Fehlt']] }, jellyfin: { alt: { name: 'Lieblingssongs', ids: [ONE, TWO] } }, mirror: { liked: { playlistId: 'alt', name: 'Lieblingssongs', owner: ME } } });
  await s.run();
  assert.deepEqual(s.ids('alt'), [ONE, TWO]);
  assert.deepEqual(s.named('Neu'), []);
});

test('Bestehende Zuordnungen gleichen weiter ab, auch umbenannt und ohne vermerktes Konto', async (t) => {
  const s = await stage(t, { liked: ['Eins', 'Zwei'], jellyfin: { alt: { name: 'Meine Lieblinge', ids: [TWO, THREE] } }, mirror: { liked: { playlistId: 'alt', name: 'Lieblingssongs' } } });
  const last = await s.run();
  assert.deepEqual([...s.ids('alt')].sort(), [ONE, TWO]);
  assert.deepEqual([last.created, last.changed], [0, 1]);
  assert.equal(s.store.data.spotifyMirror.lists.liked.owner, ME);
});

test('Ging die Zuordnung verloren, findet der Vermerk der Wunschliste die Playlist wieder', async (t) => {
  const s = await stage(t, { liked: ['Eins'], jellyfin: { alt: { name: 'Lieblingssongs', ids: [TWO] } }, imports: { alt: { spotify: 'liked', items: [] } } });
  assert.equal((await s.run()).created, 0);
  assert.deepEqual(s.ids('alt'), [ONE]);
});

test('Scheitert das Füllen einer neuen Playlist, legt der nächste Lauf keine zweite an', async (t) => {
  const s = await stage(t, { liked: ['Eins'] });
  await s.run();
  const [made] = s.named('Lieblingssongs');
  s.ids(made).length = 0;
  s.broken.add = true;
  delete s.store.data.imports[made];
  assert.match((await s.run()).error, /Fehler 500/);
  s.broken.add = false;
  await s.run();
  assert.deepEqual(s.named('Lieblingssongs'), [made]);
  assert.deepEqual(s.ids(made), [ONE]);
});

test('playlists.own: nur der Eigentümer fehlt in der Nutzerliste; Ablehnung heißt fremd, ein Ausfall ist ein Fehler', async (t) => {
  let answer = [200, []];
  const jellyfin = await new Promise((resolve) => {
    const one = http.createServer((req, res) => res.writeHead(answer[0], { 'Content-Type': 'application/json' }).end(JSON.stringify(answer[1]))).listen(0, '127.0.0.1', () => resolve(one));
  });
  t.after(() => {
    jellyfin.close();
    jellyfin.closeAllConnections();
  });
  const url = `http://127.0.0.1:${jellyfin.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: ME, userName: 'x' }, deviceId: 'd' }, save() {} };
  const { playlists } = createMusic(store, url, { enrichAll: (data) => data, start() {} });
  const own = (status, body) => ((answer = [status, body]), playlists.own('e'.repeat(32)));
  assert.equal(await own(200, [{ UserId: FRIEND, CanEdit: true }]), true);
  assert.equal(await own(200, [{ UserId: ME, CanEdit: true }]), false);
  assert.equal(await own(403, {}), false);
  await assert.rejects(own(500, {}), /Fehler 500/);
});
