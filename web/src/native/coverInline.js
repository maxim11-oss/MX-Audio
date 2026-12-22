// Cover für Benachrichtigung, Sperrbildschirm und Widgets als Data-URL (android.js). Das Plugin lädt Adressen selbst nur
// mit einer nackten Anfrage ohne Zeitgrenze; deshalb holt die Oberfläche das Bild.
//   load(url, signal): liefert die Data-URL oder scheitert
// inline(url) gibt die Data-URL zurück, bei schnellem Fehlschlag die Adresse (dann soll es das Plugin versuchen) und
// null, wenn die Zeitgrenze abgelaufen ist. Eine hängende Anfrage wird abgebrochen, sonst belegt sie eine der wenigen
// Verbindungen zum Server, und nach ein paar Titeln im Hintergrund käme gar kein Cover mehr.
export function createCoverInline({ load, timeoutMs = 10000, keep = 8 }) {
  const covers = new Map();
  return async function inline(url) {
    if (!url || url.startsWith('data:')) return url;
    if (covers.has(url)) return covers.get(url);
    const stop = new AbortController();
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      stop.abort();
    }, timeoutMs);
    try {
      const data = await load(url, stop.signal);
      if (covers.size >= keep) covers.delete(covers.keys().next().value);
      covers.set(url, data);
      return data;
    } catch {
      return late ? null : url;
    } finally {
      clearTimeout(timer);
    }
  };
}

// Wartezeiten zwischen den Versuchen, wenn ein Cover nicht rechtzeitig kam
export const COVER_RETRY = [2000, 8000, 30000];
