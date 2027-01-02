// Der einzige Weg an localStorage: Lesen und Schreiben scheitern still (gesperrter oder voller Speicher stört nie).
// Text: storedText/storeText, alles andere: stored/store, Listen: storedList, löschen: forget.
// store, storeText und forget geben absichtlich nichts zurück: Viele Effekte reichen das Ergebnis an React weiter.
// Wer wissen muss, ob das Schreiben geklappt hat (offline.js, offlineReports.js, native/files.js), schreibt selbst.

// Was offline zu Ende gehört wurde und noch an Jellyfin (und damit Last.fm) muss
export const LATER_KEY = 'musikapp.laterReports';
// Konto und Server der letzten Anmeldung, wie server/music.js sie nennt. Jeder Eintrag trägt sie als account.
export const ACCOUNT_KEY = 'musikapp.account';
// signIn: gerade neu angemeldet. Sonst war das Konto schon vor dieser Fassung angemeldet: Ihm gehören die Einträge, die
// noch keines nennen. Nach einer neuen Anmeldung ist ihr Konto unbekannt: Sie bleiben liegen und gehen nicht hinaus.
export function noteAccount(account, signIn) {
  const before = storedText(ACCOUNT_KEY);
  if (!account || account === before) return;
  storeText(ACCOUNT_KEY, account);
  if (!before && !signIn) store(LATER_KEY, storedList(LATER_KEY).map((entry) => ({ account, ...entry })));
}
export function laterReport(body) {
  if (!(body.positionMs > 0)) return;
  try {
    const list = JSON.parse(localStorage.getItem(LATER_KEY) || '[]');
    list.push({ ...body, account: storedText(ACCOUNT_KEY) || undefined });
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
