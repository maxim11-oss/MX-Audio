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
