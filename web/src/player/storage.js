// Kleine Helfer für den lokalen Speicher des Players (Einstellungen, Nachmeldungen)

// Was offline zu Ende gehört wurde und noch an Jellyfin (und damit Last.fm) muss
export const LATER_KEY = 'musikapp.laterReports';
export function laterReport(body) {
  try {
    const list = JSON.parse(localStorage.getItem(LATER_KEY) || '[]');
    list.push(body);
    localStorage.setItem(LATER_KEY, JSON.stringify(list.slice(-300)));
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
export const storeText = (key, text) => {
  try {
    localStorage.setItem(key, text);
  } catch {
    // Voller oder gesperrter Speicher darf die Wiedergabe nicht stören
  }
};
export const store = (key, value) => storeText(key, JSON.stringify(value));