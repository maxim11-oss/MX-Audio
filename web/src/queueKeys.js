// Schlüssel je Zeile einer Warteschlange: der Titel samt „der wievielte davon“. Mit der Stelle im Schlüssel wären nach
// jedem Weiter, Entfernen und Verschieben alle Zeilen neue Elemente (jedes Cover lädt neu, die Liste zuckt).
export function queueKeys(tracks) {
  const seen = new Map();
  return tracks.map((t) => {
    const n = (seen.get(t.id) || 0) + 1;
    seen.set(t.id, n);
    return `${t.id}:${n}`;
  });
}
