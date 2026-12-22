import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startMock, startService, dispose, befriend, assertNoPlayback, pause, waitFor, USERS, PLAYLISTS } from './helpers.js';

const { alice, bob, carol } = USERS;
const [P1, P2, P3] = PLAYLISTS;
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
beforeEach(() => {
  mock.state.playlists.clear();
  mock.state.failDelete = false;
  mock.state.failPost = false;
  mock.state.apiKeyCanRevoke = false;
  mock.state.postDelay = 0;
  mock.state.deleteDelay = 0;
  mock.addPlaylist(P1, alice, 'Alices Liste');
  mock.addPlaylist(P2, bob, 'Bobs Liste');
});
const start = async (opts) => {
  const service = await startService(mock, opts);
  services.push(service);
  return service;
};
const fresh = async () => {
  const s = await start();
  await befriend(s, 'alice', 'bob');
  return s;
};
// shares.json wird kurz nach dem Zugriff in Jellyfin aktualisiert
const emptied = async (s) => {
  await waitFor(() => !(Object.keys(s.readJson('shares.json').shares).length), 'Endzustand');
  assert.deepEqual(s.readJson('shares.json').shares, {}, `Log: ${s.logs.join('')} Mock: ${JSON.stringify(mock.calls(/Playlists/).map((c) => [c.method, c.who, c.path.slice(-8)]))}`);
};
const access = (id, user) => mock.state.playlists.get(id).shares.get(user.id); // undefined, false (lesen) oder true (bearbeiten)

test('Freigabe: Lesezugriff in Jellyfin mit dem Zugang des Eigentümers, nie Bearbeiten', async () => {
  const s = await fresh();
  const res = await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  assert.equal(res.status, 201);
  const share = res.body.share;
  assert.match(share.id, /^[0-9a-f]{32}$/);
  assert.deepEqual([share.playlistId, share.name, share.ownerId, share.friendId, share.canEdit], [P1, 'Alices Liste', alice.id, bob.id, false]);
  assert.equal(access(P1, bob), false, 'Bob hat CanEdit=false');

  const posts = mock.calls(/^POST \/Playlists\//);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].who, 'Alice', 'mit dem Token des Eigentümers, nicht mit dem API-Schlüssel');
  assert.equal(posts[0].path, `/Playlists/${P1}`, 'nicht .../Users/{id}: damit stürzt Jellyfin 12.4 ab');
  assert.deepEqual(posts[0].body, { Users: [{ UserId: bob.id, CanEdit: false }] });
  // Nie CanEdit=true, nirgends
  assert.equal(mock.state.log.some((c) => c.body?.CanEdit === true), false);

  // Ausgehend bei Alice, eingehend bei Bob, bei Carol nichts
  const mine = (await s.get('alice', '/v1/shares')).body;
  const theirs = (await s.get('bob', '/v1/shares')).body;
  assert.deepEqual([mine.outgoing.length, mine.incoming.length, theirs.outgoing.length, theirs.incoming.length], [1, 0, 0, 1]);
  assert.equal(theirs.incoming[0].ownerName, 'Alice');
  assert.deepEqual((await s.get('carol', '/v1/shares')).body, { outgoing: [], incoming: [] });

  // Doppelt freigeben ergibt dieselbe Freigabe und keinen weiteren Aufruf bei Jellyfin
  const again = await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  assert.deepEqual([again.status, again.body.share.id], [200, share.id]);
  assert.equal(mock.calls(/^POST \/Playlists\//).length, 1);
});

test('Freigabe: die Liste wird ergänzt, Rechte anderer Konten bleiben', async () => {
  const s = await fresh();
  mock.state.playlists.get(P1).shares.set(carol.id, true);
  const res = await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  assert.equal(res.status, 201);
  assert.equal(access(P1, bob), false, 'Bob liest');
  assert.equal(access(P1, carol), true, 'Carol darf weiter bearbeiten');
});

test('Freigabe: vorhandene Rechte des Freundes werden nicht überschrieben (409, kein POST, keine Freigabe)', async () => {
  const s = await fresh();
  // Alice hat Bob in Jellyfin von Hand als Bearbeiter eingetragen
  mock.state.playlists.get(P1).shares.set(bob.id, true);
  const posts = mock.calls(/^POST \/Playlists\//).length;
  const lists = mock.calls(/^GET \/Playlists\/.*\/Users$/).length;
  const res = await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /schon Zugriff/);
  assert.equal(mock.calls(/^POST \/Playlists\//).length, posts, 'kein POST');
  assert.equal(mock.calls(/^GET \/Playlists\/.*\/Users$/).length - lists, 1, 'die Nutzerliste wird nur einmal abgefragt');
  assert.equal(access(P1, bob), true, 'Bearbeiter bleibt Bearbeiter');
  assert.deepEqual((await s.get('alice', '/v1/shares')).body, { outgoing: [], incoming: [] });
  assert.equal(fs.existsSync(s.file('shares.json')), false, 'es wurde nichts gespeichert');
  // Nur Lesezugriff, von Hand gesetzt, zählt genauso
  mock.state.playlists.get(P1).shares.set(bob.id, false);
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).status, 409);
  assert.equal(access(P1, bob), false);
  // Das Kontingent von 5 Freigaben je Stunde wird dabei nicht verbraucht
  for (let i = 0; i < 6; i++) await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  mock.state.playlists.get(P1).shares.delete(bob.id);
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).status, 201);
});

test('Freigabe: Wettlauf mit dem Entfernen speichert die Freigabe als revokePending und holt den Entzug nach', async () => {
  const s = await fresh();
  mock.state.postDelay = 400;
  mock.state.failDelete = true;
  const creating = s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  // Warten, bis Jellyfin den Zugriff gesetzt hat (die Anfrage hängt dann noch in postDelay), statt fest 150 ms zu raten
  await waitFor(() => access(P1, bob) !== undefined, 'Freigabe bei Jellyfin gesetzt');
  assert.equal((await s.del('alice', `/v1/friends/${bob.id}`)).status, 200);
  assert.equal((await creating).status, 404, 'die Freundschaft endete währenddessen');
  assert.equal(access(P1, bob), false, 'Jellyfin hat den Zugriff schon gesetzt');
  const stored = Object.values(s.readJson('shares.json').shares);
  assert.equal(stored.length, 1, 'die Freigabe wird nicht vergessen');
  assert.equal(stored[0].revokePending, true);
  assert.deepEqual((await s.get('bob', '/v1/shares')).body.incoming, []);
  // Entzug gelingt später, sobald Alice sich meldet
  mock.state.failDelete = false;
  mock.state.postDelay = 0;
  await s.get('alice', '/v1/me');
  await waitFor(() => !(access(P1, bob) !== undefined), 'Endzustand');
  assert.equal(access(P1, bob), undefined);
  await waitFor(() => !(Object.keys(s.readJson('shares.json').shares).length), 'Endzustand');
  assert.deepEqual(s.readJson('shares.json').shares, {});
});

test('Freigabe: nur der Eigentümer, nur an bestätigte Freunde', async () => {
  const s = await fresh();
  await befriend(s, 'bob', 'carol');
  const baseline = mock.calls(/^POST \/Playlists\//).length;
  const posts = () => mock.calls(/^POST \/Playlists\//).length - baseline;
  // Bob besitzt P1 nicht
  assert.equal((await s.post('bob', '/v1/shares', { playlistId: P1, friendId: alice.id })).status, 404);
  // Ein Bearbeiter (steht in der Liste) ist kein Eigentümer
  mock.state.playlists.get(P1).shares.set(bob.id, true);
  assert.equal((await s.post('bob', '/v1/shares', { playlistId: P1, friendId: carol.id })).status, 404);
  assert.equal(posts(), 0);
  // Unbekannte Playlist
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: P3, friendId: bob.id })).status, 404);
  // Ziel ist kein Freund (Carol)
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: P1, friendId: carol.id })).status, 404);
  // Ungültige Eingaben
  for (const body of [{}, { playlistId: P1 }, { friendId: bob.id }, { playlistId: 'x', friendId: bob.id }, { playlistId: P1, friendId: 7 }]) {
    assert.equal((await s.post('alice', '/v1/shares', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(posts(), 0);
  // Schlägt Jellyfin fehl, bleibt nichts zurück
  mock.state.playlists.get(P1).shares.delete(bob.id);
  mock.state.failPost = true;
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).status, 502);
  mock.state.failPost = false;
  assert.deepEqual((await s.get('alice', '/v1/shares')).body, { outgoing: [], incoming: [] });
});

test('Playlist im Chat: nur eigene Freigabe an genau diesen Freund; Zurückziehen macht sie inaktiv', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'carol');
  const share = (await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).body.share;
  // Alice schickt die Freigabe an Bob
  const sent = await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'playlist', shareId: share.id });
  assert.equal(sent.status, 200);
  assert.deepEqual([sent.body.message.type, sent.body.message.playlist], ['playlist', { id: P1, name: 'Alices Liste', active: true }]);
  // Nicht an Carol, nicht von Bob, nicht mit erfundener Kennung
  assert.equal((await s.post('alice', `/v1/threads/${carol.id}/messages`, { type: 'playlist', shareId: share.id })).status, 404);
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'playlist', shareId: share.id })).status, 404);
  assert.equal((await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'playlist', shareId: 'a'.repeat(32) })).status, 404);

  const seen = (await s.get('bob', `/v1/threads/${alice.id}/messages`)).body.messages;
  assert.equal(seen[0].playlist.active, true);
  assert.equal(seen[0].shareId, share.id);

  // Nur der Eigentümer zieht zurück
  assert.equal((await s.del('bob', `/v1/shares/${share.id}`)).status, 404);
  assert.equal((await s.del('carol', `/v1/shares/${share.id}`)).status, 404);
  assert.equal(access(P1, bob), false);
  const removed = await s.del('alice', `/v1/shares/${share.id}`);
  assert.deepEqual(removed.body, { ok: true });
  assert.equal(access(P1, bob), undefined, 'Zugriff in Jellyfin entzogen');
  assert.equal(mock.calls(/^DELETE \/Playlists\//).at(-1).who, 'Alice', 'mit dem Zugang des Eigentümers');
  assert.deepEqual((await s.get('bob', '/v1/shares')).body.incoming, []);
  const after = (await s.get('bob', `/v1/threads/${alice.id}/messages`)).body.messages;
  assert.equal(after[0].playlist.active, false);
  assert.equal(after[0].playlist.name, 'Alices Liste');
  assert.equal(s.readJson('shares.json').shares[share.id], undefined);
});

test('Freundschaft beenden: eigene Playlists sofort mit dem Token des Aufrufers, fremde sobald der Eigentümer sich meldet', async () => {
  const s = await fresh();
  await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  await s.post('bob', '/v1/shares', { playlistId: P2, friendId: alice.id });
  assert.equal(access(P1, bob), false);
  assert.equal(access(P2, alice), false);
  const deletes = mock.calls(/^DELETE \/Playlists\//).length;

  assert.equal((await s.del('bob', `/v1/friends/${alice.id}`)).status, 200);
  assert.equal(access(P2, alice), undefined, 'Bobs eigene Playlist sofort entzogen');
  const made = mock.calls(/^DELETE \/Playlists\//).slice(deletes);
  assert.deepEqual(made.map((c) => [c.who, c.path]), [['Bob', `/Playlists/${P2}/Users/${alice.id}`], ['apikey', `/Playlists/${P1}/Users/${bob.id}`]]);
  assert.equal(access(P1, bob), false, 'der API-Schlüssel wird abgelehnt (403), die Freigabe bleibt ausstehend');
  assert.equal(Object.values(s.readJson('shares.json').shares).length, 1);
  assert.deepEqual((await s.get('bob', '/v1/shares')).body.incoming, [], 'für den Empfänger nirgends aktiv');

  // Alice meldet sich irgendwie: ihr ausstehender Entzug läuft mit ihrem Token im Hintergrund
  await s.get('alice', '/v1/unread');
  await waitFor(() => !(access(P1, bob) !== undefined), 'Endzustand');
  assert.equal(access(P1, bob), undefined);
  assert.equal(mock.calls(/^DELETE \/Playlists\//).at(-1).who, 'Alice');
  await emptied(s);
  assert.deepEqual((await s.get('alice', '/v1/shares')).body, { outgoing: [], incoming: [] });
});

test('Blockieren entzieht ebenfalls, andere Freigaben bleiben unberührt', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'carol');
  await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  await s.post('alice', '/v1/shares', { playlistId: P1, friendId: carol.id });
  assert.equal((await s.put('alice', `/v1/blocks/${bob.id}`)).status, 200);
  assert.equal(access(P1, bob), undefined, 'Bob verliert den Zugriff');
  assert.equal(access(P1, carol), false, 'Carol behält ihn');
  assert.deepEqual((await s.get('alice', '/v1/shares')).body.outgoing.map((x) => x.friendId), [carol.id]);
  assert.equal(mock.calls(/^DELETE \/Playlists\//).at(-1).who, 'Alice', 'mit dem Token des Eigentümers');
});

test('Freund blockiert den Eigentümer: Jellyfin lehnt den API-Schlüssel ab, der Entzug läuft bei der nächsten Anfrage des Eigentümers', async () => {
  const s = await fresh();
  const share = (await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).body.share;
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'playlist', shareId: share.id });
  assert.equal((await s.put('bob', `/v1/blocks/${alice.id}`)).status, 200);
  assert.equal(access(P1, bob), false, 'Bob hat in Jellyfin noch Zugriff');
  const key = mock.calls(/^DELETE \/Playlists\//).at(-1);
  assert.equal(key.who, 'apikey', 'der Versuch mit dem API-Schlüssel bleibt als zusätzlicher Weg');
  assert.equal(Object.values(s.readJson('shares.json').shares)[0].revokePending, true);

  // Der Eigentümer macht eine beliebige Anfrage, selbst eine alte Route; sie wird nicht verzögert
  mock.state.deleteDelay = 500;
  const start = Date.now();
  assert.equal((await s.get('alice', '/devices')).status, 200);
  assert.equal(Date.now() - start < 400, true, 'die Anfrage wartet nicht auf den Entzug');
  mock.state.deleteDelay = 0;
  await waitFor(() => !(access(P1, bob) !== undefined), 'Endzustand');
  assert.equal(access(P1, bob), undefined, 'der Zugriff ist weg');
  await emptied(s);
});

test('Nachholen beim Eigentümer: höchstens einmal je Minute, Fehler lassen die Anfrage nicht scheitern, Token wird nicht gespeichert', async () => {
  const s = await fresh();
  await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  await s.put('bob', `/v1/blocks/${alice.id}`);
  mock.state.failDelete = true;
  const aliceDeletes = () => mock.calls(/^DELETE \/Playlists\//).filter((c) => c.who === 'Alice').length;
  const before = aliceDeletes();
  for (let i = 0; i < 4; i++) assert.equal((await s.get('alice', '/v1/me')).status, 200, 'trotz Fehler beim Entzug');
  await pause(200);
  assert.equal(aliceDeletes() - before, 1, 'nur ein Versuch innerhalb der Minute');
  assert.equal(access(P1, bob), false);
  // Der Token steht in keiner Datei des Dienstes
  const text = JSON.stringify([s.readJson('shares.json'), s.readJson('social.json')]);
  assert.equal(text.includes(alice.token), false);
  // Bob (nicht Eigentümer) löst den Entzug nie aus
  await s.get('bob', '/v1/me');
  await pause(100);
  assert.equal(aliceDeletes() - before, 1);

  // Nach Ablauf der Minute (hier kurz eingestellt) wird es erneut versucht und gelingt
  const quick = await start({ env: { SWEEP_MS: '200' } });
  await befriend(quick, 'alice', 'bob');
  mock.state.failDelete = false;
  await quick.post('alice', '/v1/shares', { playlistId: P2 === P1 ? P3 : P1, friendId: bob.id }).catch(() => {});
  mock.state.playlists.get(P1).shares.delete(bob.id);
  const made = await quick.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  assert.equal(made.status, 201);
  mock.state.failDelete = true;
  await quick.put('bob', `/v1/blocks/${alice.id}`);
  await quick.get('alice', '/v1/me'); // schlägt fehl
  assert.equal(access(P1, bob), false);
  mock.state.failDelete = false;
  await pause(300);
  await quick.get('alice', '/v1/me');
  await waitFor(() => !(access(P1, bob) !== undefined), 'Endzustand');
  assert.equal(access(P1, bob), undefined);
});

test('Chat-Karte einer ausstehenden Freigabe ist für den Empfänger nie aktiv', async () => {
  const s = await fresh();
  const share = (await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).body.share;
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'playlist', shareId: share.id });
  mock.state.failDelete = true;
  assert.equal((await s.del('alice', `/v1/shares/${share.id}`)).body.revokePending, true);
  const card = (await s.get('bob', `/v1/threads/${alice.id}/messages`)).body.messages[0];
  assert.equal(card.playlist.active, false);
  assert.equal('id' in card.playlist, false, 'keine Playlist-Kennung mehr für den Empfänger');
  assert.deepEqual((await s.get('bob', '/v1/shares')).body.incoming, []);
});

test('der API-Schlüssel bleibt ein zusätzlicher Weg, wenn Jellyfin ihn annimmt', async () => {
  mock.state.apiKeyCanRevoke = true;
  const s = await fresh();
  await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  await s.put('bob', `/v1/blocks/${alice.id}`);
  assert.equal(access(P1, bob), undefined, 'sofort entzogen, ohne dass Alice sich melden muss');
  assert.deepEqual(s.readJson('shares.json').shares, {});
});

test('revokePending: schlägt der Entzug fehl, bleibt der Eintrag und wird später wiederholt', async () => {
  mock.state.apiKeyCanRevoke = true; // der stündliche Versuch läuft mit dem API-Schlüssel
  const s = await start({ env: { REVOKE_RETRY_MS: '250' } });
  await befriend(s, 'alice', 'bob');
  await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  mock.state.failDelete = true;
  assert.equal((await s.put('alice', `/v1/blocks/${bob.id}`)).status, 200, 'Blockieren gelingt trotzdem');
  assert.equal(access(P1, bob), false, 'in Jellyfin noch vorhanden');
  const [pending] = Object.values(s.readJson('shares.json').shares);
  assert.equal(pending.revokePending, true);
  // Für Bob und die App ist sie sofort weg
  assert.deepEqual((await s.get('bob', '/v1/shares')).body.incoming, []);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body.friends, []);

  await pause(700); // mehrere Versuche, alle scheitern
  assert.equal(Object.keys(s.readJson('shares.json').shares).length, 1, 'bleibt stehen, solange Jellyfin ablehnt');
  assert.equal(mock.calls(/^DELETE \/Playlists\//).filter((c) => c.who === 'apikey').length >= 3, true, 'wurde wiederholt');
  assert.match(s.logs.join(''), /noch nicht entzogen/);

  mock.state.failDelete = false;
  await pause(700);
  assert.equal(access(P1, bob), undefined, 'jetzt entzogen');
  await emptied(s);
});

test('revokePending: Wiederholung beim Start', async () => {
  mock.state.apiKeyCanRevoke = true;
  const s = await start();
  await befriend(s, 'alice', 'bob');
  await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  mock.state.failDelete = true;
  await s.del('alice', `/v1/friends/${bob.id}`);
  assert.equal(access(P1, bob), false);
  await s.stop();
  assert.equal(Object.values(JSON.parse(JSON.stringify(s.readJson('shares.json').shares)))[0].revokePending, true);

  mock.state.failDelete = false;
  const again = await start({ dir: s.dir });
  await waitFor(() => !(access(P1, bob) !== undefined), 'Endzustand');
  assert.equal(access(P1, bob), undefined, 'der Neustart hat den Entzug nachgeholt');
  await emptied(again);
});

test('revokePending: Eigentümer-Entzug schlägt fehl, Freigabe ist für den Freund trotzdem zu', async () => {
  const s = await fresh();
  const share = (await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).body.share;
  mock.state.failDelete = true;
  const res = await s.del('alice', `/v1/shares/${share.id}`);
  assert.deepEqual([res.status, res.body.revokePending], [200, true]);
  assert.deepEqual((await s.get('bob', '/v1/shares')).body.incoming, []);
  // Jede Anfrage des Eigentümers stößt im Hintergrund einen Nachhol-Versuch an (sweepOwner). Er muss bei Jellyfin
  // angekommen sein, solange failDelete noch gilt; sonst kann er nach dem Umschalten gelingen und die Freigabe löschen.
  const aliceDeletes = () => mock.calls(/^DELETE \/Playlists\//).filter((c) => c.who === 'Alice').length;
  const beforeSweep = aliceDeletes();
  assert.equal((await s.get('alice', '/v1/shares')).body.outgoing[0].revokePending, true);
  await waitFor(() => aliceDeletes() > beforeSweep, 'Nachhol-Versuch des Eigentümers bei Jellyfin');
  // Eine ausstehende Freigabe lässt sich nicht im Chat verschicken
  assert.equal((await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'playlist', shareId: share.id })).status, 404);
  // Erneut freigeben stellt sie wieder her
  mock.state.failDelete = false;
  const again = await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id });
  assert.deepEqual([again.status, again.body.share.id, again.body.share.revokePending], [201, share.id, undefined]);
  assert.equal(s.readJson('shares.json').shares[share.id].revokePending, undefined);
});

test('Gemeinsame Playlist: Mitwirkende dürfen bearbeiten, Rollen, Beteiligte und beigetragene Titel', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'carol');
  const res = await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id, canEdit: true });
  assert.equal(res.status, 201);
  assert.equal(res.body.share.canEdit, true);
  assert.equal(access(P1, bob), true, 'Bob darf bearbeiten');
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id, canEdit: 'ja' })).status, 400);

  // Beteiligte: Alice sieht die Freigabe-Kennung, Bob nicht, Carol (nicht geteilt) gar nichts
  const mine = (await s.get('alice', `/v1/playlists/${P1}/members`)).body;
  assert.deepEqual([mine.owner.id, mine.owner.me, mine.members.length], [alice.id, true, 1]);
  assert.deepEqual([mine.members[0].id, mine.members[0].canEdit, mine.members[0].shareId], [bob.id, true, res.body.share.id]);
  const theirs = (await s.get('bob', `/v1/playlists/${P1}/members`)).body;
  assert.equal(theirs.owner.me, false);
  assert.equal('shareId' in theirs.members[0], false);
  assert.equal((await s.get('carol', `/v1/playlists/${P1}/members`)).status, 404);

  // Bob meldet drei hinzugefügte Titel; ungültige Zahlen und Nicht-Mitwirkende zählen nicht
  assert.equal((await s.post('bob', `/v1/playlists/${P1}/added`, { count: 3 })).body.counted, true);
  assert.equal((await s.post('bob', `/v1/playlists/${P1}/added`, { count: 0 })).status, 400);
  assert.equal((await s.post('carol', `/v1/playlists/${P1}/added`, { count: 2 })).body.counted, false);
  assert.equal((await s.get('alice', `/v1/playlists/${P1}/members`)).body.members[0].added, 3);

  // Nur noch mithören: Jellyfin-Recht zurück auf Lesen; nur der Eigentümer darf das
  assert.equal((await s.put('bob', `/v1/shares/${res.body.share.id}`, { canEdit: true })).status, 404);
  const down = await s.put('alice', `/v1/shares/${res.body.share.id}`, { canEdit: false });
  assert.deepEqual([down.status, down.body.share.canEdit], [200, false]);
  assert.equal(access(P1, bob), false);
  assert.equal((await s.post('bob', `/v1/playlists/${P1}/added`, { count: 1 })).body.counted, false);

  // Erneutes Teilen mit canEdit stuft wieder hoch, ohne neue Freigabe
  const up = await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id, canEdit: true });
  assert.deepEqual([up.status, up.body.share.id, up.body.share.canEdit], [200, res.body.share.id, true]);
  assert.equal(access(P1, bob), true);
});

test('Wer hat was wann hinzugefügt: Eigentümer und Mitwirkende melden, Mithörende lesen nur, Fremde sehen nichts', async () => {
  const s = await fresh();
  const [a, b, c] = ['a', 'b', 'c'].map((x) => x.repeat(32));
  const url = `/v1/playlists/${P1}/entries`;
  const began = Date.now();

  // Nie geteilt: nur der Eigentümer, und ihm gehört alles
  assert.equal((await s.post('alice', url, { ids: [a] })).body.counted, true);
  let seen = (await s.get('alice', url)).body;
  assert.deepEqual([seen.owner.id, seen.solo, seen.entries[a][1]], [alice.id, true, alice.id]);
  assert.ok(seen.entries[a][0] >= began && seen.entries[a][0] <= Date.now());
  for (const who of ['bob', 'carol']) {
    assert.equal((await s.get(who, url)).status, 404);
    assert.equal((await s.post(who, url, { ids: [b] })).status, 404);
  }

  // Nur mithören: lesen ja, melden zählt nicht
  const share = (await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).body.share;
  assert.equal((await s.post('bob', url, { ids: [b] })).body.counted, false);
  seen = (await s.get('bob', url)).body;
  assert.deepEqual([seen.solo, Object.keys(seen.entries)], [true, [a]]);

  // Mitwirkend: Bobs Titel trägt seinen Namen, danach ist Unvermerktes nicht mehr sicher Alices
  await s.put('alice', `/v1/shares/${share.id}`, { canEdit: true });
  assert.equal((await s.get('alice', url)).body.solo, false);
  assert.equal((await s.post('bob', url, { ids: [b, c] })).body.counted, true);
  await s.put('alice', `/v1/shares/${share.id}`, { canEdit: false });
  seen = (await s.get('alice', url)).body;
  assert.deepEqual([seen.solo, seen.entries[a][1], seen.entries[b][1], seen.people[bob.id]], [false, alice.id, bob.id, bob.name]);

  // Unsinn wird abgelehnt
  for (const ids of [undefined, [], ['x'], ['__proto__'], Array(201).fill(a)]) assert.equal((await s.post('alice', url, { ids })).status, 400);
});
