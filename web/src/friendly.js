// Macht aus einem Fehler einen Satz für die Anzeige. Texte aus api.js (ApiError) und eigene deutsche Meldungen
// gehen durch; Fehler der Netzschicht ("Failed to fetch", "Load failed") und englische Technik-Texte nicht.
const NETWORK = /failed to fetch|networkerror|load failed|network request failed|network error|err_|timeout|timed out|aborted/i;
// Kennungen wie "social_unavailable" sind für Programme gedacht, nicht für Leute
const CODE = /^[a-z0-9_.:-]+$/i;
const GERMAN = /[äöüßÄÖÜ]|\b(nicht|kein|keine|der|die|das|und|ist|du|dein|deine|bitte|noch|wieder|gerade)\b/i;

export function friendly(error, fallback = 'Das hat nicht geklappt.') {
  const text = String(error?.message ?? error ?? '').trim();
  if (!text) return fallback;
  if (NETWORK.test(text) || error?.name === 'AbortError' || error?.name === 'TimeoutError') return typeof navigator !== 'undefined' && navigator.onLine === false ? 'Keine Verbindung zum Netzwerk.' : 'Keine Verbindung. Versuch es gleich noch einmal.';
  if (CODE.test(text) && !text.includes(' ')) return fallback;
  return GERMAN.test(text) ? text : fallback;
}
