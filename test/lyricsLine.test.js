// Aufruf: node --test test/lyricsLine.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeLineAt, liveLineText } from '../web/src/lyricsLine.js';

const song = [{ at: 5, text: 'Zeile 1' }, { at: 10, text: 'Zeile 2' }];

test('Aktuelle Zeile: vor der ersten ist es -1, danach die Zeile an der Zeitmarke', () => {
  assert.equal(activeLineAt(song, 4.7), -1);
  assert.equal(activeLineAt(song, 7.5), 0);
  assert.equal(activeLineAt(song, 10), 1);
  assert.equal(activeLineAt(song, 99), 1);
  assert.equal(activeLineAt([], 5), -1);
});

test('Aktuelle Zeile: eine Viertelsekunde Vorlauf', () => {
  const lines = [{ at: 10, text: 'a' }, { at: 20, text: 'b' }];
  assert.equal(activeLineAt(lines, 9.8), 0);
  assert.equal(activeLineAt(lines, 9.7), -1);
});

test('Zeile über dem Titel: nichts, Text getrimmt oder Pause bei leerer Zeile', () => {
  assert.equal(liveLineText(song, -1), null);
  assert.equal(liveLineText(song, 5), null);
  assert.equal(liveLineText([{ at: 1, text: '  Hallo  ' }], 0), 'Hallo');
  assert.equal(liveLineText([{ at: 1, text: '   ' }], 0), 'pause');
  assert.equal(liveLineText([{ at: 1, text: '' }], 0), 'pause');
});
