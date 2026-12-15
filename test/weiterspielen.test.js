// Aufruf: node --test test/weiterspielen.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { MORE_LIMIT, moreOrigin, moreSeed, pickMore, wantsMore } from '../web/src/weiterspielen.js';

const track = (id, name = id, artist = 'A', durationMs = 200000) => ({ id, name, artist, durationMs });
const item = (Id, Name = Id, Artists = ['A'], seconds = 200) => ({ Id, Name, Artists, RunTimeTicks: seconds * 10000000 });

test('Startpunkt ist der laufende Jellyfin-Titel', () => {
  const queue = [track('a'), track('b'), track('c')];
  assert.equal(moreSeed(queue, 2).id, 'c');
});

test('lokal oder Spotify: der letzte Jellyfin-Titel der Warteschlange', () => {
  const queue = [track('a'), track('b'), { ...track('local:x'), local: true }, { ...track('sp'), spotify: true }];
  assert.equal(moreSeed(queue, 3).id, 'b');
  assert.equal(moreSeed(queue, 2).id, 'b');
});

test('ohne Jellyfin-Titel gibt es keinen Startpunkt', () => {
  assert.equal(moreSeed([{ ...track('local:x'), local: true }, { ...track('sp'), spotify: true }], 1), null);
  assert.equal(moreSeed([], -1), null);
  assert.equal(moreSeed(null, 0), null);
});

test('mehr gibt es nur auf dem letzten Titel, bei Wiederholen aus und eingeschaltetem Schalter', () => {
  const queue = [track('a'), track('b')];
  const base = { enabled: true, repeat: 'off', queue, index: 1 };
  assert.equal(wantsMore(base), true);
  assert.equal(wantsMore({ ...base, index: 0 }), false);
  assert.equal(wantsMore({ ...base, repeat: 'all' }), false);
  assert.equal(wantsMore({ ...base, repeat: 'one' }), false);
  assert.equal(wantsMore({ ...base, enabled: false }), false);
  assert.equal(wantsMore({ ...base, queue: [], index: -1 }), false);
});

test('Titel aus der Warteschlange fallen heraus, auch derselbe Song auf anderer Veröffentlichung', () => {
  const queue = [track('a', 'Intro', 'X', 200000), track('b', 'Zwei', 'X')];
  const items = [item('a'), item('c', 'Intro', ['X'], 201), item('d', 'Drei'), item('e', 'Intro', ['X'], 90)];
  assert.deepEqual(pickMore(items, queue).map((i) => i.Id), ['d', 'e']);
});

test('jeder Song nur einmal im Mix und höchstens 25', () => {
  const items = [item('1', 'Song'), item('2', 'Song'), item('1', 'Song')];
  assert.deepEqual(pickMore(items, []).map((i) => i.Id), ['1']);
  const many = Array.from({ length: 80 }, (_, n) => item(`i${n}`, `Titel ${n}`));
  assert.equal(pickMore(many, []).length, MORE_LIMIT);
  assert.equal(pickMore(many, [], 3).length, 3);
});

test('leere oder kaputte Mixe liefern nichts', () => {
  assert.deepEqual(pickMore([], [track('a')]), []);
  assert.deepEqual(pickMore(null, null), []);
  assert.deepEqual(pickMore([{ Name: 'ohne Id' }, null], []), []);
});

test('Herkunft nur für angehängte Titel', () => {
  assert.deepEqual(moreOrigin({ radioFrom: 'Lied' }), { label: 'Radio', name: 'Radio zu Lied' });
  assert.equal(moreOrigin(track('a')), null);
  assert.equal(moreOrigin(null), null);
});
