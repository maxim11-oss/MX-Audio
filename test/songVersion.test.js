// Aufruf: node --test test/songVersion.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { baseTitle, mainArtist, versionKey } from '../web/src/songVersion.js';

test('baseTitle: Zusätze der Fassung fallen weg', () => {
  for (const name of ['Halo', 'Halo (Live)', 'Halo [Remastered 2011]', 'Halo - Remastered 2011', 'Halo - Live at Wembley', 'Halo (feat. Jay-Z)', 'Halo feat. Jay-Z', 'Halo (Radio Edit) [Explicit]']) {
    assert.equal(baseTitle(name), 'halo', name);
  }
});

test('baseTitle: andere Songs bleiben eigenständig', () => {
  assert.notEqual(baseTitle('Halo (Part 2)'), 'halo');
  assert.equal(baseTitle('Stayin’ Alive'), baseTitle('Stayin’ Alive (Live)'));
  assert.notEqual(baseTitle('Song (Alive)'), 'song');
  assert.notEqual(baseTitle('(Live)'), '');
  assert.equal(baseTitle(undefined), '');
});

test('baseTitle: verschachtelte Fassungszusätze fallen weg', () => {
  for (const name of ['Halo (Live (at Wembley))', 'Halo [Live (at Wembley)]']) {
    assert.equal(baseTitle(name), baseTitle('Halo'), name);
  }
  assert.equal(baseTitle('Halo (Part 2 (Finale))'), 'halo (part 2 (finale))');
});

test('baseTitle: Titel mit vielen Klammern bleiben unter 20 ms', () => {
  const nested = `Halo (Live ${'(x)'.repeat(62)}`;
  for (const name of [`${nested}xy)`, `${nested}(xy`, `Halo${'('.repeat(196)}`]) {
    assert.equal(name.length, 200);
    const start = performance.now();
    baseTitle(name);
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 20, `${elapsed.toFixed(2)} ms für ${name}`);
  }
});

test('versionKey: Jellyfin-Eintrag und Player-Titel passen zusammen, ohne Name oder Künstler leer', () => {
  assert.equal(versionKey({ Name: 'Halo (Live)', Artists: ['Beyoncé', 'Jay-Z'] }), versionKey({ name: 'Halo', mainArtist: 'Beyonce' }));
  assert.notEqual(versionKey({ name: 'Halo', mainArtist: 'Depeche Mode' }), versionKey({ name: 'Halo', mainArtist: 'Beyonce' }));
  assert.equal(versionKey({ name: 'Halo' }), '');
  assert.equal(versionKey({ mainArtist: 'X' }), '');
  assert.equal(versionKey(null), '');
  assert.equal(mainArtist({ artists: [{ name: 'Drake' }] }), 'drake');
});
