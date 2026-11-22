import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, befriend, assertNoPlayback, USERS, PLAYLISTS, API_KEY } from './helpers.js';

const { alice, bob, carol } = USERS;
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
// Jeder Fall bekommt einen frischen Dienst: eigener Datenordner, eigene Grenzen
const fresh = async (env) => {
  const service = await startService(mock, { env });
  services.push(service);
  return service;
};

test('Anmeldung: ohne, mit falschem oder deaktiviertem Zugang gibt es 401', async () => {
  const s = await fresh();
  assert.equal((await s.get(null, '/v1/me')).status, 401);
  assert.equal((await s.get('nicht-hex', '/v1/me')).status, 401);
  assert.equal((await s.get('ff'.repeat(16), '/v1/me')).status, 401);
  assert.equal((await s.get('dave', '/v1/me')).status, 401, 'deaktiviertes Konto');
  assert.equal((await s.get(API_KEY, '/v1/me')).status, 401, 'der API-Schluessel ist kein Konto');
  assert.equal((await s.get('alice', '/v1/me')).status, 200);
});

test('gefälschte Identität im Body oder Header zählt nie', async () => {
  const s = await fresh();
  // Anfrage: userId ist das Ziel, "from" und Header werden ignoriert
  const sent = await s.post('alice', '/v1/friends/requests', { userId: bob.id, from: carol.id, me: carol.id }, { headers: { 'X-User-Id': carol.id } });
  assert.equal(sent.status, 200);
  assert.deepEqual((await s.get('bob', '/v1/friends')).body.incoming.map((u) => u.id), [alice.id]);
  assert.deepEqual((await s.get('carol', '/v1/friends')).body, { friends: [], incoming: [], outgoing: [], blocked: [] });

  // Profil: id, userId im Body ändern nur das eigene
  const put = await s.put('alice', '/v1/me', { bio: 'Hallo', id: bob.id, userId: bob.id, name: 'Eve' });
  assert.equal(put.status, 200);
  assert.equal(put.body.id, alice.id);
  assert.equal(put.body.name, 'Alice');
  assert.equal((await s.get('bob', '/v1/me')).body.bio, '');

  // Nachricht: Absender ist immer der Aufrufer
  await s.post('bob', `/v1/friends/requests/${alice.id}/accept`);
  const msg = await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'echt', from: carol.id, userId: carol.id });
  assert.equal(msg.status, 200);
  assert.equal(msg.body.message.from, alice.id);

  // Freigabe: owner im Body hilft nicht, Eigentümer bleibt die Jellyfin-Prüfung mit dem Zugang des Aufrufers
  mock.addPlaylist(PLAYLISTS[0], bob, 'Bobs Liste');
  const share = await s.post('alice', '/v1/shares', { playlistId: PLAYLISTS[0], friendId: bob.id, owner: bob.id, ownerId: bob.id });
  assert.equal(share.status, 404);
});

// Zugriffsmatrix: Was darf jemand, der zu Carol in einer bestimmten Beziehung steht?
const STATES = {
  stranger: async () => {},
  'ausstehend (ich habe angefragt)': async (s) => s.post('alice', '/v1/friends/requests', { userId: carol.id }),
  'ausstehend (sie hat angefragt)': async (s) => s.post('carol', '/v1/friends/requests', { userId: alice.id }),
  'ich habe blockiert': async (s) => s.put('alice', `/v1/blocks/${carol.id}`),
  'sie hat blockiert': async (s) => s.put('carol', `/v1/blocks/${alice.id}`),
  entfernt: async (s) => {
    await befriend(s, 'alice', 'carol');
    await s.post('alice', `/v1/threads/${carol.id}/messages`, { type: 'text', text: 'vorher' });
    assert.equal((await s.del('carol', `/v1/friends/${alice.id}`)).status, 200);
  },
};

const PROBES = [
  ['Profil', (s) => s.get('alice', `/v1/profiles/${carol.id}`)],
  ['Verlauf', (s) => s.get('alice', `/v1/profiles/${carol.id}/recent`)],
  ['Nachrichten lesen', (s) => s.get('alice', `/v1/threads/${carol.id}/messages`)],
  ['Warten', (s) => s.get('alice', `/v1/threads/${carol.id}/wait?after=0`)],
  ['Nachricht senden', (s) => s.post('alice', `/v1/threads/${carol.id}/messages`, { type: 'text', text: 'hallo' })],
  ['Gelesen', (s) => s.post('alice', `/v1/threads/${carol.id}/read`)],
  ['Freigabe', (s) => s.post('alice', '/v1/shares', { playlistId: PLAYLISTS[1], friendId: carol.id })],
];

for (const [label, prepare] of Object.entries(STATES)) {
  test(`Zugriffsmatrix: ${label} ergibt überall 404`, async () => {
    const s = await fresh();
    mock.addPlaylist(PLAYLISTS[1], alice);
    const posts = () => mock.calls(/^POST \/Playlists\//).length;
    const before = posts();
    await prepare(s);
    for (const [name, probe] of PROBES) {
      const res = await probe(s);
      assert.equal(res.status, 404, `${name}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    // Die Antwort ist immer dieselbe, damit niemand Konten abtasten kann
    const a = await s.get('alice', `/v1/profiles/${carol.id}`);
    const b = await s.get('alice', `/v1/profiles/${'f'.repeat(32)}`);
    assert.deepEqual(a.body, b.body);
    assert.equal(posts(), before, 'keine Freigabe bei Jellyfin');
  });
}

test('Zugriffsmatrix: bestätigter Freund darf alles, ein Dritter nichts', async () => {
  const s = await fresh();
  mock.addPlaylist(PLAYLISTS[2], alice);
  await befriend(s, 'alice', 'bob');
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}`)).status, 200);
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/recent`)).status, 200);
  assert.equal((await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'hi' })).status, 200);
  assert.equal((await s.get('alice', `/v1/threads/${bob.id}/messages`)).status, 200);
  assert.equal((await s.post('alice', `/v1/threads/${bob.id}/read`)).status, 200);
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: PLAYLISTS[2], friendId: bob.id })).status, 201);
  // Carol steht außen vor: weder Profile noch Thread noch die Freigabe von Alice an Bob
  assert.equal((await s.get('carol', `/v1/profiles/${alice.id}`)).status, 404);
  assert.equal((await s.get('carol', `/v1/threads/${alice.id}/messages`)).status, 404);
  assert.equal((await s.get('carol', `/v1/threads/${bob.id}/messages`)).status, 404);
  assert.deepEqual((await s.get('carol', '/v1/threads')).body, { threads: [] });
  assert.deepEqual((await s.get('carol', '/v1/shares')).body, { outgoing: [], incoming: [] });
  assert.deepEqual((await s.get('carol', '/v1/unread')).body, { total: 0, byFriend: {} });
  // Nur die eigene Kennung darf in Pfaden als Profil laufen, Fremdes bleibt 404
  assert.equal((await s.get('alice', `/v1/profiles/${alice.id}`)).status, 200);
});

test('Anfragen: nur der Empfänger nimmt an oder lehnt ab, Fremde und Absender bekommen 404', async () => {
  const s = await fresh();
  await s.post('alice', '/v1/friends/requests', { userId: bob.id });
  for (const who of ['alice', 'carol']) {
    assert.equal((await s.post(who, `/v1/friends/requests/${alice.id}/accept`)).status, 404, `${who} accept`);
    assert.equal((await s.post(who, `/v1/friends/requests/${alice.id}/decline`)).status, 404, `${who} decline`);
  }
  assert.equal((await s.post('carol', `/v1/friends/requests/${bob.id}/accept`)).status, 404);
  // Auch DELETE auf eine fremde Anfrage geht nicht
  assert.equal((await s.del('carol', `/v1/friends/${alice.id}`)).status, 404);
  assert.equal((await s.del('bob', `/v1/friends/${alice.id}`)).status, 404, 'Empfänger lehnt per decline ab, nicht per DELETE');
  assert.equal((await s.post('bob', `/v1/friends/requests/${alice.id}/accept`)).status, 200);
});

test('Ungültige Kennungen und unbekannte Pfade ergeben 404, nicht 500', async () => {
  const s = await fresh();
  for (const route of ['/v1/profiles/zzz', '/v1/threads/%00/messages', `/v1/threads/${'A'.repeat(32)}/messages`, '/v1/unbekannt']) {
    assert.equal((await s.get('alice', route)).status, 404, route);
  }
  assert.equal((await s.del('alice', '/v1/shares/abc')).status, 404);
  assert.equal((await s.del('alice', `/v1/shares/${'1'.repeat(32)}`)).status, 404);
  assert.equal((await s.put('alice', '/v1/blocks/xyz')).status, 404);
  assert.equal((await s.put('alice', `/v1/blocks/${alice.id}`)).status, 404, 'sich selbst blockieren geht nicht');
  assert.equal((await s.put('alice', `/v1/blocks/${'1'.repeat(32)}`)).status, 404, 'unbekanntes Konto');
  assert.equal((await s.del('alice', `/v1/blocks/${bob.id}`)).status, 404, 'nicht blockiert');
  assert.equal((await s.post('alice', '/v1/friends/requests', { userId: alice.id })).status, 400, 'sich selbst anfragen');
  assert.equal((await s.post('alice', '/v1/friends/requests', { userId: 'quatsch' })).status, 400);
  assert.equal((await s.post('alice', '/v1/friends/requests', { userId: USERS.dave.id })).status, 404, 'deaktiviertes Konto');
  assert.equal((await s.post('alice', '/v1/friends/requests', { userId: '1'.repeat(32) })).status, 404, 'unbekanntes Konto');
  assert.equal((await s.post('alice', '/v1/friends/requests', undefined, { raw: '{kaputt' })).status, 400);
});
