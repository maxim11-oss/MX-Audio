// Platz und Fehlerarten beim Herunterladen. Reine Funktionen (getestet in test/downloadSpace.test.js), benutzt in offline.js.
//
// Anlass: Eine Datei liegt komplett im Speicher (Blob), bevor sie abgelegt wird. Fehlt der Platz, landete das im
// allgemeinen catch, und jeder weitere Titel scheiterte genauso. Jetzt wird vorher geprüft, der Mangel an Platz von
// Netzfehlern getrennt erkannt und die Warteschlange angehalten.

// Reserve, die frei bleiben soll (Cover, Liste, Wiedergabe-Zwischenspeicher)
export const RESERVE_BYTES = 50 * 1024 * 1024;
// „Klein“ ist MP3 mit festen 256 kbit/s (32 Byte je Millisekunde); Originale sind meist FLAC, großzügig geschätzt
const SMALL_BYTES_PER_MS = 32;
const ORIGINAL_BYTES_PER_MS = 100;

// Geschätzte Größe eines Titels in Byte: Größe aus den Jellyfin-Daten (track.size), sonst aus der Länge
export function estimateBytes(track, quality) {
  if (track?.size > 0) return track.size;
  const ms = track?.durationMs;
  if (!(ms > 0)) return 0;
  return Math.round(ms * (quality === 'original' ? ORIGINAL_BYTES_PER_MS : SMALL_BYTES_PER_MS));
}

// free: freie Byte (oder null/undefined, wenn der Browser sie nicht nennt: dann gilt "genug")
export function hasSpace({ free, needed, reserve = RESERVE_BYTES }) {
  if (!Number.isFinite(free)) return true;
  return free >= (needed || 0) + reserve;
}

// Freier Platz aus navigator.storage.estimate(): quota - usage
export function freeBytes(estimate) {
  if (!estimate || !(estimate.quota > 0) || !Number.isFinite(estimate.usage)) return null;
  return Math.max(0, estimate.quota - estimate.usage);
}

// 'space'   kein Platz (Quota, Laufwerk voll)
// 'network' Verbindung weg, Zeitüberschreitung, Abbruch
// 'server'  Jellyfin antwortet mit einem Fehler oder schickt keine Musik
// 'other'   alles andere
export function classifyDownloadError(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || error || '');
  if (name === 'QuotaExceededError' || error?.code === 22 || error?.code === 1014 || error?.code === 'ENOSPC') return 'space';
  if (/quota|no space|not enough space|enospc|disk full|storage full|speicher(platz)? (ist )?voll|kein platz/i.test(message)) return 'space';
  if (name === 'AbortError' || name === 'TimeoutError' || /failed to fetch|networkerror|load failed|network request|network connection|timed? ?out|aborted|offline|err_internet|err_network|err_connection/i.test(message) || (name === 'TypeError' && /fetch/i.test(message))) return 'network';
  if (/^Jellyfin meldet|keine Musik|leere Datei|abgerissen|Nicht bei Jellyfin/.test(message)) return 'server';
  return 'other';
}

// Wartezeit vor dem nächsten Versuch: verdoppelt sich je Fehlschlag (15 s … 10 min), dazu ein Zufallsanteil bis ±25 %,
// damit nicht alle Geräte nach einem Serverausfall gleichzeitig anklopfen. random: Zahl in [0, 1)
export function backoffDelay(attempt, { base = 15000, max = 10 * 60 * 1000, random = Math.random } = {}) {
  const n = Math.max(0, Math.floor(attempt) || 0);
  const wait = Math.min(max, base * 2 ** Math.min(n, 20));
  return Math.round(wait * (0.75 + random() * 0.5));
}

export const NO_SPACE_TEXT = 'Kein Speicherplatz mehr, Downloads angehalten';
