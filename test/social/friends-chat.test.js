import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startMock, startService, dispose, befriend, assertNoPlayback, USERS, TRACKS, EXTRA } from './helpers.js';

const { alice, bob, carol, dave } = USERS;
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
const fresh = async (env) => {
  const service = await startService(mock, { env });
  services.push(service);
  return service;
};
const ids = (list) => list.map((u) => u.id);
const text = (...codes) => String.fromCharCode(...codes);

test('Kontensuche: ab 2 Zeichen, höchstens 8, nur aktive, ohne mich und ohne die, die mich blockiert haben', async () => {
  const s = await fresh();
  assert.deepEqual((await s.get('alice', '/v1/users?q=c')).body, { users: [] });
  assert.deepEqual((await s.get('alice', '/v1/users')).body, { users: [] });
  assert.deepEqual(ids((await s.get('alice', '/v1/users?q=ca')).body.users), [carol.id]);
  assert.deepEqual((await s.get('alice', '/v1/users?q=CAROL')).body.users.map((u) => u.name), ['Carol'], 'Groß- und Kleinschreibung egal');
  assert.deepEqual((await s.get('alice', '/v1/users?q=dave')).body.users, [], 'deaktiviert');
  assert.deepEqual((await s.get('alice', '/v1/users?q=ali')).body.users, [], 'ohne mich');
  const mia = (await s.get('alice', '/v1/users?q=mia')).body.users;
  assert.equal(EXTRA.length > 8, true);
  assert.equal(mia.length, 8);
  // Felder: nur Kennung, Name und Beziehung
  assert.deepEqual(Object.keys(mia[0]).sort(), ['id', 'name', 'relation']);

  await s.post('alice', '/v1/friends/requests', { userId: carol.id });
  assert.equal((await s.get('alice', '/v1/users?q=ca')).body.users[0].relation, 'outgoing');
  assert.equal((await s.get('carol', '/v1/users?q=ali')).body.users[0].relation, 'incoming');
  await s.put('carol', `/v1/blocks/${alice.id}`);
  assert.deepEqual((await s.get('alice', '/v1/users?q=ca')).body.users, [], 'wer mich blockiert hat, ist unsichtbar');
  assert.equal((await s.get('carol', '/v1/users?q=ali')).body.users[0].relation, 'blocked', 'meinen eigenen Block sehe ich');
});

test('Freundschaft: Anfrage, Annahme, Ablehnung und Rücknahme', async () => {
  const s = await fresh();
  assert.deepEqual((await s.post('alice', '/v1/friends/requests', { userId: bob.id })).body, { state: 'outgoing' });
  // Wiederholen ändert nichts
  assert.deepEqual((await s.post('alice', '/v1/friends/requests', { userId: bob.id })).body, { state: 'outgoing' });
  const aliceList = (await s.get('alice', '/v1/friends')).body;
  const bobList = (await s.get('bob', '/v1/friends')).body;
  assert.deepEqual(ids(aliceList.outgoing), [bob.id]);
  assert.deepEqual(ids(bobList.incoming), [alice.id]);
  assert.deepEqual(aliceList.friends, []);
  assert.deepEqual(bobList.friends, []);

  assert.equal((await s.post('bob', `/v1/friends/requests/${alice.id}/accept`)).status, 200);
  const after = (await s.get('alice', '/v1/friends')).body;
  assert.deepEqual(after.friends.map((f) => [f.id, f.name, f.active]), [[bob.id, 'Bob', true]]);
  assert.deepEqual(after.outgoing, []);
  assert.deepEqual(ids((await s.get('bob', '/v1/friends')).body.friends), [alice.id]);
  assert.deepEqual((await s.post('alice', '/v1/friends/requests', { userId: bob.id })).body, { state: 'friends' });

  // Ablehnen löscht die Anfrage, danach darf erneut angefragt werden
  await s.post('carol', '/v1/friends/requests', { userId: alice.id });
  assert.equal((await s.post('alice', `/v1/friends/requests/${carol.id}/decline`)).status, 200);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body.incoming, []);
  assert.deepEqual((await s.get('carol', '/v1/friends')).body.outgoing, []);
  assert.equal((await s.post('carol', '/v1/friends/requests', { userId: alice.id })).status, 200);
  // Die eigene offene Anfrage lässt sich zurückziehen
  assert.equal((await s.del('carol', `/v1/friends/${alice.id}`)).status, 200);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body.incoming, []);
});

test('Gegenanfrage nimmt automatisch an', async () => {
  const s = await fresh();
  assert.deepEqual((await s.post('alice', '/v1/friends/requests', { userId: carol.id })).body, { state: 'outgoing' });
  assert.deepEqual((await s.post('carol', '/v1/friends/requests', { userId: alice.id })).body, { state: 'friends' });
  assert.deepEqual(ids((await s.get('alice', '/v1/friends')).body.friends), [carol.id]);
  assert.deepEqual((await s.get('carol', '/v1/friends')).body.incoming, []);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body.outgoing, []);
});

test('Entfernen durch jede Seite, Blockieren und Aufheben', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  assert.equal((await s.del('bob', `/v1/friends/${alice.id}`)).status, 200);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body.friends, []);
  assert.equal((await s.del('bob', `/v1/friends/${alice.id}`)).status, 404, 'zweimal entfernen');

  await befriend(s, 'alice', 'bob');
  assert.equal((await s.put('alice', `/v1/blocks/${bob.id}`)).status, 200);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body.friends, []);
  assert.deepEqual(ids((await s.get('alice', '/v1/friends')).body.blocked), [bob.id]);
  // Der Blockierte sieht davon nichts, auch keinen Eintrag unter blocked
  assert.deepEqual(await s.get('bob', '/v1/friends').then((r) => r.body), { friends: [], incoming: [], outgoing: [], blocked: [] });
  assert.equal((await s.post('alice', '/v1/friends/requests', { userId: bob.id })).status, 404);
  assert.equal((await s.post('bob', '/v1/friends/requests', { userId: alice.id })).status, 404);
  assert.equal((await s.put('alice', `/v1/blocks/${bob.id}`)).status, 200, 'zweimal blockieren ist unschädlich');

  // Blockiert auch die andere Seite, bleibt der Block bestehen, bis beide aufgehoben haben
  await s.put('bob', `/v1/blocks/${alice.id}`);
  assert.equal((await s.del('alice', `/v1/blocks/${bob.id}`)).status, 200);
  assert.equal((await s.post('alice', '/v1/friends/requests', { userId: bob.id })).status, 404, 'Bob blockiert noch');
  assert.equal((await s.del('bob', `/v1/blocks/${alice.id}`)).status, 200);
  assert.equal((await s.post('alice', '/v1/friends/requests', { userId: bob.id })).status, 200);
});

test('Blockieren verwirft auch eine offene Anfrage', async () => {
  const s = await fresh();
  await s.post('bob', '/v1/friends/requests', { userId: alice.id });
  await s.put('alice', `/v1/blocks/${bob.id}`);
  assert.deepEqual((await s.get('alice', '/v1/friends')).body.incoming, []);
  assert.deepEqual((await s.get('bob', '/v1/friends')).body.outgoing, []);
});

test('Chat: Text, Zähler, gelesen, Threads und after', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const base = `/v1/threads/${bob.id}`;
  const m1 = await s.post('alice', `${base}/messages`, { type: 'text', text: 'Hallo Bob' });
  const m2 = await s.post('alice', `${base}/messages`, { type: 'text', text: 'Zweite\nZeile' });
  assert.deepEqual([m1.status, m1.body.message.id, m2.body.message.id], [200, 1, 2]);

  assert.deepEqual((await s.get('bob', '/v1/unread')).body, { total: 2, byFriend: { [alice.id]: 2 } });
  assert.deepEqual((await s.get('alice', '/v1/unread')).body, { total: 0, byFriend: {} });
  const threads = (await s.get('bob', '/v1/threads')).body.threads;
  assert.equal(threads.length, 1);
  assert.deepEqual([threads[0].friendId, threads[0].name, threads[0].unread, threads[0].last.preview], [alice.id, 'Alice', 2, 'Zweite\nZeile']);

  const all = (await s.get('bob', `/v1/threads/${alice.id}/messages`)).body;
  assert.deepEqual(all.messages.map((m) => [m.id, m.type, m.text]), [[1, 'text', 'Hallo Bob'], [2, 'text', 'Zweite\nZeile']]);
  assert.equal(all.last, 2);
  assert.deepEqual((await s.get('bob', `/v1/threads/${alice.id}/messages?after=1`)).body.messages.map((m) => m.id), [2]);
  assert.deepEqual((await s.get('bob', `/v1/threads/${alice.id}/messages?after=2`)).body.messages, []);
  assert.equal((await s.get('bob', `/v1/threads/${alice.id}/messages?after=abc`)).status, 400, 'ungültiges after wird abgelehnt');

  // Lesen allein ändert den Zähler nicht, erst "read"
  assert.equal((await s.get('bob', '/v1/unread')).body.total, 2);
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/read`)).status, 200);
  assert.deepEqual((await s.get('bob', '/v1/unread')).body, { total: 0, byFriend: {} });
  await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'Antwort' });
  assert.deepEqual((await s.get('alice', '/v1/unread')).body, { total: 1, byFriend: { [bob.id]: 1 } });
  assert.equal((await s.get('bob', '/v1/unread')).body.total, 0, 'eigene Nachrichten zählen nicht');
});

test('Chat: Reaktionen wie bei Spotify, nur für neue Apps sichtbar, ohne Vorschau und Zähler', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const base = `/v1/threads/${bob.id}`;
  await s.post('alice', `${base}/messages`, { type: 'text', text: 'Hör dir das an' });
  await s.post('bob', '/v1/threads/' + alice.id + '/read');
  const r = await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'reaction', target: 1, emoji: '🔥' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.message.type, r.body.message.target, r.body.message.emoji], ['reaction', 1, '🔥']);
  // Weder Zähler noch Vorschau ändern sich
  assert.deepEqual((await s.get('alice', '/v1/unread')).body, { total: 0, byFriend: {} });
  assert.equal((await s.get('alice', '/v1/threads')).body.threads[0].last.preview, 'Hör dir das an');
  // Ältere Apps sehen die Reaktion nicht, neue mit ?reactions=1 schon (auch im Long-Poll)
  assert.deepEqual((await s.get('alice', `${base}/messages`)).body.messages.map((m) => m.type), ['text']);
  assert.deepEqual((await s.get('alice', `${base}/messages?reactions=1`)).body.messages.map((m) => m.type), ['text', 'reaction']);
  assert.deepEqual((await s.get('alice', `${base}/wait?reactions=1&after=1`)).body.messages.map((m) => m.emoji), ['🔥']);
  // Zurücknehmen mit leerem Zeichen
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'reaction', target: 1, emoji: '' })).status, 200);
  // Unbekanntes Zeichen, Ziel in der Zukunft oder kein Ziel: abgelehnt
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'reaction', target: 1, emoji: '🍕' })).status, 400);
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'reaction', target: 99, emoji: '❤️' })).status, 400);
  assert.equal((await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'reaction', target: '1', emoji: '❤️' })).status, 400);
});

test('Chat: Steuer- und Bidi-Zeichen fliegen raus, Längen und Typen werden geprüft', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const url = `/v1/threads/${bob.id}/messages`;
  const dirty = `a${text(0, 7, 27)}b${text(0x202e)}c${text(0x2066, 0x2069)}d${text(0x200f, 0x061c)}e${text(0x2028)}f\t${text(0x7f, 0x85)}g\r\nh`;
  const sent = await s.post('alice', url, { type: 'text', text: dirty });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.message.text, 'abcdef g\nh');
  // Ein Emoji mit unsichtbarem Verbindungszeichen bleibt heil
  const family = String.fromCodePoint(0x1f468, 0x200d, 0x1f469);
  assert.equal((await s.post('alice', url, { type: 'text', text: family })).body.message.text, family);

  assert.equal((await s.post('alice', url, { type: 'text', text: '' })).status, 400);
  assert.equal((await s.post('alice', url, { type: 'text', text: `${text(0, 0x202e)}   ` })).status, 400, 'nur Unsichtbares');
  assert.equal((await s.post('alice', url, { type: 'text', text: 5 })).status, 400);
  assert.equal((await s.post('alice', url, { type: 'text' })).status, 400);
  assert.equal((await s.post('alice', url, { type: 'bild', text: 'x' })).status, 400);
  assert.equal((await s.post('alice', url, { text: 'ohne Typ' })).status, 400);
  assert.equal((await s.post('alice', url, { type: 'text', text: 'x'.repeat(1000) })).status, 200, 'genau 1000 Zeichen gehen');
  assert.equal((await s.post('alice', url, { type: 'text', text: 'x'.repeat(1001) })).status, 400);
  // 1000 Emoji sind 1000 Zeichen, nicht 2000
  assert.equal((await s.post('alice', url, { type: 'text', text: String.fromCodePoint(0x1f600).repeat(1000) })).status, 200);
  // Body über 10 kB
  assert.equal((await s.post('alice', url, { type: 'text', text: 'y'.repeat(10_500) })).status, 413);
  assert.equal((await s.post('alice', '/v1/friends/requests', undefined, { raw: JSON.stringify({ userId: bob.id, pad: 'z'.repeat(10_500) }) })).status, 413);
  // Steuerzeichen im Profiltext
  assert.equal((await s.put('alice', '/v1/me', { bio: `hi${text(0x202e)}${text(10)}du` })).body.bio, 'hi du');
});

test('Chat: Songs werden mit dem Zugang des Absenders geprüft', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const url = `/v1/threads/${bob.id}/messages`;
  const sent = await s.post('alice', url, { type: 'track', trackId: TRACKS.one.id });
  assert.equal(sent.status, 200);
  assert.deepEqual([sent.body.message.type, sent.body.message.trackId, sent.body.message.track.name], ['track', TRACKS.one.id, 'Erster Song']);
  assert.equal(mock.calls(/^GET \/Items\?ids=7/).some((c) => c.who === 'Alice'), true, 'mit dem Token von Alice geprüft');
  assert.equal((await s.post('alice', url, { type: 'track', trackId: 'f'.repeat(32) })).status, 400, 'unbekannter Titel');
  assert.equal((await s.post('alice', url, { type: 'track', trackId: 'kaputt' })).status, 400);
  assert.equal((await s.post('alice', url, { type: 'playlist', shareId: '1'.repeat(32) })).status, 404, 'unbekannte Freigabe');
  assert.deepEqual((await s.get('bob', `/v1/threads/${alice.id}/messages`)).body.messages.map((m) => m.type), ['track']);
});

test('Entfernen und Blockieren löschen den Thread samt Datei, danach beginnt er neu', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  const pair = [alice.id, bob.id].sort().join('_');
  const chatFile = path.join(s.dir, 'chat', `${pair}.jsonl`);
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'eins' });
  await s.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'zwei' });
  assert.equal(fs.readFileSync(chatFile, 'utf8').trim().split('\n').length, 2);
  assert.deepEqual(Object.keys(s.readJson('social.json').threads), [pair]);

  assert.equal((await s.del('alice', `/v1/friends/${bob.id}`)).status, 200);
  assert.equal(fs.existsSync(chatFile), false);
  assert.deepEqual(s.readJson('social.json').threads, {});
  assert.deepEqual((await s.get('bob', '/v1/unread')).body, { total: 0, byFriend: {} });
  assert.deepEqual((await s.get('bob', '/v1/threads')).body, { threads: [] });

  await befriend(s, 'alice', 'bob');
  assert.deepEqual((await s.get('alice', `/v1/threads/${bob.id}/messages`)).body, { messages: [], last: 0, hasMore: false });
  await s.post('alice', `/v1/threads/${bob.id}/messages`, { type: 'text', text: 'neu' });
  assert.equal(fs.existsSync(chatFile), true);
  await s.put('bob', `/v1/blocks/${alice.id}`);
  assert.equal(fs.existsSync(chatFile), false, 'Blockieren löscht auch');
});

test('Profil: Standardwerte, Prüfungen und Lieblingssong mit meinem Token', async () => {
  const s = await fresh();
  assert.deepEqual((await s.get('alice', '/v1/me')).body, { id: alice.id, name: 'Alice', accountName: 'Alice', displayName: '', bio: '', favoriteTrackId: null, showNow: true, showRecent: false, showTop: true, pinnedPlaylistIds: [] });
  assert.equal((await s.put('alice', '/v1/me', { bio: 'ä'.repeat(160) })).status, 200);
  assert.equal((await s.put('alice', '/v1/me', { bio: 'ä'.repeat(161) })).status, 400);
  assert.equal((await s.put('alice', '/v1/me', { bio: 7 })).status, 400);
  assert.equal((await s.put('alice', '/v1/me', { showNow: 'ja' })).status, 400);
  assert.equal((await s.put('alice', '/v1/me', { showRecent: 1 })).status, 400);
  const pins = Array.from({ length: 12 }, (_, i) => i.toString(16).repeat(32));
  assert.equal((await s.put('alice', '/v1/me', { pinnedPlaylistIds: pins })).status, 200);
  assert.equal((await s.put('alice', '/v1/me', { pinnedPlaylistIds: [...pins, 'a'.repeat(32)] })).status, 400, 'höchstens 12');
  assert.equal((await s.put('alice', '/v1/me', { pinnedPlaylistIds: ['kaputt'] })).status, 400);
  assert.equal((await s.put('alice', '/v1/me', { pinnedPlaylistIds: 'x' })).status, 400);

  assert.equal((await s.put('alice', '/v1/me', { favoriteTrackId: 'f'.repeat(32) })).status, 400, 'Titel gibt es nicht');
  const ok = await s.put('alice', '/v1/me', { favoriteTrackId: TRACKS.two.id });
  assert.equal(ok.body.favoriteTrackId, TRACKS.two.id);
  const lookup = mock.calls(/^GET \/Items\?ids=7/).at(-1);
  assert.equal(lookup.who, 'Alice');
  assert.match(lookup.path, new RegExp(`userId=${alice.id}`));
  assert.equal((await s.put('alice', '/v1/me', { favoriteTrackId: null })).body.favoriteTrackId, null);
  // Teilaktualisierung lässt den Rest stehen
  assert.equal((await s.put('alice', '/v1/me', { showRecent: true })).body.pinnedPlaylistIds.length, 12);
  assert.equal((await s.get('alice', '/v1/me')).body.showRecent, true);
});

test('showNow und showRecent steuern, was ein Freund im Profil sieht', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  mock.state.sessions = [{ UserId: bob.id, NowPlayingItem: { Id: TRACKS.one.id, Type: 'Audio' }, PlayState: { IsPaused: false } }];
  mock.state.recent[bob.id] = [[TRACKS.one.id, '2026-01-02 10:00:00'], [TRACKS.two.id, '2026-01-02 09:00:00']];

  let profile = (await s.get('alice', `/v1/profiles/${bob.id}`)).body;
  assert.equal(profile.name, 'Bob');
  assert.equal(profile.now.item.name, 'Erster Song');
  assert.equal(profile.now.playing, true);
  const recent = (await s.get('alice', `/v1/profiles/${bob.id}/recent`)).body;
  assert.deepEqual(recent, { visible: false, items: [] }, 'Verlauf ist standardmäßig zu');

  await s.put('bob', '/v1/me', { showRecent: true, bio: 'Ich höre viel', pinnedPlaylistIds: ['3'.repeat(32)] });
  const open = (await s.get('alice', `/v1/profiles/${bob.id}/recent`)).body;
  assert.equal(open.visible, true);
  assert.deepEqual(open.items.map((e) => [e.track.name, e.at]), [['Erster Song', '2026-01-02 10:00:00'], ['Zweiter Song', '2026-01-02 09:00:00']]);
  profile = (await s.get('alice', `/v1/profiles/${bob.id}`)).body;
  assert.deepEqual([profile.bio, profile.pinnedPlaylistIds], ['Ich höre viel', ['3'.repeat(32)]]);

  await s.put('bob', '/v1/me', { showNow: false, showRecent: false });
  profile = (await s.get('alice', `/v1/profiles/${bob.id}`)).body;
  assert.equal('now' in profile, false, 'ohne showNow kein now-Feld');
  assert.deepEqual((await s.get('alice', `/v1/profiles/${bob.id}/recent`)).body, { visible: false, items: [] });
  // Der Besitzer sieht seinen eigenen Verlauf immer
  assert.equal((await s.get('bob', `/v1/profiles/${bob.id}/recent`)).body.visible, true);
  assert.equal(mock.calls(/user_usage_stats/).length > 0, true);
});

test('Chat: Rückblick und Text bleiben zusammen, das Bild ist nur im eigenen Thread abrufbar', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  await befriend(s, 'alice', 'carol');
  const image = fs.readFileSync(new URL('./wrapped.jpg', import.meta.url), 'base64');
  const base = `/v1/threads/${bob.id}/wrapped`;
  assert.equal((await s.post('alice', base, { image: 'kaputt' })).status, 400);
  const sent = await s.post('alice', base, { image, text: 'Unser Song 🔥' });
  assert.equal(sent.status, 200);
  const { message } = sent.body;
  assert.equal(message.type, 'text');
  assert.equal(message.wrapped, true);
  assert.equal(message.text, 'Unser Song 🔥');
  assert.equal(message.image, undefined);
  const thread = `/v1/threads/${alice.id}`;
  assert.deepEqual((await s.get('bob', thread + '/messages')).body.messages, [message]);
  const url = `${thread}/wrapped/${message.id}`;
  assert.equal((await s.get('bob', url)).body.image, image);
  assert.equal((await s.get('carol', url)).status, 404);
  assert.equal((await s.post('alice', base, { image })).body.message.wrapped, true);
});

// Ganzer Jahresrückblick (social/recap.js, 21.12.2026): Die Zahlen liegen neben dem Bild, nicht im Verlauf, und kommen
// bereinigt beim Freund an. Entwurf Qwen3-Coder, von Claude gestrafft (fremde Felder und Bildadresse wirklich mitgeschickt).
test('Chat: ganzer Rückblick kommt bereinigt neben der Karte an, ohne ihn nur die Karte', async () => {
  const s = await fresh();
  await befriend(s, 'alice', 'bob');
  await befriend(s, 'alice', 'carol');
  const image = fs.readFileSync(new URL('./wrapped.jpg', import.meta.url), 'base64');
  const base = `/v1/threads/${bob.id}/wrapped`;
  const thread = `/v1/threads/${alice.id}`;
  const recap = {
    evil: 'x',
    seconds: 1000,
    period: '22. Dez. 2025 – 21. Dez. 2026',
    artists: [
      { name: `Artist${text(7)}Name`, plays: 5, time: 300, image: 'https://evil.example/a.jpg' },
      ...Array.from({ length: 9 }, (_, i) => ({ name: `Artist ${i}`, plays: 1 })),
    ],
    tracks: [{ name: 'Track 1', artist: 'Artist 1', plays: 3, item: { Id: 'a'.repeat(32), AlbumId: 'b'.repeat(32), Path: '/geheim' } }],
    genres: [['Pop', 10], ['Rock', 5], ['Jazz', 3], ['Blues', 2]],
    daily: [100, 200],
    weekdays: [10, 20, 30, 40, 50, 60, 70],
  };
  const sent = await s.post('alice', base, { image, recap });
  assert.equal(sent.status, 200);
  const { message } = sent.body;
  assert.equal(message.wrapped, true);
  assert.equal(message.recap, true, 'im Verlauf nur das Kennzeichen, nicht die Zahlen');

  const url = `${thread}/wrapped/${message.id}`;
  const got = (await s.get('bob', url)).body;
  assert.equal(got.image, image);
  assert.equal(got.recap.evil, undefined);
  assert.equal(got.recap.artists.length, 5);
  assert.equal(got.recap.artists[0].name, 'ArtistName', 'Steuerzeichen entfernt');
  assert.equal(got.recap.artists[0].image, undefined, 'keine fremde Bildadresse');
  assert.deepEqual(got.recap.tracks[0].item, { Id: 'a'.repeat(32), AlbumId: 'b'.repeat(32) });
  assert.equal(got.recap.genres.length, 3);
  assert.equal((await s.get('carol', url)).status, 404);

  // Ohne Rückblick wie bisher nur die Karte
  const plain = (await s.post('alice', base, { image })).body.message;
  assert.equal(plain.recap, undefined);
  assert.equal('recap' in (await s.get('bob', `${thread}/wrapped/${plain.id}`)).body, false);

  // Unbrauchbar: 400, und es kommt keine Nachricht dazu
  const before = (await s.get('bob', `${thread}/messages`)).body.messages.length;
  assert.equal((await s.post('alice', base, { image, recap: 'kaputt' })).status, 400);
  assert.equal((await s.post('alice', base, { image, recap: { seconds: 0, tracks: [], artists: [] } })).status, 400);
  assert.equal((await s.get('bob', `${thread}/messages`)).body.messages.length, before);
});
