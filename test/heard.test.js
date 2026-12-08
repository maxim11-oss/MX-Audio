import test from 'node:test';
import assert from 'node:assert/strict';
import { heardEnough } from '../web/src/heard.js';
import { secondsNeeded } from '../social/stats.js';

test('wie Last.fm: ab der Hälfte', () => {
  // „Party With The Boys“, 2:35: ab 1:18 (vorher 90 %, also 2:20)
  assert.equal(heardEnough(77, 155), false);
  assert.equal(heardEnough(78, 155), true);
  assert.equal(heardEnough(132, 155), true, 'der Finamp-Eintrag mit 132 s zählt jetzt');
  assert.equal(heardEnough(99, 200), false);
  assert.equal(heardEnough(100, 200), true);
});

test('lange Titel: spätestens nach 4 Minuten', () => {
  assert.equal(heardEnough(239, 600), false);
  assert.equal(heardEnough(240, 600), true);
  assert.equal(heardEnough(240, 3600), true);
});

test('kurze Titel: ab 20 Sekunden oder ganz gelaufen', () => {
  assert.equal(heardEnough(19, 30), false);
  assert.equal(heardEnough(20, 30), true);
  assert.equal(heardEnough(13, 15), false);
  assert.equal(heardEnough(14, 15), true);
});

test('Länge unbekannt: ab 20 Sekunden', () => {
  assert.equal(heardEnough(19, 0), false);
  assert.equal(heardEnough(20, 0), true);
});

test('App und Dienst rechnen gleich', () => {
  for (const length of [10, 15, 25, 30, 41, 100, 155, 200, 479, 480, 481, 600, 3600]) {
    const need = secondsNeeded(length);
    assert.equal(heardEnough(need, length), true, `${length} s: ${need} s reichen`);
    assert.equal(heardEnough(need - 1, length), false, `${length} s: ${need - 1} s reichen nicht`);
  }
});
