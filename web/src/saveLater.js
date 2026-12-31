// Speichern ohne den Haupt-Thread zu stören: Schreibvorgänge warten auf eine Leerlaufphase und werden
// zusammengelegt; unveränderter Inhalt wird gar nicht erst geschrieben.

import { sleep } from './util.js';

// Führt fn in einer Leerlaufphase aus (spätestens nach timeout ms), sonst nach fallback ms; gibt die Absage zurück
export function idleLater(fn, timeout = 2000, fallback = 300) {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(fn, { timeout });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(fn, fallback);
  return () => clearTimeout(id);
}

// Kurze Pause zwischen zwei Abfragen eines Hintergrundlaufs, danach erst in der nächsten Leerlaufphase weiter
export const breather = () => sleep(400).then(() => new Promise((resolve) => idleLater(resolve, 3000, 0)));

// Ein Schreiber für einen Text: plan() merkt vor (jeder neue Plan ersetzt den alten), geschrieben wird einmal im
// Leerlauf, flush() schreibt sofort (z. B. beim Verlassen der Seite). Der Text entsteht erst beim Schreiben
// (build liefert ihn) und wird nur geschrieben, wenn er sich vom zuletzt geschriebenen unterscheidet.
export function createLazyWriter(write, later = idleLater) {
  let build = null;
  let cancel = null;
  let lastText = null;
  const run = () => {
    cancel = null;
    if (!build) return;
    const text = build();
    build = null;
    if (text === lastText) return;
    lastText = text;
    write(text);
  };
  return {
    plan(builder) {
      build = builder;
      cancel?.();
      cancel = later(run);
    },
    flush() {
      cancel?.();
      cancel = null;
      run();
    },
  };
}

// Schreibt einen Text nur, wenn er sich geändert hat
export function createChangeWriter(write) {
  let lastText = null;
  return (text) => {
    if (text === lastText) return false;
    lastText = text;
    write(text);
    return true;
  };
}
