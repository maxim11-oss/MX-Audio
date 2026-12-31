// Aufruf: node --test test/mixCovers.test.js
// Cover der Mixe auf der Startseite (web/src/mixCovers.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { dayKey } from '../web/src/format.js';
import { pickMixCover } from '../web/src/mixCovers.js';

const song = (AlbumId, tag = 'x') => ({ AlbumId, AlbumPrimaryImageTag: tag });

test('pickMixCover: nimmt das erste Cover, das kein anderer Mix trägt', () => {
  assert.equal(pickMixCover([song('a1'), song('a1'), song('a2')], ['a1']), 'a2');
  assert.equal(pickMixCover([song('a1'), song('a2')]), 'a1');
});

test('pickMixCover: sind alle vergeben, lieber doppelt als gar keins', () => {
  assert.equal(pickMixCover([song('a1'), song('a2')], ['a2', 'a1']), 'a1');
});

test('pickMixCover: Titel ohne Album oder ohne Bild zählen nicht', () => {
  assert.equal(pickMixCover([song('a1', null), { Id: 't1' }, null, song('a3')]), 'a3');
  assert.equal(pickMixCover([song('a1', null)]), null);
  assert.equal(pickMixCover(null), null);
});

test('dayKey: Ortszeit mit führenden Nullen', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
