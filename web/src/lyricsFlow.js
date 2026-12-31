// Aufbereitung des Songtexts für die Anzeige. Rein, ohne React, damit es sich testen lässt.
import { activeLineAt } from './lyricsLine.js';

// Ab dieser Länge (Sekunden) ist eine Stelle ohne Gesang ein Zwischenspiel mit eigener Zeile, darunter nur ein Absatz
export const PAUSE_MIN = 4;
// Längere Zeilen stehen etwas kleiner, damit sie nicht das halbe Feld füllen
const LONG = 96;

const silent = (text) => !String(text || '').replace(/[♪♫🎵🎶]/gu, '').trim();

// lines: [{ at, text }] mit Zeiten, end: Länge des Titels in Sekunden (oder 0).
// Gibt [{ at, text, gap, long }] und für Zwischenspiele [{ at, pause: Sekunden, gap: false }] zurück. Kurze leere Zeilen
// fallen weg und machen aus der nächsten Zeile einen neuen Absatz (gap); die Zeile davor bleibt so lange stehen.
export function timedLines(lines, end = 0) {
  const out = [];
  let quiet = 0; // Beginn der Stille; vor der ersten Zeile ist das der Anfang des Titels
  let open = true;
  for (const line of lines) {
    if (silent(line.text)) {
      if (!open) {
        quiet = line.at;
        open = true;
      }
      continue;
    }
    let gap = false;
    if (open) {
      if (line.at - quiet >= PAUSE_MIN) out.push({ at: quiet, pause: line.at - quiet, gap: false });
      else gap = out.length > 0;
      open = false;
    }
    const text = line.text.trim();
    out.push({ at: line.at, text, gap, long: text.length > LONG });
  }
  if (!out.some((line) => line.text)) return [];
  if (open && end - quiet >= PAUSE_MIN) out.push({ at: quiet, pause: end - quiet, gap: false });
  return out;
}

// Songtext ohne Zeiten: leere Zeilen werden zu Absätzen
export function plainLines(lines) {
  const out = [];
  let gap = false;
  for (const { text } of lines) {
    if (silent(text)) gap = out.length > 0;
    else {
      out.push({ text: text.trim(), gap });
      gap = false;
    }
  }
  return out;
}

// Wie voll der n-te von drei Punkten eines Zwischenspiels ist (0 bis 1)
export const pauseDot = (line, position, n) => Math.min(1, Math.max(0, ((position - line.at) / line.pause) * 3 - n));

// Die Stelle im Titel kommt nur etwa viermal pro Sekunde. Dazwischen löst ein Wecker die nächste Zeile zur richtigen Zeit
// aus (early: { index, position }). Er gilt, bis die gemeldete Stelle nachzieht, und verfällt nach einem Sprung.
export function withEarly(lines, base, position, early, lead = 0.25) {
  const line = early && lines[early.index];
  if (!line || early.index <= base || position < early.position) return base;
  return line.at - lead - position < 0.6 ? early.index : base;
}

// Vorlauf wie in activeLineAt
const LEAD = 0.25;

// Die laufende Zeile als Speicher für useSyncExternalStore: get() liefert ihren Index (-1 davor oder ohne Zeiten), Bescheid
// gibt es bei jeder neuen Stelle und wenn der Wecker auf den Beginn der nächsten Zeile klingelt. progress: Speicher der Stelle
// (player/progress.js). early: Ablage der vorgezogenen Zeile; sie überdauert eine Pause.
export function lineStore(progress, { lines, synced }, playing, early) {
  return {
    get() {
      if (!synced) return -1;
      const { position } = progress.get();
      const base = activeLineAt(lines, position, LEAD);
      return early.current?.lines === lines ? withEarly(lines, base, position, early.current, LEAD) : base;
    },
    subscribe(listener) {
      if (!synced) return () => {};
      let timer;
      let position;
      const arm = () => {
        clearTimeout(timer);
        ({ position } = progress.get());
        const index = activeLineAt(lines, position, LEAD) + 1;
        if (!playing || !lines[index]) return;
        const wait = (lines[index].at - LEAD - position) * 1000;
        // Weiter weg kommt vorher noch eine neue Stelle
        if (wait > 600) return;
        const from = position;
        timer = setTimeout(() => {
          early.current = { lines, index, position: from };
          listener();
        }, wait);
      };
      arm();
      const off = progress.subscribe(() => {
        // Nur die Dauer hat sich geändert: Der Wecker läuft weiter, neu gestellt käme er zu spät
        if (Object.is(progress.get().position, position)) return;
        arm();
        listener();
      });
      return () => {
        off();
        clearTimeout(timer);
      };
    },
  };
}
