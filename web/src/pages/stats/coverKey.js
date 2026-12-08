// Namen vergleichbar machen, damit derselbe Künstler aus beiden Quellen zusammenfällt
export const fold = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9а-яё$]+/g, ' ')
    .replace(/[$]/g, 's')
    .replace(/^the /, '')
    .trim();

// Schlüssel, unter dem ein nachgeladenes Bild zu einem Eintrag der Rangliste gehört. Mit Bibliotheks-Id (Jellyfin) gilt
// die Id, sonst Art, Name und Künstler: Zwei Titel „Intro“ von verschiedenen Künstlern, oder Album und Künstler
// „Queen“, bekommen so nie dasselbe Bild.
export function coverKey(kind, entry) {
  const id = entry.id || entry.item?.Id;
  if (id) return `${kind}|id|${id}`;
  return `${kind}|${fold(entry.name)}|${kind === 'artists' ? '' : fold(typeof entry.artist === 'object' ? entry.artist?.name : entry.artist)}`;
}
