// Schlüssel je Zeile einer Warteschlange. Mit der Stelle im Schlüssel wären nach jedem Weiter, Entfernen und Verschieben
// alle Zeilen neue Elemente (jedes Cover lädt neu, die Liste zuckt). Einträge der eigenen Warteschlange haben eine
// eigene Kennung (qid, queueEntries.js), auch wenn derselbe Titel mehrmals drinsteht; Listen ohne qid (etwa die eines
// anderen Geräts) bekommen den Titel samt „der wievielte davon“.
export function queueKeys(tracks) {
  const seen = new Map();
  return tracks.map((t) => {
    if (t.qid) return t.qid;
    const n = (seen.get(t.id) || 0) + 1;
    seen.set(t.id, n);
    return `${t.id}:${n}`;
  });
}
