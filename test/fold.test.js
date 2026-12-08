import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, bare } from '../server/fold.js';

// Die alte Funktion, unverändert (vor Zwischenspeicher und ASCII-Weg)
const SPECIAL = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ħ: 'h', ı: 'i', ĳ: 'ij', ŋ: 'ng', ŧ: 't', ς: 'σ' };
const SPECIAL_RE = new RegExp(`[${Object.keys(SPECIAL).join('')}]`, 'g');
function oldFold(text) {
  const lower = String(text ?? '').toLowerCase();
  const key = lower
    .replace(SPECIAL_RE, (char) => SPECIAL[char])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}$¥]+/gu, '');
  return key || lower.replace(/\s+/gu, '');
}

const SPECIAL_CASES = [
  '', ' ', '!!!', '???', '$', '$$$', '¥', 'A$AP Rocky', 'Ke$ha', 'ß', 'Straße', 'STRASSE', 'ø', 'Björk', 'Sigur Rós', 'Łukasz', 'œuvre', 'Æon', 'ĳ', 'ŋ', 'ŧ', 'ı', 'İstanbul', 'ς', 'Σταύρος', 'ΣΑΣ',
  '😀', 'Song 🎵 (Live)', '👨‍👩‍👧', '宇多田ヒカル', '宇多田 ヒカル', '日本語', 'ガ', 'が', '한국어', '각', 'ｆｕｌｌｗｉｄｔｈ', '①②③', 'ﬁ', '½', 'é', 'é', 'ñ', 'Ǆ', 'ǅ',
  'AC/DC', 'Guns N\' Roses', 'P!nk', 'a\tb\nc', 'x y', 'x y', '\u0000a\u007f', 'Mötley Crüe', 'Ænima', 'ǰ', '\ud800', 'a\ud800b', null, undefined, 0, 12, 'ÀÁÂÃÄÅ', 'ⅷ', '‼', '…',
];

test('fold: Sonderfälle bitgleich zur alten Funktion', () => {
  for (const input of SPECIAL_CASES) {
    assert.equal(fold(input), oldFold(input), JSON.stringify(input));
    // Zweiter Aufruf kommt aus dem Zwischenspeicher
    assert.equal(fold(input), oldFold(input), JSON.stringify(input));
  }
});

test('fold: Zufallsstrings aus ASCII, Akzenten, Emoji, CJK bitgleich zur alten Funktion', () => {
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1664525 + 1013904223) >>> 0) % n);
  const alphabet = ['a', 'B', 'z', 'Z', '0', '9', ' ', '-', '!', '$', '¥', '(', ')', '\'', '.', '/', 'é', 'Ü', 'ñ', 'ß', 'ø', 'Ø', 'ł', 'æ', 'œ', 'ς', 'Σ', 'я', 'Я', '😀', '🎵', '宇', '多', 'ヒ', 'ガ', 'カ', '한', '글', '́', '゙', ' ', '\t', 'İ', 'ǅ', 'ﬁ', '½', '٣'];
  for (let i = 0; i < 20000; i++) {
    const length = rnd(14);
    let text = '';
    for (let k = 0; k < length; k++) text += alphabet[rnd(alphabet.length)];
    assert.equal(fold(text), oldFold(text), JSON.stringify(text));
  }
});

test('fold: überlaufender Zwischenspeicher ändert nichts', () => {
  for (let i = 0; i < 120000; i++) {
    const text = `Titel ${i} é`;
    assert.equal(fold(text), oldFold(text));
  }
  assert.equal(fold('Titel 5 é'), oldFold('Titel 5 é'));
});

test('bare: Klammerzusätze wie bisher', () => {
  assert.equal(bare('Song (Live)'), 'song');
  assert.equal(bare('(Intro)'), 'intro');
  assert.equal(bare('Song [Remix] (Edit)'), 'song');
});
