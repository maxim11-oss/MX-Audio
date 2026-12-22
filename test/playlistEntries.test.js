// Wann und von wem ein Titel in eine Playlist kam: Vermerk des Dienstes, sonst nur, was feststeht
import test from 'node:test';
import assert from 'node:assert/strict';
import { entryFacts } from '../server/playlistEntries.js';

const early = '2026-01-05T10:00:00Z';
const late = '2026-10-23T10:00:00Z';
const facts = (known, listCreated = early) => entryFacts({ items: [{ Id: 'x', DateCreated: late }], listCreated, known }).x;

test('Mit Vermerk: genauer Zeitpunkt und Konto', () => {
  assert.deepEqual(facts({ owner: { id: 'alice' }, solo: false, entries: { x: [123, 'bob'] } }), { at: 123, exact: true, by: 'bob' });
});

test('Ohne Vermerk: frühestens, als es Titel und Playlist gab', () => {
  assert.deepEqual(facts({ owner: { id: 'alice' }, solo: true }), { at: Date.parse(late), exact: false, by: 'alice' });
  assert.equal(facts({}, '2026-12-01T00:00:00Z').at, Date.parse('2026-12-01T00:00:00Z'));
});

test('Ohne Vermerk bei gemeinsamer oder fremder Playlist: Person bleibt offen', () => {
  assert.equal(facts({ owner: { id: 'alice' }, solo: false }).by, null);
  assert.equal(facts({}).by, null);
});

test('Titel ohne Datum: kein Datum', () => {
  assert.equal(entryFacts({ items: [{ Id: 'x' }], listCreated: late, known: {} }).x.at, null);
});
