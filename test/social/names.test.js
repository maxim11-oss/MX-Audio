import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, befriend, assertNoPlayback, PLAYLISTS, TRACKS, USERS } from './helpers.js';
import { cleanName, nameKey, createNames } from '../../social/names.js';

// Anzeigenamen (social/names.js): Freunde sehen sie überall, alle anderen den Jellyfin-Namen.

const { alice, bob, carol } = USERS;
const [playlistId] = PLAYLISTS;
let mock;
const services = [];

before(async () => {
  mock = await startMock();
});

after(async () => {
  try {
    for (const service of services) await dispose(service);
    assertNoPlayback(mock, assert);
  } finally {
    await mock.close();
  }
});

beforeEach(() => {
  mock.state.log.length = 0;
  // Im Vergleich steht nur, wer schon einmal etwas gehört hat
  mock.state.last = [[alice.id, TRACKS.one.id, 60], [bob.id, TRACKS.one.id, 120]];
  mock.state.playlists.clear();
});

const fresh = async () => {
  const service = await startService(mock);
  services.push(service);
  return service;
};

const setName = (s, who, displayName) => s.put(who, '/v1/me', { displayName });

async function ok(response, description) {
  const { status, body } = await response;
  assert.ok(status === 200 || status === 201, `${description}: ${status} ${JSON.stringify(body)}`);
  return body;
}

async function assertOwnName(s, who, accountName, displayName) {
  const me = await ok(s.get(who, '/v1/me'), 'Eigenes Profil abrufen');
  assert.equal(me.name, displayName || accountName, 'Wirksamer Name');
  assert.equal(me.accountName, accountName, 'Kontoname');
  assert.equal(me.displayName, displayName, 'Gespeicherter Anzeigename');
}

async function assertBobSeesAlice(s, name) {
  const friends = await ok(s.get('bob', '/v1/friends'), 'Freunde abrufen');
  assert.equal(friends.friends[0].name, name, 'Name in der Freundesliste');

  const profile = await ok(s.get('bob', `/v1/profiles/${alice.id}`), 'Profil abrufen');
  assert.equal(profile.name, name, 'Name im Profil');

  const threads = await ok(s.get('bob', '/v1/threads'), 'Unterhaltungen abrufen');
  assert.equal(threads.threads[0].name, name, 'Name in der Unterhaltung');

  const shares = await ok(s.get('bob', '/v1/shares'), 'Freigaben abrufen');
  assert.equal(shares.incoming[0].ownerName, name, 'Name in der Freigabe');

  const jam = await ok(s.get('bob', '/v1/jam'), 'Offene Jams abrufen');
  assert.equal(jam.open[0].host.name, name, 'Name der Gastgeberin');

  const compare = await ok(s.get('bob', '/compare'), 'Vergleich für Bob abrufen');
  assert.equal(compare.users.find(({ id }) => id === alice.id)?.name, name, 'Name im Vergleich');
  assert.equal(compare.group.top[0].listeners.find(({ id }) => id === alice.id)?.name, name, 'Name unter den Hörern');

  const who = await ok(s.get('bob', `/plays/who?ids=${TRACKS.one.id}`), 'Wer wie oft gehört hat');
  assert.equal(who.people.find(({ id }) => id === alice.id)?.name, name, 'Name bei den Wiedergaben');
}

test('Freunde sehen den Anzeigenamen und nach dem Leeren wieder den Kontonamen', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  await ok(setName(s, 'alice', 'Zora'), 'Anzeigenamen setzen');
  await assertOwnName(s, 'alice', 'Alice', 'Zora');

  await ok(s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'hi' }),
    'Nachricht an Bob schicken');
  mock.addPlaylist(playlistId, alice, 'Alices Liste');
  await ok(s.post('alice', '/v1/shares', { playlistId, friendId: bob.id }), 'Playlist mit Bob teilen');
  await ok(s.post('alice', '/v1/jam', {}), 'Jam öffnen');

  await assertBobSeesAlice(s, 'Zora');
  const compare = await ok(s.get('carol', '/compare'), 'Vergleich für Carol abrufen');
  assert.equal(compare.users.find(({ id }) => id === alice.id)?.name, 'Alice');

  await ok(setName(s, 'alice', ''), 'Anzeigenamen leeren');
  await assertOwnName(s, 'alice', 'Alice', '');
  await assertBobSeesAlice(s, 'Alice');
});

test('Suche und eingehende Anfragen berücksichtigen die Freundschaft', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  await ok(setName(s, 'alice', 'Zora'), 'Alices Anzeigenamen setzen');
  await ok(setName(s, 'carol', 'Rike'), 'Carols Anzeigenamen setzen');

  const byAccount = await ok(s.get('carol', '/v1/users?q=ali'), 'Nach dem Kontonamen suchen');
  const account = byAccount.users.find(({ id }) => id === alice.id);
  assert.ok(account, 'Carol findet Alices Konto');
  assert.equal(account.name, 'Alice');
  assert.equal(Object.hasOwn(account, 'displayName'), false);

  const hidden = await ok(s.get('carol', '/v1/users?q=zora'), 'Als Fremde nach dem Anzeigenamen suchen');
  assert.deepEqual(hidden.users, []);

  const byDisplay = await ok(s.get('bob', '/v1/users?q=zora'), 'Als Freund nach dem Anzeigenamen suchen');
  const friend = byDisplay.users.find(({ id }) => id === alice.id);
  assert.ok(friend, 'Bob findet Alices Konto');
  assert.equal(friend.name, 'Alice');
  assert.equal(friend.displayName, 'Zora');

  await ok(s.post('carol', '/v1/friends/requests', { userId: alice.id }), 'Alice eine Anfrage schicken');
  const pending = await ok(s.get('alice', '/v1/friends'), 'Eingehende Anfragen abrufen');
  assert.equal(pending.incoming[0].name, 'Carol');

  await ok(s.post('alice', `/v1/friends/requests/${carol.id}/accept`), 'Carols Anfrage annehmen');
  const accepted = await ok(s.get('alice', '/v1/friends'), 'Freunde nach der Annahme abrufen');
  assert.ok(accepted.friends.some(({ name }) => name === 'Rike'));
});

test('Vergebene, verwechselbare und reservierte Namen werden abgelehnt', async () => {
  const s = await fresh();

  for (const candidate of ['Bob', ' b o b ', 'BÖB', 'B\u043eb', 'Bo\u200bb', 'Dave', 'Du']) {
    const { status } = await setName(s, 'alice', candidate);
    assert.equal(status, 409, `Vergebener oder reservierter Name ${JSON.stringify(candidate)}`);
  }

  await ok(setName(s, 'bob', 'Zora'), 'Bob setzt seinen Anzeigenamen');
  assert.equal((await setName(s, 'alice', 'zora')).status, 409);

  await ok(setName(s, 'alice', 'Nova'), 'Alice setzt einen freien Anzeigenamen');
  await ok(setName(s, 'alice', 'Alice'), 'Alice setzt ihren eigenen Kontonamen');
  await assertOwnName(s, 'alice', 'Alice', '');
});

test('Anzeigenamen werden bereinigt, geprüft und nur im eigenen Profil gespeichert', async () => {
  const s = await fresh();

  await ok(setName(s, 'alice', 'Zo\u202era\u0000\n X'), 'Namen mit Steuerzeichen speichern');
  await assertOwnName(s, 'alice', 'Alice', 'Zora X');

  for (const candidate of ['x'.repeat(33), '!!!', '\u200b\u200b', 7, null]) {
    const { status } = await setName(s, 'alice', candidate);
    assert.equal(status, 400, `Ungültiger Name ${JSON.stringify(candidate)}`);
  }
  assert.equal((await setName(s, null, 'Nova')).status, 401);
  await assertOwnName(s, 'alice', 'Alice', 'Zora X');

  const longest = 'x'.repeat(32);
  await ok(s.put('alice', '/v1/me', {
    displayName: longest,
    id: bob.id,
    userId: carol.id,
  }), 'Namen mit genau 32 Zeichen im eigenen Profil speichern');
  await assertOwnName(s, 'alice', 'Alice', longest);
  await assertOwnName(s, 'bob', 'Bob', '');
  await assertOwnName(s, 'carol', 'Carol', '');

  await ok(s.put('alice', '/v1/me', { bio: 'Hallo' }), 'Nur die Bio ändern');
  await assertOwnName(s, 'alice', 'Alice', longest);
});

test('Ein später hinzugekommenes gleichnamiges Jellyfin-Konto verdrängt den Anzeigenamen', async () => {
  assert.equal(cleanName('Zo\u202era\u0000\n X'), 'Zora X');
  assert.equal(nameKey('Zora'), nameKey(' ZÖRA '));

  const store = { social: { profiles: { [alice.id]: { displayName: 'Zora' } } } };
  let map = new Map([
    [alice.id, { id: alice.id, name: 'Alice' }],
    [bob.id, { id: bob.id, name: 'Bob' }],
  ]);
  const directory = { all: async () => map, peek: () => map };
  const names = createNames({ store, directory, isFriends: () => true });

  assert.equal((await names.namesFor(bob.id))(alice.id), 'Zora');

  // Das Verzeichnis liefert nach der Aktualisierung eine neue Kontenliste.
  const newcomer = { id: carol.id, name: 'Zora' };
  map = new Map(map);
  map.set(newcomer.id, newcomer);

  const forBob = await names.namesFor(bob.id);
  assert.equal(forBob(alice.id), 'Alice');
  assert.equal(forBob(newcomer.id), 'Zora');
  assert.equal((await names.namesFor(alice.id))(alice.id), 'Alice');
  assert.equal(names.nameNow(bob.id, alice.id), 'Alice');
});
