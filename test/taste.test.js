// Aufruf: node --test test/taste.test.js
// Was die Empfehlungen lernen: Überspringen, Jam und private Sitzung (web/src/tasteRules.js, web/src/taste.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEvent, byOwnPlays, HALF_LIFE, isFull, isSkip, keepChance, MOST, seldom } from '../web/src/tasteRules.js';
import { applyEvent as applyAtService } from '../social/taste.js';
import { quietArtists, withoutQuiet } from '../server/taste.js';
import { loadWith } from './hooks.mjs';

const NOW = 1_800_000_000_000;
const id = (n) => String(n).padStart(32, '0');
const early = { listened: 8, position: 8, length: 200 };

test('Überspringen: früh auf „Weiter“ zählt', () => {
  assert.equal(isSkip(early), true);
  assert.equal(isSkip({ ...early, listened: 30, position: 30 }), true);
  assert.equal(isSkip({ listened: 8, position: 8, length: 0 }), true, 'Länge unbekannt');
});

test('Kein Überspringen: Blättern, Störung, Zurück, Spulen, lange gehört', () => {
  assert.equal(isSkip({ ...early, listened: 1, position: 1 }), false, 'nur durchgeblättert');
  assert.equal(isSkip({ ...early, trouble: true }), false, 'Netzfehler');
  assert.equal(isSkip({ ...early, returned: true }), false, 'gerade erst zurückgegangen');
  assert.equal(isSkip({ ...early, position: 150 }), false, 'nach hinten gespult');
  assert.equal(isSkip({ ...early, listened: 31, position: 31 }), false, 'nicht mehr früh');
  assert.equal(isSkip({ listened: 20, position: 20, length: 60 }), false, 'ein Drittel eines kurzen Titels');
  assert.equal(isSkip({ listened: NaN, position: 0, length: 200 }), false);
});

test('Ganz gehört: ab 90 %', () => {
  assert.equal(isFull(179, 200), false);
  assert.equal(isFull(180, 200), true);
  assert.equal(isFull(180, 0), false);
});

test('Überspringen sammelt sich, verblasst mit der Zeit und durch ganzes Anhören', () => {
  const t = {};
  applyEvent(t, { id: 'a', type: 'skip', at: NOW });
  assert.equal(t.a.s, 1);
  applyEvent(t, { id: 'a', type: 'skip', at: NOW + HALF_LIFE });
  assert.equal(t.a.s, 1.5, 'das erste zählt nach 30 Tagen halb');
  applyEvent(t, { id: 'a', type: 'full', at: NOW + HALF_LIFE });
  assert.equal(t.a.s, 0.6);
  for (let i = 0; i < 9; i++) applyEvent(t, { id: 'a', type: 'skip', at: NOW + HALF_LIFE });
  assert.equal(t.a.s, MOST);
  applyEvent(t, { id: 'a', type: 'full', at: NOW + 9 * HALF_LIFE });
  assert.equal(t.a, undefined, 'vergessen');
});

test('Ein nachgereichtes älteres Überspringen zählt so viel, wie es heute noch wert ist', () => {
  const t = applyEvent({}, { id: 'a', type: 'skip', at: NOW });
  applyEvent(t, { id: 'a', type: 'skip', at: NOW - HALF_LIFE });
  assert.deepEqual(t.a, { s: 1.5, at: NOW, n: 0 });
});

test('Einmal ist ein schwaches Zeichen, wiederholt ein starkes, gesperrt wird nie', () => {
  const chance = (s, at = NOW) => keepChance({ s, at }, NOW);
  assert.equal(keepChance(undefined), 1);
  assert.ok(chance(1) > 0.7 && chance(1) < 0.8);
  assert.ok(chance(3) < 0.3);
  assert.ok(chance(MOST) > 0.05);
  assert.ok(chance(3, NOW - 4 * HALF_LIFE) > 0.95, 'nach vier Monaten fast wie neu');
});

test('seldom: Übersprungenes ans Ende oder ganz weg, Favoriten und der Anfang eines Radios bleiben', () => {
  const tracks = Object.fromEntries(['a', 'b', 'c'].map((key) => [key, { s: 5, at: NOW, n: 0 }]));
  const items = [{ Id: 'a' }, { Id: 'b' }, { Id: 'x' }, { Id: 'c', UserData: { IsFavorite: true } }, { Id: 'y' }];
  const ids = (options) => seldom(items, tracks, { now: NOW, random: () => 0.5, ...options }).map(({ Id }) => Id).join('');
  assert.equal(ids(), 'xcyab');
  assert.equal(ids({ enough: 3 }), 'xcy');
  assert.equal(ids({ first: 1 }), 'axcyb');
  assert.equal(ids({ random: () => 0.01 }), 'abxcy', 'auch oft Übersprungenes darf noch kommen');
  assert.deepEqual(seldom([{ id: 'a', favorite: true }, { id: 'b' }], tracks, { now: NOW, random: () => 0.5 }).map((t) => t.id), ['a', 'b'], 'Titel des Players');
});

test('Vorher und nachher: 1000 Mixe zu je 80 aus 120 Titeln', (t) => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const library = Array.from({ length: 120 }, (_, i) => ({ Id: `t${i}`, UserData: { IsFavorite: i === 3 } }));
  const tracks = { t0: { s: 1, at: NOW, n: 0 }, t1: { s: 2, at: NOW, n: 0 }, t2: { s: 4, at: NOW, n: 0 }, t3: { s: 4, at: NOW, n: 0 } };
  const count = (known) => {
    const seen = {};
    for (let i = 0; i < 1000; i++) {
      const mixed = library.map((item) => [random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
      for (const { Id } of seldom(mixed, known, { enough: 80, now: NOW, random }).slice(0, 80)) seen[Id] = (seen[Id] || 0) + 1;
    }
    return seen;
  };
  const [before, after] = [count({}), count(tracks)];
  for (const [key, what] of [['t0', 'einmal übersprungen'], ['t1', 'zweimal'], ['t2', 'viermal'], ['t3', 'viermal, aber Favorit'], ['t9', 'nie']]) t.diagnostic(`${what}: vorher in ${before[key]}, nachher in ${after[key] || 0} von 1000 Mixen`);
  assert.ok(after.t0 < before.t0 * 0.85 && after.t0 > before.t0 * 0.6);
  assert.ok(after.t2 < before.t2 * 0.25 && after.t2 > 0);
  assert.ok(Math.abs(after.t3 - before.t3) < 80 && Math.abs(after.t9 - before.t9) < 80);
});

test('Dauerbrenner: Wiedergaben aus der Jam zählen nicht, Titel nur daraus fallen weg', () => {
  const item = (Id, PlayCount) => ({ Id, UserData: { PlayCount } });
  // Jellyfin zählt jede Wiedergabe beim Start und beim Ende
  const items = [item('jam', 20), item('beides', 14), item('eigen', 10)];
  const tracks = { jam: { s: 0, at: NOW, n: 10 }, beides: { s: 0, at: NOW, n: 3 } };
  assert.deepEqual(byOwnPlays(items, tracks).map(({ Id }) => Id), ['eigen', 'beides']);
});

test('App und Dienst rechnen gleich', () => {
  const [a, b] = [{}, {}];
  for (let i = 0; i < 300; i++) {
    const event = { id: `t${i % 7}`, type: ['skip', 'skip', 'full', 'quiet'][(i * 5) % 4], at: NOW + ((i * 37) % 90) * 86_400_000, artist: i % 3 ? 'Wer' : '' };
    applyEvent(a, event);
    applyAtService(b, event);
  }
  assert.deepEqual(a, b);
});

test('Vorschläge nach Last.fm: Künstler aus der Jam sind kein Ausgangspunkt', async () => {
  const quiet = await quietArtists({ call: async () => ({ tracks: { x: { s: 0, n: 9, a: 'Gast' }, y: { s: 0, n: 3, a: 'gast' }, z: { s: 1, n: 0 } } }) });
  assert.deepEqual([...quiet], [['gast', 12]]);
  const top = [{ name: 'Gast', playcount: '12' }, { name: 'Ich', playcount: '8' }];
  assert.deepEqual(withoutQuiet(top, quiet).map(({ name }) => name), ['Ich']);
  assert.equal(withoutQuiet(top, new Map()), top);
  // Alter oder fehlender Dienst: alles wie bisher
  assert.equal((await quietArtists({ call: async () => { throw new Error('404'); } })).size, 0);
  assert.equal((await quietArtists(undefined)).size, 0);
});

// ── taste.js mit nachgebauten Nachbarn ──
const world = (globalThis.__taste = { private: false, jam: null, here: false, calls: [], answer: null });
const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) };
const taste = await loadWith('taste.js', {
  'api.js': 'export const api = async (path, options) => { globalThis.__taste.calls.push([path, options]); return globalThis.__taste.answer?.(path, options) ?? { available: false }; };',
  'jam.js': 'export const jamState = () => ({ jam: globalThis.__taste.jam, here: globalThis.__taste.here });',
  'privateSession.js': 'export const isPrivate = () => globalThis.__taste.private;',
  'onReturn.js': 'export const onReturn = () => () => {};',
  'startGate.js': 'export const afterFirstScreenIn = () => () => {};',
});
const login = (userName) => memory.set('musikapp.lastStatus', JSON.stringify({ connected: true, userName }));
const fresh = (t, userName = 'anna') => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  memory.clear();
  Object.assign(world, { private: false, jam: null, here: false, calls: [], answer: null });
  login(userName);
};
const song = { id: id(1), mainArtist: 'Band' };
const heard = { listened: 8, position: 8, length: 200 };
const whole = { played: 200, length: 200, counts: true, quiet: false };

test('Weiter und gleich wieder zurück: kein Überspringen', (t) => {
  fresh(t);
  taste.noteNext(song, heard);
  assert.equal(taste.tasteTracks()[song.id].s, 1);
  taste.noteBack(song);
  assert.deepEqual(taste.tasteTracks(), {});
  taste.noteNext(song, heard);
  assert.deepEqual(taste.tasteTracks(), {}, 'nach dem Zurück geht es nur weiter');
  taste.noteNext(song, heard);
  assert.equal(taste.tasteTracks()[song.id].s, 1, 'danach zählt es wieder');
});

test('Jam und private Sitzung: weder Überspringen noch Wiedergabe prägen, am anderen Gerät schon', (t) => {
  fresh(t);
  Object.assign(world, { jam: { id: 'j' }, here: true });
  taste.noteNext(song, heard);
  taste.noteEnd(song, whole);
  assert.deepEqual([taste.tasteTracks()[song.id].s, taste.tasteTracks()[song.id].n], [0, 1]);
  world.jam = null;
  taste.noteEnd(song, { ...whole, quiet: true });
  assert.equal(taste.tasteTracks()[song.id].n, 2, 'begann in der Jam, endete danach');
  world.private = true;
  taste.noteEnd(song, whole);
  taste.noteEnd(song, { ...whole, played: 5, counts: false });
  assert.equal(taste.tasteTracks()[song.id].n, 3, 'nur Gehörtes');
  Object.assign(world, { private: false, jam: { id: 'j' }, here: false });
  taste.noteNext({ id: id(2) }, heard);
  assert.equal(taste.tasteTracks()[id(2)].s, 1);
  taste.noteNext({ id: 'local:x', local: true }, heard);
  assert.equal(Object.keys(taste.tasteTracks()).length, 2);
});

test('Ganz gehört wird nur gemeldet, wenn der Titel schon übersprungen war', (t) => {
  fresh(t);
  taste.noteEnd(song, whole);
  assert.deepEqual(taste.tasteTracks(), {});
  taste.noteNext(song, heard);
  taste.noteEnd(song, whole);
  assert.equal(taste.tasteTracks()[song.id].s, 0.4);
});

test('Jedes Konto hat seinen eigenen Stand', (t) => {
  fresh(t);
  taste.noteNext(song, heard);
  login('ben');
  assert.deepEqual(taste.tasteTracks(), {});
  login('anna');
  assert.equal(taste.tasteTracks()[song.id].s, 1);
});

test('Alter Dienst: der Stand bleibt am Gerät; neuer Dienst: er übernimmt, und Übernommenes geht nicht noch einmal hin', async (t) => {
  fresh(t);
  taste.noteNext(song, heard);
  await taste.syncTaste();
  assert.equal(taste.tasteTracks()[song.id].s, 1);
  world.answer = (path, options) => ({ available: true, tracks: options.body.events.reduce(applyAtService, { [id(9)]: { s: 2, at: Date.now(), n: 0 } }) });
  await taste.syncTaste();
  assert.equal(taste.tasteTracks()[song.id].s, 1);
  assert.equal(taste.tasteTracks()[id(9)].s, 2, 'vom anderen Gerät');
  const calls = world.calls.length;
  await taste.syncTaste();
  assert.equal(world.calls.length, calls);
});

test('Mix: ohne Gelerntes dieselbe Abfrage wie bisher, sonst mit Vorrat', async (t) => {
  fresh(t);
  const asked = [];
  const ask = async (limit) => {
    asked.push(limit);
    return Array.from({ length: limit }, (_, i) => ({ Id: id(i + 1) }));
  };
  assert.equal((await taste.mixItems(ask, 80)).length, 80);
  taste.noteNext(song, heard);
  assert.equal((await taste.mixItems(ask, 80)).length, 80);
  assert.deepEqual(asked, [80, 120]);
});
