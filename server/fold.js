// Namen und Titel vergleichbar machen (eine Funktion für dna.js, credits.js und genius.js).
// Klein, ohne Akzente, ohne Satzzeichen und Leerraum; alle Schriften bleiben erhalten (Buchstaben und Ziffern nach
// Unicode), damit „宇多田ヒカル“ oder „Σταύρος“ nicht zu einem leeren Schlüssel werden.

// Buchstaben, die sich nicht in Grundbuchstabe + Akzent zerlegen lassen
const SPECIAL = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ħ: 'h', ı: 'i', ĳ: 'ij', ŋ: 'ng', ŧ: 't', ς: 'σ' };
const SPECIAL_RE = new RegExp(`[${Object.keys(SPECIAL).join('')}]`, 'g');

// Dieselben Namen und Titel werden beim Aufbau des SongDNA-Index tausendfach gefaltet (jeder Künstler je Titel):
// Ergebnisse merken, bei Überlauf leeren. Reines ASCII (die meisten Titel) geht ohne normalize und Unicode-Regex.
const CACHE_MAX = 50000;
const cache = new Map();
// eslint-disable-next-line no-control-regex -- gewollt: der ganze ASCII-Bereich
const ASCII = /^[\x00-\x7f]*$/;

function compute(text) {
  const lower = text.toLowerCase();
  // ASCII: kein Akzent, kein Sonderbuchstabe, NFKD und NFC ändern nichts; \p{L}\p{N} sind dort a-z und 0-9
  const key = ASCII.test(text)
    ? lower.replace(/[^a-z0-9$]+/g, '')
    : lower
        .replace(SPECIAL_RE, (char) => SPECIAL[char])
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        // Wieder zusammensetzen: Hangul und Kana mit Dakuten (ガ) bleiben so unterscheidbar
        .normalize('NFC')
        .replace(/[^\p{L}\p{N}$¥]+/gu, '');
  // Nur Zeichen wie „!!!“ oder „???“: dann zählen die Zeichen selbst, nie ein leerer Schlüssel
  return key || lower.replace(/\s+/gu, '');
}

export function fold(text) {
  const input = String(text ?? '');
  let result = cache.get(input);
  if (result === undefined) {
    result = compute(input);
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(input, result);
  }
  return result;
}

// Titel ohne Klammerzusätze („Song (Live)“ → „song“). Besteht der Titel nur aus einer Klammer („(Intro)“), zählt er ganz.
export function bare(title) {
  let text = String(title ?? '');
  const original = text;
  for (let before; before !== text; ) {
    before = text;
    text = text.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ');
  }
  return fold(text) || fold(original);
}
