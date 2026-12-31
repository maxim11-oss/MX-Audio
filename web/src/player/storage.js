// Der einzige Weg an localStorage: Lesen und Schreiben scheitern still (gesperrter oder voller Speicher stört nie).
// Text: storedText/storeText, alles andere: stored/store, Listen: storedList, löschen: forget.
// store, storeText und forget geben absichtlich nichts zurück: Viele Effekte reichen das Ergebnis an React weiter.
// Wer wissen muss, ob das Schreiben geklappt hat (offline.js, offlineReports.js, native/files.js), schreibt selbst.

// Was offline zu Ende gehört wurde und noch an Jellyfin (und damit Last.fm) muss
export const LATER_KEY = 'musikapp.laterReports';
export function laterReport(body) {
  if (!(body.positionMs > 0)) return;
  try {
    const list = JSON.parse(localStorage.getItem(LATER_KEY) || '[]');
    list.push(body);
    localStorage.setItem(LATER_KEY, JSON.stringify(list));
  } catch {
    // Ohne Speicher geht diese Meldung verloren
  }
}

export const stored = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
};
// Reiner Text (keine JSON-Zeichenkette), zum Beispiel eine Kennung oder ein Bild als Data-URL
export const storedText = (key, fallback = null) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};
export const forget = (key) => {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nichts zu löschen, wenn der Speicher gesperrt ist
  }
};
export const storeText = (key, text) => {
  try {
    localStorage.setItem(key, text);
  } catch {
    // Voller oder gesperrter Speicher darf die Wiedergabe nicht stören
  }
};
export const store = (key, value) => storeText(key, JSON.stringify(value));
// Eine gespeicherte Liste. Alles andere (nichts da, kaputt, kein Array) ist eine leere Liste.
export const storedList = (key) => {
  const value = stored(key, null);
  return Array.isArray(value) ? value : [];
};
