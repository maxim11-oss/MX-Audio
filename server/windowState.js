import fs from 'node:fs';

// Gemerkter Stand des Programmfensters (window.json): Größe, Lage, maximiert, dazu Farbe des Symbols, Discord
// und Fernbedienung. main.js liest und schreibt ihn nur hierüber.

// Alles außer einem Objekt (leere, halbe oder fremde Datei) zählt als „nichts gemerkt“
export function readState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
  } catch {
    return {};
  }
}

// Erst daneben schreiben, dann tauschen: Ein Absturz mitten im Schreiben lässt den alten Stand stehen
export function writeState(file, state) {
  const temp = `${file}.neu`;
  fs.writeFileSync(temp, JSON.stringify(state));
  fs.renameSync(temp, file);
}

// Lage und Größe für den Bildschirm mit der Arbeitsfläche area; null: Standardgröße nehmen.
// Ein Fenster vom Fernseher, der nicht mehr dran ist, darf auf dem kleineren Bildschirm nicht überstehen.
export function fitBounds(bounds, area) {
  if (![bounds?.x, bounds?.y, bounds?.width, bounds?.height].every(Number.isFinite)) return null;
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const visible = bounds.x < right - 100 && bounds.x + bounds.width > area.x + 100 && bounds.y >= area.y - 10 && bounds.y < bottom - 100;
  if (!visible) return null;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    x: width < bounds.width ? area.x : bounds.x,
    y: height < bounds.height ? area.y : bounds.y,
    width,
    height,
  };
}

// Antwort der Oberfläche oder nach ms der Ersatz: Eine hängende Anzeige antwortet nie
export function answerWithin(promise, ms, fallback) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
