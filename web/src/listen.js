import { temporary } from './player/offlineReports.js';

// Gehörte Zeit eines Titels. Zählt die tatsächlich gelaufene Zeit, nicht die Stelle: Wer auf 95 % spult, hat den Titel
// nicht gehört (heard.js wendet die Regel auf diese Zeit an).

// Ein Schritt zwischen zwei Meldungen des Players zählt, wenn er klein ist. Größere Sprünge sind Spulen oder
// Rückwärtsspringen. Meldet ein gedrosselter Hintergrund-Tab nur selten, ist auch ein großer Schritt gelaufene Zeit,
// solange die Uhr genauso viel vergangen ist.
export const MAX_STEP = 2;

// Gelaufene Zeit eines Titels aus den Stellen, die der Player meldet (timeupdate). Alle Zeiten in Sekunden;
// now: Uhr in Millisekunden (performance.now), nur für die Hintergrund-Ausnahme.
export function createListened() {
  let last = null;
  let lastClock = 0;
  let total = 0;
  return {
    tick(position, now = 0) {
      if (last !== null && Number.isFinite(position)) {
        const step = position - last;
        const clock = (now - lastClock) / 1000;
        if (step > 0 && (step <= MAX_STEP || (now > 0 && step <= clock * 1.1 + 0.25))) total += step;
      }
      last = Number.isFinite(position) ? position : null;
      lastClock = now;
    },
    // Spulen, Pause, neuer Anlauf: Die nächste Stelle gibt nur den neuen Ausgangspunkt
    jump() {
      last = null;
    },
    get seconds() {
      return total;
    },
  };
}

// Wie lange der Titel als gelaufen gilt, wenn er gemeldet wird.
// listened: gehörte Sekunden, position: Stelle jetzt, length: Länge des Titels, finished: lief von selbst bis ans
// Ende und wird gerade ausgeblendet. Dann fehlt höchstens die Überblendzeit: Die Stelle liegt vor dem Ende, der Rest
// wäre noch gelaufen. Weiter vorn gespult zählt der Rest trotzdem nicht, denn er steckt nicht in listened.
export function playedSeconds({ listened, position, length, finished }) {
  if (!finished || !length) return listened;
  return listened + Math.max(0, length - position);
}

// Meldung beim Schließen des Fensters. Eine normale Anfrage bricht mit der Seite ab; fetch mit keepalive darf sie
// überleben. In der Android-App läuft der Server-Teil in der Seite selbst und das Netz geht nicht mehr: Dort wird die
// Meldung gemerkt und beim nächsten Start nachgemeldet.
export function reportOnClose(body, { native, send, later }) {
  if (native) return later(body);
  try {
    send('/api/music/report/stop', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })?.then?.((response) => {
      if (response && !response.ok && temporary(response.status)) later(body);
    }, () => later(body));
  } catch {
    later(body);
  }
}
