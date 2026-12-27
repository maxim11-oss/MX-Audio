// Versionskennungen von Playlist- und Albumcovern (web/src/imageTags.js). Aufruf: node --test test/imageTags.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { imageTag, noteImageTags, offlineCoverOutdated } from '../web/src/imageTags.js';

const list = (id, tag) => ({ Id: id, Type: 'Playlist', ImageTags: tag ? { Primary: tag } : {} });

test('merkt sich neue und geänderte Kennungen', () => {
  assert.deepEqual(noteImageTags({ Items: [list('a', '1'), list('b')] }), ['a']);
  assert.deepEqual(noteImageTags(list('a', '1')), []);
  assert.deepEqual(noteImageTags(list('a', '2')), ['a']);
  assert.equal(imageTag('a'), '2');
  assert.equal(imageTag('b'), null);
});

test('ein alter Stand überschreibt keine neuere Kennung', () => {
  noteImageTags(list('c', 'neu'));
  assert.deepEqual(noteImageTags(list('c', 'alt'), { old: true }), []);
  assert.deepEqual(noteImageTags(list('d', 'alt'), { old: true }), ['d']);
  assert.equal(imageTag('c'), 'neu');
});

test('übernimmt geänderte Albumcover und behält die neue Kennung bei alten Antworten', () => {
  const album = (tag) => ({ Id: 'album', Type: 'MusicAlbum', ImageTags: { Primary: tag } });
  assert.deepEqual(noteImageTags({ Items: [album('alt')] }, { old: true }), ['album']);
  assert.deepEqual(noteImageTags(album('neu')), ['album']);
  assert.deepEqual(noteImageTags(album('neu')), []);
  assert.deepEqual(noteImageTags({ Items: [album('alt')] }, { old: true }), []);
  assert.equal(imageTag('album'), 'neu');
  assert.equal(offlineCoverOutdated('alt', imageTag('album')), true);
});

test('ignoriert andere Typen und unerwartete Antworten', () => {
  assert.deepEqual(noteImageTags({ Id: 'e', Type: 'Audio', ImageTags: { Primary: '1' } }), []);
  assert.deepEqual(noteImageTags(null), []);
  assert.deepEqual(noteImageTags({ Items: [null] }), []);
});

test('heruntergeladenes Cover: neu holen nur bei bekannter, anderer Kennung', () => {
  assert.equal(offlineCoverOutdated('1', null), false);
  assert.equal(offlineCoverOutdated(undefined, null), false);
  assert.equal(offlineCoverOutdated('1', '1'), false);
  assert.equal(offlineCoverOutdated('1', '2'), true);
  assert.equal(offlineCoverOutdated(undefined, '2'), true);
});
