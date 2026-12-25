import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock, startService, dispose, assertNoPlayback, USERS, TRACKS } from './helpers.js';

const { alice, bob, carol } = USERS;
let mock;
let s;
before(async () => {
  mock = await startMock();
  s = await startService(mock);
  mock.state.last = [
    [alice.id, TRACKS.one.id, 120],
    [bob.id, TRACKS.two.id, 300],
  ];
  mock.state.sessions = [{ UserId: bob.id, NowPlayingItem: { Id: TRACKS.two.id, Type: 'Audio' }, PlayState: { IsPaused: false } }];
});
after(async () => {
  await dispose(s);
  assertNoPlayback(mock, assert);
  assert.equal(mock.calls(/lidarr/i).length, 0, 'keine Lidarr-Anfragen');
  await mock.close();
});

test('/health meldet Version 6 und social, die alten Felder bleiben', async () => {
  const res = await s.get(null, '/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { service: 'musikapp-social', version: 6, lidarr: false, lastfm: true, devices: true, handoff: true, social: true, pins: true, library: true, folders: true, jam: true, recap: true, live: true, names: true });
  // Auch mit der Vorsilbe des Reverse Proxys
  assert.equal((await s.get(null, '/musikapp-social/health')).body.version, 6);
});

test('/compare: Antwortform unverändert, serverweit für alle Konten', async () => {
  const res = await s.get('alice', '/compare?range=30');
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body), ['range', 'days', 'users', 'group', 'sharing']);
  assert.deepEqual([res.body.range, res.body.days, res.body.sharing], ['30', 30, true]);
  const names = res.body.users.map((u) => u.name).sort();
  assert.deepEqual(names, ['Alice', 'Bob'], 'ohne Freundschaft, für alle Konten mit Hörverlauf');
  const entry = res.body.users.find((u) => u.id === bob.id);
  assert.deepEqual(Object.keys(entry), ['id', 'name', 'me', 'plays', 'seconds', 'tracks', 'activeDays', 'topArtists', 'topTrack', 'now', 'match', 'shared']);
  assert.equal(entry.now.item.name, 'Zweiter Song');
  assert.equal(entry.now.playing, true);
  assert.equal(res.body.users.find((u) => u.id === alice.id).me, true);
  // Seit 8.12. dazu die Summen und Listen für die gemeinsame Statistik; die alten Felder bleiben vorn
  assert.deepEqual(Object.keys(res.body.group), ['tracks', 'plays', 'seconds', 'top', 'artists', 'albums']);
  const users = res.body.users;
  assert.equal(res.body.group.plays, users.reduce((n, u) => n + u.plays, 0), 'Wiedergaben aller Konten zusammen');
  assert.equal(res.body.group.seconds, users.reduce((n, u) => n + u.seconds, 0));
  for (const album of res.body.group.albums) {
    assert.deepEqual(Object.keys(album).sort(), ['artist', 'hasImage', 'id', 'listeners', 'name', 'plays', 'seconds']);
    assert.equal(album.listeners.reduce((n, l) => n + l.plays, 0), album.plays, 'Beiträge ergeben die Summe');
  }
  // Seit 25.12. mit Hörzeit; hier kennt die Attrappe keine Sekunden, dann steht dort 0
  assert.ok([...res.body.group.artists, ...res.body.group.albums].every((entry) => entry.seconds === 0));
  for (const artist of res.body.group.artists) assert.equal(artist.listeners.reduce((n, l) => n + l.plays, 0), artist.plays);
  // Auch ein Konto ohne Freunde und ohne Profil sieht den Vergleich
  assert.equal((await s.get('carol', '/compare')).status, 200);
});

test('/compare: Künstler und Alben bringen die Hörzeit aller Konten zusammen', async () => {
  const before = mock.state.perItem;
  const track = '9'.repeat(32);
  mock.addTrack({ id: track, name: 'Lied', artist: 'Band', artistId: 'e'.repeat(32), album: 'Platte', albumId: 'c'.repeat(32) });
  mock.state.perItem = [[alice.id, track, 5, 900], [bob.id, track, 3, 500]];
  try {
    const { group } = (await s.get('alice', '/compare?range=90')).body;
    assert.deepEqual(group.artists.map((a) => [a.plays, a.seconds]), [[8, 1400]]);
    assert.deepEqual(group.albums.map((a) => [a.plays, a.seconds]), [[8, 1400]]);
  } finally {
    mock.state.perItem = before;
  }
});

test('/compare: wer showNow=false hat, bekommt dort kein now-Feld', async () => {
  const before = (await s.get('carol', '/compare')).body.users.find((u) => u.id === bob.id);
  assert.equal('now' in before, true);
  assert.equal((await s.put('bob', '/v1/me', { showNow: false })).status, 200);
  const hidden = (await s.get('carol', '/compare')).body.users.find((u) => u.id === bob.id);
  assert.equal('now' in hidden, false);
  // Alles andere bleibt gleich
  assert.deepEqual(Object.keys(hidden), Object.keys(before).filter((key) => key !== 'now'));
  assert.deepEqual({ ...before, now: undefined }, { ...hidden, now: undefined });
  // Alices Eintrag hat sein now weiter
  assert.equal('now' in (await s.get('carol', '/compare')).body.users.find((u) => u.id === alice.id), true);
  await s.put('bob', '/v1/me', { showNow: true });
  assert.equal('now' in (await s.get('carol', '/compare')).body.users.find((u) => u.id === bob.id), true);
});

test('/sharing und /stats verhalten sich wie vorher', async () => {
  assert.deepEqual((await s.put('bob', '/sharing', { share: false })).body, { sharing: false });
  assert.deepEqual((await s.get('alice', '/compare')).body.users.map((u) => u.name), ['Alice']);
  assert.equal((await s.get('bob', '/compare')).body.sharing, false);
  assert.equal((await s.put('bob', '/sharing', { share: 'nein' })).status, 400);
  assert.deepEqual((await s.put('bob', '/sharing', { share: true })).body, { sharing: true });
  const own = await s.get('alice', '/stats?range=7');
  assert.equal(own.status, 200);
  assert.equal(own.body.range, '7');
});

test('/devices: melden, auflisten, steuern wie vorher', async () => {
  const id = 'handy-0000001';
  assert.deepEqual((await s.get('alice', '/devices')).body, { devices: [] });
  assert.equal((await s.put('alice', `/devices/${id}`, { name: 'Handy', kind: 'phone', state: { track: null, playing: false, position: 0, duration: 0, volume: 0.5 } })).status, 200);
  const list = (await s.get('alice', '/devices')).body.devices;
  assert.deepEqual(list.map((d) => [d.id, d.name, d.kind]), [[id, 'Handy', 'phone']]);
  assert.deepEqual((await s.get('alice', `/devices?self=${id}`)).body, { devices: [] });
  assert.deepEqual((await s.get('bob', '/devices')).body, { devices: [] }, 'nur das eigene Konto');
  assert.equal((await s.post('alice', `/devices/${id}/cmd`, { name: 'pause' })).status, 200);
  // Seit der Quittung trägt jeder Befehl eine Nummer (seq); ältere Apps lesen nur name und arg
  const [command] = (await s.get('alice', `/devices/${id}/wait`)).body.commands;
  assert.deepEqual({ name: command.name, arg: command.arg }, { name: 'pause', arg: null });
  assert.ok(Number.isSafeInteger(command.seq));
  assert.equal((await s.post('alice', `/devices/${id}/cmd`, { name: 'quatsch' })).status, 400);
  assert.equal((await s.get('alice', '/devices/x/wait')).status, 400);
  assert.equal((await s.get('alice', '/devices/nichtda-1234/wait')).status, 404);
  assert.equal((await s.put('alice', `/devices/${id}`, { leave: true })).status, 200);
});

test('/lastfm-account: ablegen, lesen, löschen, nur das eigene Konto', async () => {
  assert.equal((await s.get('alice', '/lastfm-account')).status, 404);
  const key = 'ab'.repeat(16);
  assert.deepEqual((await s.put('alice', '/lastfm-account', { username: 'alice_fm', apiKey: key })).body, { ok: true });
  assert.deepEqual((await s.get('alice', '/lastfm-account')).body, { username: 'alice_fm', apiKey: key });
  assert.equal((await s.get('bob', '/lastfm-account')).status, 404);
  assert.equal((await s.put('alice', '/lastfm-account', { username: 'x', apiKey: 'kurz' })).status, 400);
  assert.deepEqual((await s.del('alice', '/lastfm-account')).body, { ok: true });
  assert.equal((await s.get('alice', '/lastfm-account')).status, 404);
});

test('/pins: ablegen, lesen, ersetzen, nur das eigene Konto, ohne Login 401', async () => {
  const empty = (await s.get('alice', '/pins')).body;
  assert.deepEqual([empty.user, empty.pins, empty.updatedAt], [alice.id, null, 0]);
  const list = [
    { type: 'playlist', id: 'a'.repeat(32), name: 'Gym', imageId: 'b'.repeat(32), sub: 'Playlist' },
    { type: 'favorites', id: 'favorites' },
    { type: 'artist', id: 'c'.repeat(32), name: 'Band A', imageId: null, sub: '' },
  ];
  const first = await s.put('alice', '/pins', { pins: list });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.pins.map((p) => p.id), [list[0].id, 'favorites', list[2].id], 'Reihenfolge bleibt');
  assert.ok(first.body.updatedAt > 0);
  assert.deepEqual((await s.get('alice', '/pins')).body, first.body);
  // Anderes Konto sieht nichts davon
  assert.equal((await s.get('bob', '/pins')).body.pins, null);
  // Ersetzen vergibt einen neueren Stand; unbrauchbare und doppelte Einträge fallen weg
  const second = await s.put('alice', '/pins', { pins: [list[1], list[1], { type: 'unbekannt', id: 'x' }, { type: 'album', id: 'nicht gültig!' }] });
  assert.deepEqual(second.body.pins.map((p) => p.id), ['favorites']);
  assert.ok(second.body.updatedAt > first.body.updatedAt);
  // Keine Liste: abgelehnt, der alte Stand bleibt
  assert.equal((await s.put('alice', '/pins', { pins: 'x' })).status, 400);
  assert.equal((await s.put('alice', '/pins', {})).status, 400);
  assert.deepEqual((await s.get('alice', '/pins')).body.pins.map((p) => p.id), ['favorites']);
  // Leere Liste ist erlaubt (alles gelöst), etwas anderes als „nie abgelegt“
  assert.deepEqual((await s.put('alice', '/pins', { pins: [] })).body.pins, []);
  assert.equal((await s.get(null, '/pins')).status, 401);
});

test('/sync/wait: antwortet sofort bei anderem Stand, sonst erst nach einer Änderung eines anderen Geräts', async () => {
  const now = (await s.get('carol', '/sync/wait?pins=-1')).body;
  assert.equal(now.changed, true, 'abweichender Stand kommt sofort zurück');
  const query = `/sync/wait?pins=${now.pins}&library=${now.library}`;
  const started = Date.now();
  const waiting = s.get('carol', query);
  const other = s.get('bob', `/sync/wait?pins=${(await s.get('bob', '/pins')).body.updatedAt}&library=${(await s.get('bob', '/library')).body.updatedAt}`);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const put = await s.put('carol', '/pins', { pins: [{ type: 'album', id: 'live1', name: 'A' }] });
  const res = await waiting;
  assert.equal(res.body.changed, true);
  assert.equal(res.body.pins, put.body.updatedAt);
  assert.ok(Date.now() - started < 5000, 'Änderung weckt sofort, nicht erst nach Ablauf');
  // Ein anderes Konto wird nicht geweckt: Nach kurzer Zeit wartet es noch
  const raced = await Promise.race([other.then(() => 'fertig'), new Promise((resolve) => setTimeout(() => resolve('wartet'), 300))]);
  assert.equal(raced, 'wartet');
  assert.equal((await s.get(null, '/sync/wait')).status, 401);
});

test('/library: ablegen, lesen, ersetzen, nur das eigene Konto, ohne Login 401', async () => {
  const empty = (await s.get('alice', '/library')).body;
  assert.deepEqual([empty.user, empty.library, empty.updatedAt], [alice.id, null, 0]);
  const items = [
    { type: 'album', id: 'a'.repeat(32), addedAt: 1700000000000 },
    { type: 'playlist', id: 'b'.repeat(32), addedAt: 1700000001000 },
    { type: 'artist', id: 'c'.repeat(32), addedAt: 1700000002000 },
  ];
  const first = await s.put('alice', '/library', { items });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.library, items, 'Reihenfolge und Zeitpunkt bleiben');
  assert.ok(first.body.updatedAt > 0);
  assert.deepEqual((await s.get('alice', '/library')).body, first.body);
  assert.equal((await s.get('bob', '/library')).body.library, null, 'anderes Konto sieht nichts davon');
  // Ersetzen vergibt einen neueren Stand (so setzt sich eine Löschung durch); Unbrauchbares und Doppeltes fällt weg
  const second = await s.put('alice', '/library', { items: [items[1], items[1], { type: 'favorites', id: 'favorites' }, { type: 'unbekannt', id: 'x' }, { type: 'album', id: 'nicht gültig!' }, { type: 'album', id: 'd'.repeat(32), addedAt: 'x' }] });
  assert.deepEqual(second.body.library.map((e) => e.id), [items[1].id, 'd'.repeat(32)]);
  assert.equal(second.body.library[1].addedAt, 0);
  assert.ok(second.body.updatedAt > first.body.updatedAt);
  // Keine Liste: abgelehnt, der alte Stand bleibt
  assert.equal((await s.put('alice', '/library', { items: 'x' })).status, 400);
  assert.equal((await s.put('alice', '/library', {})).status, 400);
  assert.equal((await s.get('alice', '/library')).body.library.length, 2);
  // Leere Liste ist erlaubt (alles entfernt), etwas anderes als „nie abgelegt“
  assert.deepEqual((await s.put('alice', '/library', { items: [] })).body.library, []);
  assert.equal((await s.get(null, '/library')).status, 401);
});

test('/library: Ordner mit Namen, Playlists merken ihren Ordner, folders: true', async () => {
  const folderId = `folder-${'x'.repeat(10)}`;
  const items = [
    { type: 'folder', id: folderId, name: '   Zum   Laufen  ', addedAt: 1700000000000 },
    { type: 'playlist', id: 'b'.repeat(32), folder: folderId, addedAt: 1700000001000 },
    { type: 'album', id: 'a'.repeat(32), folder: folderId, name: 'Fremdes Feld', addedAt: 1700000002000 },
  ];
  const res = await s.put('carol', '/library', { items });
  assert.equal(res.status, 200);
  assert.equal(res.body.folders, true);
  assert.deepEqual(res.body.library, [
    { type: 'folder', id: folderId, name: 'Zum Laufen', addedAt: 1700000000000 },
    { type: 'playlist', id: 'b'.repeat(32), folder: folderId, addedAt: 1700000001000 },
    { type: 'album', id: 'a'.repeat(32), addedAt: 1700000002000 },
  ]);
  // Ordner ohne Namen, mit falscher Kennung oder zu kurzer Kennung fallen weg; ein falscher Ordner an der Playlist auch
  const bad = await s.put('carol', '/library', { items: [
    { type: 'folder', id: `folder-${'y'.repeat(10)}`, name: '   ' },
    { type: 'folder', id: 'ordner-abcdefgh', name: 'Falsch' },
    { type: 'folder', id: 'folder-abc', name: 'Zu kurz' },
    { type: 'folder', id: `folder-${'z'.repeat(10)}`, name: 'L'.repeat(150) },
    { type: 'playlist', id: 'c'.repeat(32), folder: 'irgendwo' },
  ] });
  assert.deepEqual(bad.body.library.map((e) => [e.type, e.id, e.name?.length, e.folder]), [
    ['folder', `folder-${'z'.repeat(10)}`, 100, undefined],
    ['playlist', 'c'.repeat(32), undefined, undefined],
  ]);
  const read = await s.get('carol', '/library');
  assert.equal(read.body.folders, true);
  assert.deepEqual(read.body.library, bad.body.library);
});

test('/lidarr ohne Eintrag: 404 wie vorher, keine Anfrage an Lidarr', async () => {
  const one = await s.get('alice', '/lidarr');
  assert.deepEqual([one.status, one.body], [404, { error: 'Lidarr ist am Server nicht eingetragen.' }]);
  assert.equal((await s.get('alice', '/lidarr/search?term=x')).status, 404);
  assert.equal((await s.post('alice', '/lidarr/command', { name: 'AlbumSearch' })).status, 404);
});

test('alte Fehlerbilder bleiben: 401 ohne Zugang, 404 bei Unbekanntem', async () => {
  assert.deepEqual((await s.get(null, '/compare')).body, { error: 'Jellyfin kennt diesen Zugang nicht.' });
  assert.deepEqual((await s.get('alice', '/gibt-es-nicht')).body, { error: 'Unbekannte Anfrage.' });
  assert.equal((await s.get('alice', '/gibt-es-nicht')).status, 404);
  // Mit der Vorsilbe des Reverse Proxys funktioniert auch /v1
  assert.equal((await s.get('alice', '/musikapp-social/v1/me')).status, 200);
  // Der Dienst ruft mit dem Test-Konto weder Wiedergabe noch Scrobbeln auf
  assert.equal(mock.calls(/Sessions\/Playing/i).length, 0);
  assert.equal(carol.disabled, undefined);
});
