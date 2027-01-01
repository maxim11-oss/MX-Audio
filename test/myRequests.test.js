// Eigene Anfragen in der App (server/myRequests.js): mit neuem, altem und ohne Vergleichsdienst.
// Aufruf: node --test test/myRequests.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMyRequests } from '../server/myRequests.js';

const ID = '11111111-1111-4111-8111-111111111111';
const wish = { id: ID, title: 'Neu', artist: 'Band' };
const failure = (status) => Object.assign(new Error(`Fehler ${status}`), { status });

function setup({ service, own = false, queue = [] }) {
  const store = { data: { jellyfin: { userId: 'ich' } }, save() {} };
  const calls = [];
  const social = { call: async (route, { method = 'GET', body } = {}) => (calls.push(`${method} ${route}`), service(route, method, body)) };
  const library = async () => ({ Items: [], TotalRecordCount: 0 });
  const lidarr = async (route) => (route.startsWith('queue') ? { records: queue } : []);
  return { store, calls, mine: createMyRequests({ store, social, library, lidarr, own: () => own }) };
}
const kept = (store) => Object.keys(store.data.requested?.ich || {});

test('Neuer Dienst: Die Anfrage liegt dort, auf dem Gerät bleibt nichts', async () => {
  let list = [];
  const { store, mine } = setup({ service: (route, method, body) => (method === 'POST' ? ((list = body.requests), { added: 1 }) : { requests: list.map((one) => ({ ...one, state: 'requested' })) }) });
  await mine.note(wish);
  assert.deepEqual(kept(store), []);
  assert.deepEqual((await mine.list()).map((one) => one.title), ['Neu']);
});

test('Alter Dienst (404) oder keiner: Die App führt die Liste selbst, später wandert sie zum neuen Dienst', async () => {
  let old = true;
  const got = [];
  const { store, mine } = setup({
    own: true,
    service: (route, method, body) => {
      if (old) throw failure(404);
      if (method === 'POST') got.push(...body.requests);
      return { requests: got.map((one) => ({ ...one, state: 'requested' })) };
    },
  });
  await mine.note(wish);
  assert.deepEqual(kept(store), [ID]);
  assert.equal((await mine.list())[0].title, 'Neu');
  old = false;
  assert.equal((await mine.list()).length, 1);
  assert.equal(got[0].id, ID);
  assert.deepEqual(kept(store), []);
});

test('Dienst gerade weg: Die Anfrage geht nicht verloren', async () => {
  const { store, mine } = setup({ service: () => { throw failure(502); } });
  await mine.note(wish);
  assert.deepEqual(kept(store), [ID]);
  assert.equal((await mine.list()).length, 1);
  store.data.requested = {};
  await assert.rejects(mine.list());
});

test('Eigenes Lidarr in der App: Den Stand ergänzt sie selbst', async () => {
  const { mine } = setup({
    own: true,
    queue: [{ artist: { foreignArtistId: ID }, status: 'downloading', size: 10, sizeleft: 5 }],
    service: () => ({ requests: [{ id: ID, kind: 'artist', title: 'Band', at: Date.now(), before: 0, state: 'requested', text: '' }] }),
  });
  const [one] = await mine.list();
  assert.deepEqual([one.state, one.progress], ['loading', 0.5]);
});

test('Nicht angemeldet: nichts gemerkt, nichts gefragt', async () => {
  const { store, calls, mine } = setup({ service: () => ({}) });
  store.data.jellyfin = null;
  await mine.note(wish);
  assert.deepEqual([await mine.list(), calls], [[], []]);
});
