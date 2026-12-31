// Auf dem Handy gibt es keinen Datenordner. Was der Server-Teil sonst als Datei ablegt (Anmeldung,
// Einstellungen, Besetzungen), liegt hier im Speicher der App-Oberfläche. Ein Eintrag je Datei.
const PREFIX = 'musikapp.file:';
const cache = new Map();

export function readFile(file) {
  if (cache.has(file)) return cache.get(file);
  let text = null;
  try {
    text = localStorage.getItem(PREFIX + file);
  } catch {
    // Ohne Speicher gilt die Datei als nicht vorhanden
  }
  cache.set(file, text);
  return text;
}

// Der Server-Teil schreibt erst x.tmp und benennt dann um. Hier ist jedes Schreiben unteilbar: .tmp liegt nur im
// Arbeitsspeicher, geschrieben wird einmal, beim Umbenennen. Reicht der Platz nicht, gilt weiter der alte Stand.
export function writeFile(file, text) {
  try {
    if (!file.endsWith('.tmp')) localStorage.setItem(PREFIX + file, text);
    cache.set(file, text);
  } catch (err) {
    throw Object.assign(new Error(`${file} lässt sich nicht speichern: ${err.message}`), { code: 'ENOSPC' });
  }
}

export function removeFile(file) {
  cache.set(file, null);
  try {
    localStorage.removeItem(PREFIX + file);
  } catch {
    // nichts zu löschen
  }
}

// Der Ordner, den der Server-Teil als Datenordner bekommt
export const DATA_DIR = '/data';

// Adresse und Zugangsschlüssel von Jellyfin, wie sie server/store.js abgelegt hat
let parsed = { text: undefined, data: null };
export function jellyfinSession() {
  const text = readFile(`${DATA_DIR}/musikapp.json`);
  if (text !== parsed.text) {
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      // noch nicht angemeldet
    }
    parsed = { text, data };
  }
  const data = parsed.data;
  return data?.jellyfin?.token && data.server ? { server: data.server, token: data.jellyfin.token } : null;
}
