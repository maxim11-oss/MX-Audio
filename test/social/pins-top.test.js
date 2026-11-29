import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, befriend, assertNoPlayback, waitFor, USERS, TRACKS, PLAYLISTS } from './helpers.js';

// Angeheftete Playlists öffnen sich für Freunde (Lesezugriff), und /profiles/{id}/top zeigt Top-Künstler und Top-Songs.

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
  mock.state.log.length = 0;
  Object.assign(mock.state, { failPost: false, failDelete: false, apiKeyCanRevoke: false, top: {} });
  mock.state.playlists.clear();
  mock.addPlaylist(P1, alice, 'Alices Liste');
  mock.addPlaylist(P2, bob, 'Bobs Liste');
  mock.addPlaylist(P3, alice, 'Alices zweite Liste');
});
const fresh = async () => {
  const service = await startService(mock);
  services.push(service);
  return service;
};
const friends = async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  return s;
};
const access = (id, user) => mock.state.playlists.get(id).shares.get(user.id); // undefined, false (lesen) oder true (bearbeiten)
const pin = (s, who, ...lists) => s.put(who, '/v1/me', { pinnedPlaylistIds: lists });
const never = () => assert.equal(mock.state.log.some((c) => c.body?.CanEdit === true), false, 'nie Bearbeiten');

test('Anheften: alle Freunde bekommen Lesezugriff, Nicht-Freunde nicht, nie Bearbeiten', async () => {
  const s = await friends();
  assert.equal((await pin(s, 'alice', P1)).status, 200);
  assert.equal(access(P1, bob), false, 'Bob liest');
  assert.equal(access(P1, carol), undefined, 'Carol ist kein Freund');
  assert.equal(access(P3, bob), undefined, 'nicht Angeheftetes bleibt privat');
  const posts = mock.calls(/^POST \/Playlists\//).filter((c) => c.path.endsWith(P1));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].who, 'Alice', 'mit dem Zugang des Eigentümers');
  assert.deepEqual(posts[0].body, { Users: [{ UserId: bob.id, CanEdit: false }] });
  never();
  // Noch einmal speichern ändert nichts mehr
  await pin(s, 'alice', P1);
  assert.equal(mock.calls(/^POST \/Playlists\//).filter((c) => c.path.endsWith(P1)).length, 1);
});

test('Abheften: der Zugriff wird entzogen, von Hand gesetzte Rechte anderer bleiben', async () => {
  const s = await friends();
  mock.state.playlists.get(P1).shares.set(carol.id, true);
  await pin(s, 'alice', P1);
  assert.equal(access(P1, bob), false);
  assert.equal(access(P1, carol), true, 'Carol bleibt Bearbeiterin');
  await pin(s, 'alice');
  assert.equal(access(P1, bob), undefined, 'Bob hat keinen Zugriff mehr');
  assert.equal(access(P1, carol), true);
  assert.equal((await s.get('alice', '/v1/me')).body.pinnedPlaylistIds.length, 0);
});

test('Von Hand in Jellyfin gesetzte Rechte des Freundes werden weder herabgestuft noch beim Abheften entzogen', async () => {
  const s = await friends();
  mock.state.playlists.get(P1).shares.set(bob.id, true);
  await pin(s, 'alice', P1);
  assert.equal(access(P1, bob), true);
  await pin(s, 'alice');
  assert.equal(access(P1, bob), true);
  assert.equal(mock.calls(/^POST \/Playlists\//).length, 0, 'es gab nichts zu schreiben');
});

test('Ausdrücklich geteilt und angeheftet: der Zugriff bleibt, bis beides endet', async () => {
  const s = await friends();
  // Erst geteilt, dann angeheftet und wieder abgeheftet
  assert.equal((await s.post('alice', '/v1/shares', { playlistId: P1, friendId: bob.id })).status, 201);
  await pin(s, 'alice', P1);
  await pin(s, 'alice');
  assert.equal(access(P1, bob), false, 'die Freigabe trägt den Zugriff weiter');
  const share = (await s.get('alice', '/v1/shares')).body.outgoing[0];
  // Freigabe aufheben, solange es nicht angeheftet ist: weg
  assert.equal((await s.del('alice', `/v1/shares/${share.id}`)).status, 200);
  assert.equal(access(P1, bob), undefined);

  // Erst angeheftet, dann geteilt (kein 409), dann abgeheftet: bleibt
  await pin(s, 'alice', P3);
  assert.equal(access(P3, bob), false);
  const second = await s.post('alice', '/v1/shares', { playlistId: P3, friendId: bob.id });
  assert.equal(second.status, 201, 'Zugriff durch das Profil ist kein Konflikt');
  await pin(s, 'alice');
  assert.equal(access(P3, bob), false, 'die Freigabe hält ihn');
  // Und umgekehrt: Freigabe aufheben, solange angeheftet, lässt ihn bestehen
  await pin(s, 'alice', P3);
  assert.equal((await s.del('alice', `/v1/shares/${second.body.share.id}`)).status, 200);
  assert.equal(access(P3, bob), false, 'das Profil hält ihn');
  assert.deepEqual((await s.get('alice', '/v1/shares')).body.outgoing, []);
  await pin(s, 'alice');
  assert.equal(access(P3, bob), undefined, 'jetzt hält ihn nichts mehr');
  never();
});

test('Neue Freundschaft: der neue Freund bekommt die angehefteten Playlists', async () => {
  const s = await fresh();
  await pin(s, 'alice', P1);
  assert.equal(access(P1, bob), undefined);
  // Alice nimmt die Anfrage an: sofort
  await s.post('bob', '/v1/friends/requests', { userId: alice.id });
  await s.post('alice', `/v1/friends/requests/${bob.id}/accept`);
  assert.equal(access(P1, bob), false);

  // Bob heftet an, Alice fragt an, Bob nimmt an: Bobs Liste öffnet sich für Alice
  await pin(s, 'bob', P2);
  await s.del('alice', `/v1/friends/${bob.id}`);
  assert.equal(access(P1, bob), undefined, 'Alice hat ihre Playlist wieder geschlossen');
  await s.post('alice', '/v1/friends/requests', { userId: bob.id });
  await s.post('bob', `/v1/friends/requests/${alice.id}/accept`);
  assert.equal(access(P2, alice), false, 'Bob war der Annehmende und hat seinen Zugang');
  // Alices Liste folgt, sobald Alice sich meldet (der Dienst hat ihren Zugang bei Bobs Annahme nicht)
  assert.equal(access(P1, bob), undefined);
  await s.get('alice', '/v1/friends');
  await waitFor(() => access(P1, bob) === false, 'Alices Playlist für Bob');
});

test('Freund entfernen: der Zugriff geht weg, auch wenn der andere entfernt', async () => {
  const s = await friends();
  await pin(s, 'alice', P1);
  await pin(s, 'bob', P2);
  assert.deepEqual([access(P1, bob), access(P2, alice)], [false, false]);
  // Alice entfernt: ihre eigene Playlist sofort, Bobs mit dem API-Schlüssel, den Jellyfin ablehnt
  assert.equal((await s.del('alice', `/v1/friends/${bob.id}`)).status, 200);
  assert.equal(access(P1, bob), undefined);
  assert.equal(access(P2, alice), false, 'Bobs Playlist: Jellyfin lässt den API-Schlüssel nicht ändern');
  // Sobald Bob sich meldet, zieht der Dienst es mit seinem Zugang nach
  await s.get('bob', '/v1/friends');
  await waitFor(() => access(P2, alice) === undefined, 'Bobs Playlist für Alice geschlossen');
});

test('Blockieren: der Zugriff geht weg; mit erlaubtem API-Schlüssel sofort', async () => {
  const s = await friends();
  mock.state.apiKeyCanRevoke = true;
  await pin(s, 'alice', P1);
  await pin(s, 'bob', P2);
  assert.equal((await s.put('alice', `/v1/blocks/${bob.id}`)).status, 200);
  assert.equal(access(P1, bob), undefined);
  assert.equal(access(P2, alice), undefined);
  // Wird die Sperre aufgehoben, ist man noch kein Freund: kein Zugriff
  await s.del('alice', `/v1/blocks/${bob.id}`);
  assert.equal(access(P1, bob), undefined);
});

test('Nur eigene Playlists werden geöffnet', async () => {
  const s = await friends();
  // Bobs Playlist (Alice liest sie, wenn sie ihr geteilt ist) und eine unbekannte
  mock.state.playlists.get(P2).shares.set(alice.id, true);
  const unknown = 'f'.repeat(32);
  const res = await pin(s, 'alice', P2, unknown);
  assert.equal(res.status, 200, 'das Profil wird trotzdem gespeichert');
  assert.deepEqual(res.body.pinnedPlaylistIds, [P2, unknown]);
  assert.equal(mock.calls(/^POST \/Playlists\//).length, 0, 'Alice darf bei fremden Playlists nichts schreiben');
  assert.equal(access(P2, bob), undefined);
  assert.equal(access(P2, alice), true, 'Rechte des Eigentümers unverändert');
});

test('Fehler von Jellyfin verhindern das Speichern nicht und werden beim nächsten Mal wiederholt', async () => {
  const s = await friends();
  mock.state.failPost = true;
  const res = await pin(s, 'alice', P1, P3);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.pinnedPlaylistIds, [P1, P3]);
  assert.equal(access(P1, bob), undefined);
  assert.match(s.logs.join(), /Angeheftete Playlist .* konnte in Jellyfin nicht abgeglichen werden/);
  // Jellyfin geht wieder: schon die nächste Anfrage des Eigentümers holt es nach
  mock.state.failPost = false;
  await s.get('alice', '/v1/me');
  await waitFor(() => access(P1, bob) === false && access(P3, bob) === false, 'Nachholen');

  // Oder beim nächsten Speichern
  mock.state.playlists.get(P1).shares.delete(bob.id);
  await pin(s, 'alice', P1, P3);
  assert.equal(access(P1, bob), false);
});

test('Fehler beim Entziehen bleibt vermerkt und wird nachgeholt', async () => {
  const s = await friends();
  await pin(s, 'alice', P1);
  mock.state.failPost = true;
  assert.equal((await pin(s, 'alice')).status, 200);
  assert.equal(access(P1, bob), false, 'noch nicht entzogen');
  mock.state.failPost = false;
  await s.get('alice', '/v1/me');
  await waitFor(() => access(P1, bob) === undefined, 'Entzug nachgeholt');
});

test('Profil: showTop ist Standard an, nur boolesch, und kommt auch für Freunde', async () => {
  const s = await friends();
  assert.equal((await s.get('alice', '/v1/me')).body.showTop, true);
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}`)).body.showTop, true);
  assert.equal((await s.put('bob', '/v1/me', { showTop: 'ja' })).status, 400);
  assert.equal((await s.put('bob', '/v1/me', { showTop: false })).body.showTop, false);
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}`)).body.showTop, false);
});

test('/top: Top-Künstler und Top-Songs der letzten 30 Tage für Freunde, nur mit Freundschaft und showTop', async () => {
  const s = await friends();
  mock.state.top[bob.id] = [[TRACKS.one.id, 5, 900], [TRACKS.two.id, 3, 500]];
  const top = (await s.get('alice', `/v1/profiles/${bob.id}/top`)).body;
  assert.equal(top.visible, true);
  assert.equal(top.days, 30);
  assert.deepEqual(top.tracks.map((t) => [t.id, t.name, t.artist]), [[TRACKS.one.id, 'Erster Song', 'Band A'], [TRACKS.two.id, 'Zweiter Song', 'Band B']]);
  assert.deepEqual(Object.keys(top.tracks[0]).sort(), ['albumId', 'artist', 'hasImage', 'id', 'name', 'plays']);
  assert.deepEqual(top.tracks.map((t) => t.plays), [5, 3], 'Wiedergaben dieses Monats pro Song');
  assert.equal(top.artists.length, 1, 'im Test gehören beide Titel demselben Künstler');
  assert.deepEqual(Object.keys(top.artists[0]).sort(), ['hasImage', 'id', 'name', 'plays'], 'nur die Wiedergaben, nichts Weiteres');
  assert.equal(top.artists[0].plays, 8, 'die Wiedergaben aller Titel des Künstlers');
  assert.equal(mock.calls(/user_usage_stats/).some((c) => /datetime\('now', 'localtime', 'start of day', '-29 days'\)/.test(c.body.CustomQueryString)), true, '30 Tage');

  // Ohne Freundschaft: 404 wie beim Verlauf
  assert.equal((await s.get('carol', `/v1/profiles/${bob.id}/top`)).status, 404);
  assert.equal((await s.get('alice', `/v1/profiles/${carol.id}/top`)).status, 404);
  assert.equal((await s.get('alice', '/v1/profiles/nicht-gültig/top')).status, 404);

  // showTop aus: für Freunde zu, für das Konto selbst weiter sichtbar
  await s.put('bob', '/v1/me', { showTop: false });
  assert.deepEqual((await s.get('alice', `/v1/profiles/${bob.id}/top`)).body, { visible: false, days: 30, artists: [], tracks: [] });
  assert.equal((await s.get('bob', `/v1/profiles/${bob.id}/top`)).body.visible, true);
  assert.equal((await s.get('bob', `/v1/profiles/${bob.id}/top`)).body.tracks.length, 2);

  // Wer seine Hördaten gar nicht teilt, zeigt auch das nicht
  await s.put('bob', '/v1/me', { showTop: true });
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/top`)).body.visible, true);
  await s.put('bob', '/sharing', { share: false });
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/top`)).body.visible, false);

  // Nach dem Entfernen der Freundschaft wieder 404
  await s.del('alice', `/v1/friends/${bob.id}`);
  assert.equal((await s.get('alice', `/v1/profiles/${bob.id}/top`)).status, 404);
});

test('/top: ohne gehörte Titel leere Listen, kein Fehler', async () => {
  const s = await friends();
  const top = (await s.get('alice', `/v1/profiles/${bob.id}/top`)).body;
  assert.deepEqual([top.visible, top.artists, top.tracks], [true, [], []]);
});
