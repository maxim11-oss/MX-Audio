// Aufruf: node --test test/smartShuffle.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { smartMix, EVERY, shuffle, spreadArtists } from '../web/src/smartShuffle.js';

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

const by = (artist, ...ids) => ids.map((id) => ({ id, name: `Titel ${id}`, mainArtist: artist }));
const names = (list) => list.map((t) => t.mainArtist);
const neighbours = (list) => names(list).filter((name, i, all) => i && name === all[i - 1]).length;

test('spreadArtists: derselbe Künstler nie zweimal hintereinander, wenn es anders geht', () => {
  const list = [...by('A', 'a1', 'a2', 'a3'), ...by('B', 'b1', 'b2'), ...by('C', 'c1')];
  const out = spreadArtists(list);
  assert.equal(neighbours(out), 0);
  assert.deepEqual(out.map((t) => t.id).sort(), list.map((t) => t.id).sort());
  // Auch wenn der häufigste ganz hinten steht
  assert.equal(neighbours(spreadArtists([...by('C', 'c1', 'c2'), ...by('B', 'b1'), ...by('A', 'a1', 'a2', 'a3', 'a4')])), 0);
});

test('spreadArtists: überwiegt ein Künstler, verteilen sich die anderen gleichmäßig', () => {
  const out = spreadArtists([...by('A', '1', '2', '3', '4', '5', '6', '7', '8'), ...by('B', 'b'), ...by('C', 'c')]);
  assert.equal(out.length, 10);
  const at = names(out).flatMap((name, i) => (name === 'A' ? [] : [i]));
  assert.equal(at.length, 2);
  assert.ok(at[0] >= 2 && at[1] - at[0] >= 3 && at[1] <= 8, names(out).join(''));
});

test('spreadArtists: ohne Künstler, leer oder nur ein Künstler bleibt die Reihenfolge', () => {
  const plain = [{ id: '1' }, { id: '2' }, { id: '3' }];
  assert.deepEqual(spreadArtists(plain), plain);
  assert.deepEqual(spreadArtists([]), []);
  assert.deepEqual(spreadArtists(by('A', '1', '2', '3')), by('A', '1', '2', '3'));
});

test('smartMix: gemischte Playlists haben keinen Künstler doppelt hintereinander (200 Zufallslisten)', () => {
  let seed = 3;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let round = 0; round < 200; round++) {
    const own = ['A', 'B', 'C', 'D'].flatMap((artist) => by(artist, ...Array.from({ length: 5 }, (_, i) => `${artist}${i}`)));
    const out = smartMix(own, by('E', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'), { random });
    assert.equal(neighbours(out), 0, names(out).join(''));
    assert.equal(new Set(out.map((t) => t.id)).size, 27);
  }
});

test('smartMix: keine Empfehlung in anderer Fassung, gleicher Name von anderem Künstler bleibt', () => {
  const own = [{ id: '1', name: 'Halo', mainArtist: 'Beyoncé' }];
  const out = smartMix([...own, ...by('X', 'x1', 'x2')], [
    { id: 'live', name: 'Halo (Live)', mainArtist: 'Beyonce' },
    { id: 'other', name: 'Halo', mainArtist: 'Depeche Mode' },
    { id: 'other2', name: 'Halo - Remastered 2006', mainArtist: 'Depeche Mode' },
  ], { every: 1 });
  assert.deepEqual(out.filter((t) => t.suggested).map((t) => t.id), ['other']);
});

test('smartMix: Empfehlung möglichst nicht vom Künstler davor oder danach', () => {
  const out = smartMix([...by('A', 'a')], [...by('A', 'a2'), ...by('B', 'b')], { every: 3 });
  assert.deepEqual(out.map((t) => t.id), ['a', 'b']);
  // Gibt es nur denselben Künstler, kommt er trotzdem
  assert.deepEqual(smartMix(by('A', 'a'), by('A', 'a2')).map((t) => t.id), ['a', 'a2']);
});

test('smartMix: Empfehlung weicht dem folgenden Titel und der letzten Empfehlung aus', () => {
  const own = [...by('A', 'a'), ...by('B', 'b')];
  const extra = [...by('B', 'b2'), ...by('C', 'c1', 'c2'), ...by('D', 'd')];
  const options = { every: 1, random: () => 0.99 };
  assert.deepEqual(smartMix(own, extra, options).map(({ id }) => id), ['a', 'c1', 'b', 'd']);
  // Die letzte Empfehlung darf sich wiederholen, wenn sonst nur der direkte Nachbar zur Wahl steht
  assert.deepEqual(smartMix(own, extra.slice(0, 3), options).map(({ id }) => id), ['a', 'c1', 'b', 'c2']);
});
