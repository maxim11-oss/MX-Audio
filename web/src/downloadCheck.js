// Ist ein heruntergeladener Titel vollständig? Reine Funktionen (getestet in test/downloadCheck.test.js), benutzt in offline.js.
//
// Anlass: Kann der Server gerade nicht umrechnen (Platte voll, Neustart), antwortet Jellyfin trotzdem mit 200 und schickt
// nichts oder nur den Anfang. Ohne Prüfung lag die leere Datei als „heruntergeladen“ da und spielte nie (24.11.2026:
// 163 leere Titel auf dem Tablet).

// Kleiner ist kein Titel, sondern eine leere Datei oder ein Fehlertext
export const EMPTY_BYTES = 8 * 1024;
// „Klein“ heißt MP3 mit festen 256 kbit/s, also 32 Byte je Millisekunde
const SMALL_BYTES_PER_MS = 32;
// Originaldateien sind unterschiedlich groß; weniger als 24 kbit/s hat aber keine
const ORIGINAL_BYTES_PER_MS = 3;
// Vollständige Dateien liegen bei 1,0, abgerissene fast immer weit darunter
const ENOUGH = 0.9;

// bytes: Größe der Kopie, durationMs: Länge laut Jellyfin, quality: 'small' | 'original'
//  'empty'  gar kein Titel: sofort verwerfen
//  'short'  zu klein für seine Länge: vermutlich abgerissen, neu laden
//  'ok'     passt, oder es lässt sich nicht beurteilen
export function copyState({ bytes, durationMs, quality }) {
  if (typeof bytes !== 'number') return 'ok';
  if (bytes < EMPTY_BYTES) return 'empty';
  if (!(durationMs > 0)) return 'ok';
  const expected = durationMs * (quality === 'original' ? ORIGINAL_BYTES_PER_MS : SMALL_BYTES_PER_MS);
  return bytes < expected * ENOUGH ? 'short' : 'ok';
}

// Eintrag der Download-Liste. checked: zweimal gleich groß geladen, also ist die Datei wirklich so
export const entryState = (entry) => {
  const state = copyState({ bytes: entry?.bytes, durationMs: entry?.track?.durationMs, quality: entry?.quality });
  return state === 'short' && entry.checked ? 'ok' : state;
};

// Nur Audio zählt; manche Server schicken ohne Angabe oder als bloße Daten
export const audioType = (type) => !type || /^(audio|video)\/|octet-stream/i.test(type);

// Abgleich beim Start (Audit 6): Liste und Ablage passen nicht immer zusammen. Konnte die Liste nicht gespeichert werden,
// liegt eine Datei im Speicher, die niemand kennt (belegt Platz). Ist eine Datei verschwunden (Speicher geleert), steht
// der Titel als heruntergeladen da und spielt doch vom Server.
// listed: Kennungen in der Liste, cached: Kennungen mit Datei im Cache Storage, mirrored: Kennungen mit Kopie im Ordner
//  orphans: Dateien ohne Eintrag (löschen), missing: Einträge ohne Datei (aus der Liste nehmen, neu laden)
export function reconcileIds(listed, cached, mirrored = []) {
  const inList = new Set(listed);
  const inCache = new Set(cached);
  const inFolder = new Set(mirrored);
  return {
    orphans: [...inCache].filter((id) => !inList.has(id)),
    missing: [...inList].filter((id) => !inCache.has(id) && !inFolder.has(id)),
  };
}
