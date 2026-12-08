// Fehlertext für Hinweise: eigene deutsche Texte der App kommen durch, rohe Netz- und Serverfehler
// („Failed to fetch“, „Unauthorized“, „TypeError: …“) werden verständlich ersetzt.
const NETWORK = /failed to fetch|networkerror|network request|network connection|load failed|err_internet|err_network|err_connection|econn|enotfound|etimedout|timed? ?out|abort/i;
const TECHNICAL = /unauthori[sz]ed|forbidden|not found|bad request|bad gateway|internal server|service unavailable|gateway|unexpected token|is not valid json|^\w*error\b|^https? ?\d{3}|^\d{3}\b|undefined|\bnull\b/i;

export function friendlyError(err, fallback = 'Das hat nicht geklappt.') {
  const text = String(err?.message ?? err ?? '').trim();
  if (!text) return fallback;
  if (NETWORK.test(text) || err?.name === 'AbortError' || err?.name === 'TimeoutError') return 'Keine Verbindung. Versuch es gleich noch einmal.';
  if (TECHNICAL.test(text)) return fallback;
  return text;
}
