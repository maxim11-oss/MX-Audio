// Aufruf: node --test test/sameSong.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { oneVersion, sameSong, songKey, sumVersions, versionGroups, versionIndex } from '../web/src/sameSong.js';

const s = 10_000_000; // Jellyfin-Ticks je Sekunde
const item = (Id, Name, Artists, sec, Album = '') => ({ Id, Name, Artists, Album, RunTimeTicks: sec * s });

const single = item('a', 'Party With The Boys', ['Don Toliver'], 155, 'Party With The Boys');
const album = item('b', 'Party With The Boys', ['Don Toliver'], 155, 'NITROUS');

test('Single und Album sind derselbe Song', () => {
  assert.equal(sameSong(single, album), true);
  assert.deepEqual(oneVersion([single, album]).map((x) => x.Id), ['a']);
});

test('gleicher Name, andere Länge: verschiedene Songs („Intro“ auf drei Alben)', () => {
  const intros = [item('i1', 'Intro', ['50 Cent'], 42), item('i2', 'Intro', ['50 Cent'], 95), item('i3', 'Intro', ['50 Cent'], 140)];
  assert.equal(oneVersion(intros).length, 3);
});

test('Künstlerreihenfolge und Schreibweise egal, anderer Künstler nicht', () => {
  assert.equal(songKey(item('x', 'Dom ', ['LX', 'Maxwell'], 1)), songKey(item('y', 'dom', ['maxwell', 'lx'], 1)));
  assert.equal(sameSong(single, item('c', 'Party With The Boys', ['Jemand'], 155)), false);
});

test('Titel aus toTrack (name, artists, durationMs) passen zu Jellyfin-Einträgen', () => {
  const track = { id: 'b', name: 'Party With The Boys', artists: [{ name: 'Don Toliver', id: 'x' }], durationMs: 155_400 };
  assert.equal(sameSong(track, single), true);
  assert.deepEqual(versionIndex([single, album]).others(track), ['a']);
});

test('Wiedergaben: Single und Album zählen zusammen, andere Songs nicht', () => {
  const intro = item('i', 'Intro', ['Don Toliver'], 40);
  const { groups, all } = versionGroups([single, album, intro], ['b', 'i']);
  assert.deepEqual(groups, { b: ['b', 'a'], i: ['i'] });
  assert.deepEqual(all.sort(), ['a', 'b', 'i']);
  assert.deepEqual(sumVersions(groups, { a: 91, b: 16, i: 3 }), { b: 107, i: 3 });
});

test('Wiedergaben: unbekannter Titel und volle Anfrage bleiben bei der eigenen Zahl', () => {
  assert.deepEqual(versionGroups([single, album], ['zz']).groups, { zz: ['zz'] });
  assert.deepEqual(versionGroups([single, album], ['b'], 1).groups, { b: ['b'] });
});

// ── Herz im Player: heartState und heartPlan ──
import { heartPlan, heartState } from '../web/src/sameSong.js';

const track = (id, name = 'CENTERSTAGE') => ({ id, name, artists: [{ name: 'Don Toliver' }], durationMs: 155_000 });
const cs = item('b', 'CENTERSTAGE', ['Don Toliver'], 155, 'NITROUS');
const csSingle = item('a', 'CENTERSTAGE', ['Don Toliver'], 155, 'CENTERSTAGE');
const withHearts = (...items) => versionIndex(items);

test('Herz: kein Herz auf irgendeiner Version ist grau, Druck setzt nur diesen Titel', () => {
  const index = withHearts();
  assert.equal(heartState(track('a'), {}, index).shown, false);
  assert.deepEqual(heartPlan(track('a'), {}, index), { wanted: true, ids: ['a'], before: { a: false } });
});

test('Herz: Herz auf einer anderen Version zeigt grün, Druck nimmt es von allen weg', () => {
  const index = withHearts(cs);
  const state = heartState(track('a'), {}, index);
  assert.deepEqual([state.own, state.others, state.shown], [false, ['b'], true]);
  const plan = heartPlan(track('a'), {}, index);
  assert.equal(plan.wanted, false);
  assert.deepEqual(plan.ids, ['a', 'b']);
});

test('Herz: auf beiden Versionen ein Herz, Druck nimmt beide weg und Fehler setzt beide zurück', () => {
  const index = withHearts(cs, csSingle);
  const plan = heartPlan(track('a'), {}, index);
  assert.deepEqual(plan.ids, ['a', 'b']);
  assert.deepEqual(plan.before, { a: true, b: true });
});

test('Herz: genau dieser Titel (Wunsch „an“) lässt andere Versionen in Ruhe, auch wenn grün angezeigt', () => {
  const plan = heartPlan(track('a'), {}, withHearts(cs), true);
  assert.deepEqual([plan.wanted, plan.ids], [true, ['a']]);
});

test('Herz: was dieses Gerät gerade gesetzt hat, geht vor der Liste', () => {
  const index = withHearts(cs);
  // Gerade von allen Versionen genommen, Jellyfin hat die Liste noch nicht neu geliefert
  assert.equal(heartState(track('a'), { a: false, b: false }, index).shown, false);
  // Gerade gesetzt
  assert.equal(heartState(track('a'), { a: true }, withHearts()).shown, true);
});

test('Herz: eine vollständige Liste von Jellyfin schlägt das veraltete Merkmal am Titel', () => {
  const stale = { ...track('a'), favorite: true };
  assert.equal(heartState(stale, {}, withHearts()).shown, false);
  assert.equal(heartState(stale, {}, versionIndex(null)).shown, true, 'ohne Liste zählt das Merkmal');
  assert.equal(heartState(stale, {}, versionIndex([], { known: false })).shown, true, 'unvollständige Liste zählt nicht');
});

test('Herz: andere Länge oder anderer Künstler ist ein anderer Song und färbt das Herz nicht', () => {
  const radio = item('r', 'CENTERSTAGE', ['Don Toliver'], 120);
  assert.equal(heartState(track('a'), {}, withHearts(radio)).shown, false);
  assert.equal(heartState({ ...track('a'), spotify: true, favorite: false }, {}, withHearts(cs)).shown, false);
});

test('Statistik: Single und Album zählen als ein Song, die meistgehörte Version steht dafür', async () => {
  const { mergeVersions } = await import('../web/src/sameSong.js');
  const { songKey: serviceKey } = await import('../social/stats.js');
  const single = { Id: 's', Name: 'Party With The Boys', Artists: ['Don Toliver'], RunTimeTicks: 1550000000 };
  const album = { Id: 'a', Name: 'Party With The Boys', Artists: ['Don Toliver'], RunTimeTicks: 1560000000 };
  const edit = { Id: 'r', Name: 'Party With The Boys', Artists: ['Don Toliver'], RunTimeTicks: 1300000000 };
  const other = { Id: 'o', Name: 'NEW LIFE', Artists: ['Don Toliver'], RunTimeTicks: 2310000000 };
  const merged = mergeVersions(
    [
      { item: single, plays: 91, seconds: 10 },
      { item: other, plays: 47, seconds: 5 },
      { item: album, plays: 20, seconds: 2 },
      { item: edit, plays: 3, seconds: 1 },
    ],
    (e) => e.item,
    ['seconds']
  );
  assert.deepEqual(merged.map((e) => [e.item.Id, e.plays, e.seconds]), [['s', 111, 12], ['o', 47, 5], ['r', 3, 1]]);
  // Dienst und App erkennen denselben Song gleich
  assert.equal(serviceKey(single), songKey(album));
  assert.notEqual(serviceKey(single), serviceKey(other));
});

test('Dienst: Versionen zusammen, bevor die Top-Liste gekürzt wird', async () => {
  const { mergeVersions: serviceMerge } = await import('../social/stats.js');
  const v = (Id, Album, ticks) => ({ Id, Name: 'Party With The Boys', Artists: ['Don Toliver'], RunTimeTicks: ticks, Album });
  const out = serviceMerge([
    { item: v('s', 'Single', 1555504760), plays: 91 },
    { item: { Id: 'x', Name: 'Anders', Artists: ['Wer'], RunTimeTicks: 1e9 }, plays: 50 },
    { item: v('a', 'NITROUS', 1554929710), plays: 16 },
  ]);
  assert.deepEqual(out.map((e) => [e.item.Id, e.plays]), [['s', 107], ['x', 50]]);
});
