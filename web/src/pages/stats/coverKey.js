// Namen vergleichbar machen, damit derselbe Künstler aus beiden Quellen zusammenfällt. Buchstaben und Ziffern jeder
// Schrift zählen, Akzente nicht („Björk“ = „Bjork“). Besteht ein Name nur aus Zeichen („!!!“), zählen die.
export const fold = (text) => {
  const lower = String(text || '').toLowerCase().trim();
  const letters = lower
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\ufe00-\ufe0f]/g, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}$]+/gu, ' ')
    .replace(/[$]/g, 's')
    .replace(/^ ?the /, '')
    .trim();
  return letters || lower;
};

// Schlüssel, unter dem ein nachgeladenes Bild zu einem Eintrag der Rangliste gehört. Mit Bibliotheks-Id (Jellyfin) gilt
// die Id, sonst Art, Name und Künstler: Zwei Titel „Intro“ von verschiedenen Künstlern, oder Album und Künstler
// „Queen“, bekommen so nie dasselbe Bild.
export function coverKey(kind, entry) {
  const id = entry.id || entry.item?.Id;
  if (id) return `${kind}|id|${id}`;
  return `${kind}|${fold(entry.name)}|${kind === 'artists' ? '' : fold(typeof entry.artist === 'object' ? entry.artist?.name : entry.artist)}`;
}
