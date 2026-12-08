// Lückenlos: Das nächste Deck startet kurz vor dem Ende des laufenden. Wie kurz davor, hängt davon ab, wie lange das
// Abspielen vom Aufruf bis zum ersten hörbaren Ton braucht; das ist von Gerät zu Gerät verschieden (PC wenige
// Millisekunden, Handy im Hintergrund deutlich mehr).

// Vorlauf, solange noch nichts gemessen ist (Sekunden)
export const GAPLESS_LEAD = 0.04;
// Grenzen für den Vorlauf: nie weniger als die alte feste Zeit, nie so viel, dass das Ende des Titels merklich fehlt
export const LEAD_MIN = GAPLESS_LEAD;
export const LEAD_MAX = 0.3;
// Gewicht der jüngsten Messung im gleitenden Mittelwert
const SMOOTHING = 0.3;

// Neuer Mittelwert der Startverzögerung (Sekunden). average: bisher, sample: neue Messung (Sekunden).
// Ausreißer (Gerät schlief, Laden dauerte) ziehen den Wert höchstens bis LEAD_MAX.
export function nextLead(average, sample) {
  if (!Number.isFinite(sample) || sample < 0) return average;
  const clamped = Math.min(LEAD_MAX, Math.max(LEAD_MIN, sample));
  return Math.min(LEAD_MAX, Math.max(LEAD_MIN, average + (clamped - average) * SMOOTHING));
}

// Das nächste Deck darf übernehmen, wenn es genug Daten für die Wiedergabe hat (HAVE_FUTURE_DATA). Sonst käme nach
// dem Ende des alten Titels Stille, bis es geladen ist.
export const deckReady = (deck) => deck.readyState >= 3;
