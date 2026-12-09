// Macht aus einem Fehler einen Satz für die Anzeige. Texte aus api.js (ApiError) und eigene deutsche Meldungen
// gehen durch; Fehler der Netzschicht ("Failed to fetch", "Load failed") und englische Technik-Texte nicht.
const NETWORK = /failed to fetch|networkerror|load failed|network request failed|network error|err_|timeout|timed out|aborted/i;
// Kennungen wie "social_unavailable" sind für Programme gedacht, nicht für Leute
const CODE = /^[a-z0-9_.:-]+$/i;
// Bekannte Technik- und Statustexte (englisch): JavaScript-Fehler, HTTP-Statuswörter, JSON- und Verbindungsfehler
const TECHNICAL =
  /^\w*(error|exception)\b|\b(undefined|null|nan)\b|not a function|cannot read|unexpected (token|end)|\bjson\b|\b(http|status)\b ?\d|^\d{3}\b|internal server error|bad (gateway|request)|service unavailable|gateway time|not found|forbidden|unauthori[sz]ed|too many requests|econn|enotfound|\bat .+\(.*\)|\b(the|failed|cannot|invalid|unable|could not|something went wrong|please)\b/i;

export function friendly(error, fallback = 'Das hat nicht geklappt.') {
  const text = String(error?.message ?? error ?? '').trim();
  if (!text) return fallback;
  if (NETWORK.test(text) || error?.name === 'AbortError' || error?.name === 'TimeoutError') return typeof navigator !== 'undefined' && navigator.onLine === false ? 'Keine Verbindung zum Netzwerk.' : 'Keine Verbindung. Versuch es gleich noch einmal.';
  if (CODE.test(text)) return fallback;
  if (TECHNICAL.test(text) && !/[äöüß]/i.test(text)) return fallback;
  // Alles andere gilt als Satz, wenn es wie einer aussieht: mehrere Wörter, kurz, ohne Zeilenumbruch
  return /\s/.test(text) && text.length <= 240 && !text.includes('\n') ? text : fallback;
}
