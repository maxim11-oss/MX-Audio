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

// Für die zweite Suche zusätzlich Satzzeichen als Wortgrenzen lesen. Die kompakte Form
// findet auch AC/DC über „acdc“ und Blink-182 über „blink182“.
export function searchName(value) {
  const text = foldText(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return { text, compact: text.replace(/ /g, ''), words: text.split(' ') };
}

// Genau ein zusätzliches, fehlendes, ersetztes oder mit dem Nachbarn vertauschtes Zeichen.
function oneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  if (b.length > a.length) return a.slice(i) === b.slice(i + 1);
  if (i === a.length) return false;
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

export function scoreSearchName(name, query) {
  if (!query.compact || !name.compact) return null;
  if (name.text === query.text || name.compact === query.compact) return 0;
  if (name.text.startsWith(query.text) || (query.compact.length >= 4 && name.compact.startsWith(query.compact))) return 1;
  if (name.text.includes(query.text)) return 2;

  // Zahlen (z. B. Albumjahre) und sehr kurze Begriffe matchen nur ohne Tippfehler.
  if (query.compact.length < 4 || !/\p{L}/u.test(query.text)) return null;
  if (oneEdit(name.compact, query.compact)) return 3;
  const count = query.words.length;
  for (let start = 0; start + count <= name.words.length; start++) {
    const part = name.words.slice(start, start + count).join('');
    if (oneEdit(part, query.compact)) return 4;
  }
  return null;
}

export function fuzzySearchScore(name, term) {
  return scoreSearchName(searchName(name), searchName(term));
}
