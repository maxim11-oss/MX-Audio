// Startreihenfolge: Beim Öffnen der App soll zuerst der erste Bildschirm kommen (Startseite mit ihren Covern, oder was
// der zuletzt offene Reiter braucht). Alles, was dafür nicht nötig ist, wartet hinter afterFirstScreen(): Der Browser
// hält nur wenige Verbindungen je Server offen, und jede frühe Nebenabfrage verzögert sonst sogar Cover aus dem
// Zwischenspeicher. Spätestens nach WAIT_MS gilt der erste Bildschirm als fertig, damit nichts ausbleibt.

import { useEffect, useState } from 'react';

export const WAIT_MS = 2500;

// Ein Tor: wird mit open() geöffnet oder nach maxMs von selbst
export function createGate(maxMs = WAIT_MS) {
  let opened = false;
  let resolve = () => {};
  const promise = new Promise((done) => {
    resolve = done;
  });
  const timer = setTimeout(open, maxMs);
  // Ein wartender Zeitgeber soll kein Programm (etwa einen Test) am Beenden hindern
  timer.unref?.();
  function open() {
    if (opened) return;
    opened = true;
    clearTimeout(timer);
    resolve();
  }
  return { promise, open, isOpen: () => opened };
}

const gate = createGate();
// Erfüllt, sobald die Startansicht ihren ersten Bildschirm hat (oder nach 2,5 s)
export const afterFirstScreen = () => gate.promise;
export const firstScreenReached = () => gate.isOpen();
// Die Startansicht meldet: erster Bildschirm steht
export const firstScreenDone = () => gate.open();

// Wie afterFirstScreenIn, als Promise (ms nach dem Tor). Steht der erste Bildschirm schon, gilt keine Wartezeit mehr:
// Später geöffnete Ansichten (Künstler, Albumspalte, Besetzung) sollen nicht bei jedem Öffnen warten.
export const afterFirstScreenDelay = (ms) => (gate.isOpen() ? Promise.resolve() : gate.promise.then(() => new Promise((resolve) => setTimeout(resolve, ms))));

// Nach dem Tor noch ms warten, damit das Nachladen gestaffelt kommt. Liefert eine Funktion, die den Lauf abbricht.
export function afterFirstScreenIn(ms, fn) {
  let cancelled = false;
  let timer = 0;
  gate.promise.then(() => {
    if (cancelled) return;
    timer = setTimeout(() => !cancelled && fn(), ms);
  });
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

// Sind alle Cover im sichtbaren Bereich fertig (geladen oder fehlgeschlagen)? Cover außerhalb brauchen den ersten
// Bildschirm nicht (sie laden ohnehin erst beim Scrollen).
export function visibleCoversSettled(doc = document, view = window) {
  const height = view.innerHeight || 0;
  const width = view.innerWidth || 0;
  for (const img of doc.querySelectorAll('img.cover')) {
    const box = img.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    if (box.bottom <= 0 || box.top >= height || box.right <= 0 || box.left >= width) continue;
    if (!img.complete) return false;
  }
  return true;
}

// Meldet den ersten Bildschirm, sobald die sichtbaren Cover fertig sind (prüft alle 100 ms; das Tor öffnet sonst
// ohnehin nach WAIT_MS). Liefert eine Funktion, die das Prüfen beendet.
export function firstScreenWhenCoversSettled(minMs = 0) {
  const started = Date.now();
  const check = () => {
    if (gate.isOpen()) return clearInterval(timer);
    if (Date.now() - started >= minMs && visibleCoversSettled()) {
      clearInterval(timer);
      gate.open();
    }
  };
  const timer = setInterval(check, 100);
  return () => clearInterval(timer);
}

// Für Teile einer Ansicht, die erst nach dem ersten Bildschirm erscheinen sollen (sie laden dann auch erst ihre Daten)
export function useAfterFirstScreen(ms = 0) {
  const [late, setLate] = useState(() => firstScreenReached() && ms === 0);
  useEffect(() => {
    if (late) return undefined;
    let alive = true;
    afterFirstScreenDelay(ms).then(() => alive && setLate(true));
    return () => {
      alive = false;
    };
  }, [late, ms]);
  return late;
}
