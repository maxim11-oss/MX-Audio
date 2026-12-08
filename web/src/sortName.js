// Ein gemeinsamer Sortierschlüssel für alle Sortierungen im Client (getestet in test/sortName.test.js):
// SortName von Jellyfin, sonst der Name ohne führendes "The ", "A ", "Die ", "Der ", "Das ".
// Verglichen wird deutsch, mit Zahlen als Zahlen ("Album 2" vor "Album 10") und ohne Akzent-/Groß-Unterschied.
const ARTICLE = /^(the|a|die|der|das)\s+/i;
const COLLATOR = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

// text: Zeichenkette oder Objekt (Jellyfin: SortName/Name, eigene Einträge: sortName/name)
export function sortKey(text) {
  const own = typeof text === 'object' && text ? text.SortName || text.sortName : '';
  const name = typeof text === 'object' && text ? text.Name ?? text.name : text;
  const base = String(own || name || '').trim();
  const rest = base.replace(ARTICLE, '');
  return rest || base;
}

export const compareNames = (a, b) => COLLATOR.compare(sortKey(a), sortKey(b));

// Anfangsbuchstabe für die Buchstabenleiste, nach demselben Schlüssel: A bis Z, alles andere unter #
export function initialOfName(text) {
  const first = sortKey(text).normalize('NFD').charAt(0).toLocaleUpperCase('de');
  return first >= 'A' && first <= 'Z' ? first : '#';
}
