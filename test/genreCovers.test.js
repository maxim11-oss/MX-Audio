// Aufruf: node --test test/genreCovers.test.js
// Zuordnung für die Genre-Kacheln (web/src/genreCoverPick.js): Alben mit Genres, Kachel-Gruppe, erstes passendes Album
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickCovers } from '../web/src/genreCoverPick.js';

test('pickCovers: das erste (beliebteste) Album gewinnt', () => {
  const groups = [{ key: 'rock', ids: ['g1'] }];
  const albums = [
    { Id: 'a1', GenreItems: [{ Id: 'g1' }] },
    { Id: 'a2', GenreItems: [{ Id: 'g1' }] },
  ];
  assert.equal(pickCovers(albums, groups).get('rock'), 'a1');
});

test('pickCovers: eine Kachel mit mehreren Genre-Ids nimmt das erste Album, das zu einer passt', () => {
  const groups = [{ key: 'pop', ids: ['g1', 'g2'] }];
  const albums = [
    { Id: 'a0', GenreItems: [{ Id: 'g9' }] },
    { Id: 'a1', GenreItems: [{ Id: 'g2' }] },
    { Id: 'a2', GenreItems: [{ Id: 'g1' }] },
  ];
  assert.equal(pickCovers(albums, groups).get('pop'), 'a1');
});

test('pickCovers: ein Album mit mehreren Genres bedient mehrere Kacheln', () => {
  const groups = [
    { key: 'rock', ids: ['g1'] },
    { key: 'jazz', ids: ['g2'] },
  ];
  const result = pickCovers([{ Id: 'a1', GenreItems: [{ Id: 'g1' }, { Id: 'g2' }] }], groups);
  assert.equal(result.get('rock'), 'a1');
  assert.equal(result.get('jazz'), 'a1');
});

test('pickCovers: Kachel ohne Treffer fehlt im Ergebnis', () => {
  const result = pickCovers([{ Id: 'a1', GenreItems: [{ Id: 'g2' }] }], [{ key: 'rock', ids: ['g1'] }]);
  assert.equal(result.size, 0);
});

test('pickCovers: fehlerhafte Eingaben werfen nicht', () => {
  const groups = [{ key: 'rock', ids: ['g1'] }];
  assert.equal(pickCovers(null, groups).size, 0);
  assert.equal(pickCovers([null, { GenreItems: [{ Id: 'g1' }] }, { Id: 'a1' }], groups).size, 0);
  assert.equal(pickCovers([{ Id: 'a1', GenreItems: [{ Id: 'g1' }] }], []).size, 0);
});

test('pickCovers: ein Album schmückt nur eine Kachel, solange es für die andere ein eigenes gibt', () => {
  const groups = [
    { key: 'rock', ids: ['g1'] },
    { key: 'jazz', ids: ['g2'] },
  ];
  const albums = [
    { Id: 'a1', GenreItems: [{ Id: 'g1' }, { Id: 'g2' }] },
    { Id: 'a2', GenreItems: [{ Id: 'g2' }] },
  ];
  const result = pickCovers(albums, groups);
  assert.equal(result.get('rock'), 'a1');
  assert.equal(result.get('jazz'), 'a2');
});
