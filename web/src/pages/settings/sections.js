// Bereiche der Einstellungen, der zuletzt offene Bereich und die Suche
// Gespeichert wird wie vorher: dieselben Handler, dieselben Schlüssel (musikapp.crossfade, …).

// Nach Wichtigkeit: Konto und Profil, dann was man täglich braucht, ganz unten Programm und Technik.
// Dritter Wert: worum es im Bereich geht (am PC unter dem Namen in der Leiste und über dem Inhalt).
// „Updates und Neues“ steht am PC als Versionskarte unten in der Leiste, am Handy ganz am Ende.
export const SECTIONS = [
  ['accounts', 'Konto und Server', 'Jellyfin, Musik anfragen und importieren'],
  ['profile', 'Profil', 'Dein Bild für Freunde'],
  ['playback', 'Wiedergabe und Klang', 'Überblenden, Lautstärke, Weiterspielen'],
  ['look', 'Darstellung', 'Farben, Player und App-Symbol'],
  ['offline', 'Offline und Speicher', 'Downloads und Musik auf diesem Gerät'],
  ['privacy', 'Freunde', 'Was Freunde von dir sehen'],
  ['services', 'Verbundene Dienste', 'Lidarr, Last.fm, Spotify, Discord'],
  ['app', 'App', 'Start, Fernbedienung, Fehlersuche'],
  ['news', 'Updates und Neues', 'Version, Updates und was neu ist'],
];
export const NEWS_SECTION = 'news';

// Am PC stehen die Einträge eines Bereichs in Gruppen (Karten mit kleiner Überschrift). Einträge ohne Gruppe hängen
// an der Gruppe davor; steht ganz oben keine, bekommt die erste Karte keine Überschrift.
export const ENTRY_GROUPS = {
  jellyfin: 'Verbindung',
  request: 'Musik holen',
  crossfade: 'Klang',
  similar: 'Weiterspielen',
  background: 'Fenster',
  theme: 'Farben',
  'cover-colors': 'Großer Player',
  'app-icon': 'Symbol',
  pc: 'Auf diesem PC',
  quality: 'Herunterladen',
  keep: 'Speicher',
  clear: 'Speicher',
  lidarr: 'Konten',
  spotify: 'Spotify',
  discord: 'Discord',
  autostart: 'Programm',
  remote: 'Programm',
  errors: 'Fehlersuche',
  whatsnew: 'Was ist neu',
};

// Einträge eines Bereichs in Gruppen teilen: [{ name, list }]
export function groupEntries(list) {
  const groups = [];
  for (const entry of list) {
    const name = ENTRY_GROUPS[entry.id];
    const last = groups[groups.length - 1];
    if (last && (!name || name === last.name)) last.list.push(entry);
    else groups.push({ name: name || '', list: [entry] });
  }
  return groups;
}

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
