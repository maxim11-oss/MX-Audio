// Reine Rechnung für die Spalte „Wiedergaben“ (useHeardPlays in heardPlays.js), ohne Browser testbar

// Antwort des Dienstes übernehmen oder das Bisherige behalten (Maxim 8.12.: „manchmal werden die Wiedergaben nicht
// angezeigt“). Ein Aussetzer (null, Fehler, keine Zahlen) darf Zahlen, die schon dastehen, nicht wegwischen.
// ids: Titel der Seite (Liste oder durch Komma getrennt). Eine Antwort zählt nur, wenn sie für mindestens einen davon
// eine Zahl hat: Der Dienst liefert jeden gefragten Titel mit (0 als Vorgabe), ein leeres Objekt ist ein Aussetzer.
export function keepPlays(old, data, ids) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return old;
  const list = typeof ids === 'string' ? ids.split(',').filter(Boolean) : ids;
  if (list && !list.some((id) => typeof data[id] === 'number')) return old;
  return data;
}

// Was die Seite zeigt: die Zahlen vom Dienst (server, null solange sie fehlen) und für Titel, die gerade gehört
// wurden, die Untergrenze aus der App (floor: Id → Zahl, die mindestens dastehen muss).
// Liefert { shown, floor }: shown die angezeigten Zahlen, floor die Untergrenzen, die noch gebraucht werden.
export function mergePlays(server, floor) {
  // Ohne Zahlen vom Dienst bleibt die Spalte leer: Eine Untergrenze von 1 wäre vor der ersten Antwort meist falsch
  if (!server) return { shown: null, floor };
  const shown = { ...server };
  const kept = {};
  for (const [id, least] of Object.entries(floor)) {
    // Das Größere gewinnt, damit die Zahl nie zurückspringt; hat der Dienst aufgeholt, wird die Untergrenze nicht mehr gebraucht
    shown[id] = Math.max(server[id] ?? 0, least);
    if ((server[id] ?? 0) < least) kept[id] = least;
  }
  return { shown, floor: kept };
}
