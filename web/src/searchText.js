// Gemeinsame Vergleichsform für Suche, Rangfolge und Sortierung (getestet in test/searchRank.test.js):
// Kleinschreibung, Akzente weg ("Beyoncé" = "beyonce"), dazu Buchstaben, die sich nicht zerlegen lassen
// (ß→ss, ø→o, æ→ae, ł→l, đ→d, œ→oe).
const SPECIAL = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ħ: 'h' };

export function foldText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/[ßøæœłđðþħ]/g, (c) => SPECIAL[c])
    .replace(/\s+/g, ' ')
    .trim();
}

// Rangstufe eines Namens zum Suchbegriff: 0 genau gleich, 1 beginnt damit, 2 enthält es, sonst null
export function matchScore(name, term) {
  const q = foldText(term);
  if (!q) return null;
  const n = foldText(name);
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  return n.includes(q) ? 2 : null;
}
