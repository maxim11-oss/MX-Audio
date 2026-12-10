import test from 'node:test';
import assert from 'node:assert/strict';
import { censored, pickTimed, shift } from '../server/lyricsPick.js';

// Ein ausgedachter Song mit Refrain, der alle paar Sekunden wiederkommt (wie bei „Monster“)
const VERSES = [
  'walking down the empty road tonight',
  'every window shining like a star',
  'nobody knows the reason why we came',
  'counting all the hours on the wall',
  'paper houses falling in the rain',
  'carry me across the river slow',
];
const CHORUS = ['everybody knows the monster in the hall', 'raise your hands up at the concert now'];
function song({ offset = 0, intro = true, word = 'hands' } = {}) {
  const texts = [
    ...(intro ? ['lights are going out again', 'hide until the morning comes'] : []),
    ...CHORUS, ...VERSES.slice(0, 3), ...CHORUS, ...VERSES.slice(3), ...CHORUS,
  ].map((text) => text.replace('hands', word));
  const start = intro ? 0 : 10;
  return texts.map((Text, i) => ({ Start: Math.round((start + i * 5 + offset) * 1e7), Text }));
}

test('Versatz wird an der richtigen Zeile gemessen, nicht an einer Refrain-Wiederholung', () => {
  assert.equal(shift(song(), song({ offset: 20 })), 20);
  // Fassung ohne Intro, aber mit eigenen, früheren Zeiten
  assert.equal(shift(song(), song({ intro: false, offset: -20 })), -20);
});

test('Zu wenig gemeinsame Zeilen: kein Urteil', () => {
  const other = VERSES.slice(0, 3).map((Text, i) => ({ Start: i * 1e7, Text: `${Text} anders gesungen völlig neu` }));
  assert.equal(shift(song(), other), null);
});

test('Verschobene eigene Fassung wird ersetzt, wenn sich die anderen einig sind', () => {
  const own = song({ intro: false, offset: -20 });
  const others = [song(), song({ offset: 0.3 }), song({ offset: -0.2 })];
  assert.equal(pickTimed(own, others), others[0]);
});

test('Passende eigene Fassung bleibt', () => {
  const own = song({ offset: 0.1 });
  assert.equal(pickTimed(own, [song(), song({ offset: 0.3 }), song({ offset: 20 })]), own);
});

test('Eine einzelne andere Meinung reicht nicht zum Tauschen', () => {
  const own = song();
  assert.equal(pickTimed(own, [song({ offset: 20 })]), own);
  assert.equal(pickTimed(own, []), own);
});

test('Kopien der eigenen Fassung zählen nicht als Bestätigung', () => {
  const own = song({ offset: 20 });
  const others = [song({ offset: 20 }), song({ offset: 20 }), song(), song({ offset: 0.2 }), song({ offset: -0.3 })];
  assert.notEqual(pickTimed(own, others), own);
});

test('Zensierter Text wird durch einen gleich laufenden unzensierten ersetzt', () => {
  const own = song({ word: 'h!nds' });
  assert.equal(censored(own), true);
  const clean = song({ offset: 0.2 });
  assert.equal(pickTimed(own, [clean]), clean);
  // Läuft der unzensierte anders, bleibt der zensierte (lieber richtig im Takt)
  assert.equal(pickTimed(own, [song({ offset: 15 })]), own);
});

test('Ohne eigenen Text: die Fassung mit der meisten Zustimmung', () => {
  const lonely = song({ offset: 20 });
  const agreed = [song(), song({ offset: 0.2 })];
  assert.equal(pickTimed(null, [lonely, ...agreed]), agreed[0]);
  assert.deepEqual(pickTimed(null, []), []);
});

test('Zensur erkennen', () => {
  assert.equal(censored([{ Text: "B!tch, I'm a monster" }]), true);
  assert.equal(censored([{ Text: 'Fat motherfvcker' }]), true);
  assert.equal(censored([{ Text: 'sh*t' }]), true);
  assert.equal(censored([{ Text: "Hey! Don't stop, ok?" }, { Text: 'Wow!' }]), false);
});
