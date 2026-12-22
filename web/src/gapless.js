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

// Das Vorladen dieses Titels ist gescheitert (das Element meldet einen Fehler, bevor es übernommen hat)
export const preloadFailed = (deck, id) => deck.dataset.track === id && Boolean(deck.error);

// Beim Übergang hat das neue Deck nicht angefangen (play() abgelehnt). Was jetzt? Vorher schaltete die App trotzdem um:
// Der neue Titel stand da und galt als laufend, blieb aber stumm.
//  current:    das Deck ist noch das spielende, und seit dem Übergang kam kein anderer Titel und kein Video
//  wants:      die Wiedergabe soll laufen (keine Pause dazwischen)
//  paused:     das Deck steht wirklich (ein späterer Anlauf läuft nicht schon)
//  mediaError: das Element meldet selbst einen Fehler; darum kümmert sich die Störungsbehandlung (onError)
//  hasSrc:     die Quelle ist gesetzt (heruntergeladene Titel kommen einen Augenblick später und starten dann selbst)
//  tries:      wie oft schon neu angestoßen
// Antwort: 'nothing', 'blocked' (der Browser will eine Berührung), 'retry' (einmal neu anstoßen) oder 'halt'
// (aufgeben und ehrlich anhalten)
export function handoverStep({ error, current, wants, paused, mediaError, hasSrc, tries }) {
  if (!current || !wants || !paused || mediaError) return 'nothing';
  if (error?.name === 'NotAllowedError') return 'blocked';
  if (!hasSrc) return 'nothing';
  return tries < 1 ? 'retry' : 'halt';
}
