// Aufruf: node --test test/smartShuffle.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { smartMix, EVERY, shuffle } from '../web/src/smartShuffle.js';

test('smartMix: nach je EVERY eigenen Titeln genau eine Empfehlung mit suggested: true', () => {
  const tracks = [
    { id: '1', title: 'Track 1' },
    { id: '2', title: 'Track 2' },
    { id: '3', title: 'Track 3' },
    { id: '4', title: 'Track 4' },
    { id: '5', title: 'Track 5' },
    { id: '6', title: 'Track 6' }
  ];
  const suggestions = [
    { id: 's1', title: 'Suggestion 1' },
    { id: 's2', title: 'Suggestion 2' }
  ];

  const result = smartMix(tracks, suggestions, { every: EVERY, random: () => 0 });

  assert.equal(result.length, 8); // 6 eigene + 2 Empfehlungen
  // EVERY ist 3: eigene an 0–2 und 4–6, Empfehlungen an 3 und 7
  assert.deepEqual(result.map((t) => Boolean(t.suggested)), [false, false, false, true, false, false, false, true]);
  assert.deepEqual([result[3].id, result[7].id], ['s1', 's2']);
});

test('smartMix: Empfehlungen, die schon in der Playlist stehen oder doppelt sind, fallen weg', () => {
  const tracks = [
    { id: '1', title: 'Track 1' },
    { id: '2', title: 'Track 2' }
  ];
  const suggestions = [
    { id: '1', title: 'Suggestion 1' }, // schon in Playlist
    { id: '3', title: 'Suggestion 3' },
    { id: '3', title: 'Suggestion 3a' } // doppelt
  ];

  const result = smartMix(tracks, suggestions, { every: 2, random: () => 0 });

  assert.equal(result.length, 3); // 2 eigene + 1 Empfehlung
  assert.equal(result[2].id, '3');
});

test('smartMix: ohne Empfehlungen nur die gemischten eigenen Titel', () => {
  const tracks = [
    { id: '1', title: 'Track 1' },
    { id: '2', title: 'Track 2' },
    { id: '3', title: 'Track 3' }
  ];

  const result = smartMix(tracks, [], { every: 2, random: () => 0 });

  assert.equal(result.length, 3);
  assert.deepEqual(result.map((t) => t.id).sort(), ['1', '2', '3']);
  assert.ok(result.every((t) => !t.suggested));
});

test('smartMix: Empfehlungen ohne id fallen weg', () => {
  const tracks = [
    { id: '1', title: 'Track 1' },
    { id: '2', title: 'Track 2' }
  ];
  const suggestions = [
    { title: 'Suggestion 1' }, // keine id
    { id: '3', title: 'Suggestion 3' }
  ];

  const result = smartMix(tracks, suggestions, { every: 2, random: () => 0 });

  assert.equal(result.length, 3);
  assert.equal(result[2].id, '3');
});

test('smartMix: alle eigenen Titel bleiben genau einmal erhalten', () => {
  const tracks = [
    { id: '1', title: 'Track 1' },
    { id: '2', title: 'Track 2' },
    { id: '3', title: 'Track 3' }
  ];

  const result = smartMix(tracks, [], { every: 2, random: () => 0 });

  const ids = result.map(t => t.id);
  assert.equal(ids.length, 3);
  assert.ok(ids.includes('1'));
  assert.ok(ids.includes('2'));
  assert.ok(ids.includes('3'));
});

test('smartMix: überzählige Empfehlungen werden nicht angehängt', () => {
  const tracks = [
    { id: '1', title: 'Track 1' },
    { id: '2', title: 'Track 2' }
  ];
  const suggestions = [
    { id: 's1', title: 'Suggestion 1' },
    { id: 's2', title: 'Suggestion 2' },
    { id: 's3', title: 'Suggestion 3' }
  ];

  const result = smartMix(tracks, suggestions, { every: 2, random: () => 0 });

  assert.equal(result.length, 3); // 2 eigene + 1 Empfehlung (nur nach dem zweiten Titel ist eine Lücke)
});

test('smartMix: shuffle verändert die Eingabeliste nicht', () => {
  const tracks = [
    { id: '1', title: 'Track 1' },
    { id: '2', title: 'Track 2' }
  ];
  const originalTracks = JSON.parse(JSON.stringify(tracks));

  smartMix(tracks, [], { every: 2, random: () => 0 });

  assert.deepEqual(tracks, originalTracks);
});

test('shuffle: mischt mit dem gegebenen Zufall und lässt die Eingabe unverändert', () => {
  const list = [1, 2, 3];
  // random immer 0: Fisher-Yates tauscht jeweils mit Stelle 0
  assert.deepEqual(shuffle(list, () => 0), [2, 3, 1]);
  assert.deepEqual(list, [1, 2, 3]);
});

test('smartMix: auch nach dem letzten, unvollständigen Block kommt eine Empfehlung', () => {
  const tracks = ['1', '2', '3', '4'].map((id) => ({ id }));
  const result = smartMix(tracks, [{ id: 's1' }, { id: 's2' }, { id: 's3' }], { every: 3, random: () => 0 });
  assert.deepEqual(result.map((t) => Boolean(t.suggested)), [false, false, false, true, false, true]);
});
