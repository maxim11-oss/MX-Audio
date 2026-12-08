// Namen und Titel vergleichbar machen (eine Funktion für dna.js, credits.js und genius.js).
// Klein, ohne Akzente, ohne Satzzeichen und Leerraum; alle Schriften bleiben erhalten (Buchstaben und Ziffern nach
// Unicode), damit „宇多田ヒカル“ oder „Σταύρος“ nicht zu einem leeren Schlüssel werden.

// Buchstaben, die sich nicht in Grundbuchstabe + Akzent zerlegen lassen
const SPECIAL = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ħ: 'h', ı: 'i', ĳ: 'ij', ŋ: 'ng', ŧ: 't', ς: 'σ' };
const SPECIAL_RE = new RegExp(`[${Object.keys(SPECIAL).join('')}]`, 'g');

export function fold(text) {
  const lower = String(text ?? '').toLowerCase();
  const key = lower
    .replace(SPECIAL_RE, (char) => SPECIAL[char])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    // Wieder zusammensetzen: Hangul und Kana mit Dakuten (ガ) bleiben so unterscheidbar
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}$¥]+/gu, '');
  // Nur Zeichen wie „!!!“ oder „???“: dann zählen die Zeichen selbst, nie ein leerer Schlüssel
  return key || lower.replace(/\s+/gu, '');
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
