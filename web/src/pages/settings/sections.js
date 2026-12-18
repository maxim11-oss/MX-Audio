// Bereiche der Einstellungen, der zuletzt offene Bereich und die Suche
// Gespeichert wird wie vorher: dieselben Handler, dieselben Schlüssel (musikapp.crossfade, …).

// Nach Wichtigkeit: Konto und Profil, dann was man täglich braucht, ganz unten Programm und Technik
export const SECTIONS = [
  ['accounts', 'Konto und Server'],
  ['profile', 'Profil'],
  ['playback', 'Wiedergabe und Klang'],
  ['look', 'Darstellung'],
  ['offline', 'Offline und Speicher'],
  ['privacy', 'Freunde'],
  ['services', 'Verbundene Dienste'],
  ['app', 'App'],
];
export const SECTION_KEY = 'musikapp.settingsSection';

export const readSection = () => {
  try {
    const saved = localStorage.getItem(SECTION_KEY);
    return SECTIONS.some(([id]) => id === saved) ? saved : null;
  } catch {
    return null;
  }
};

// Für die Suche: klein, ohne Akzente und Umlautpunkte („Überblenden“ findet man auch mit „uberblenden“)
export const fold = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
