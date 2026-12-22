// Hängende Musik-Streams zwischen dem eigenen Server und Jellyfin erkennen (benutzt in music.js).
//
// Anlass (12.12.2026, PC eines Freundes unter Windows): Der Titel stand minutenlang kurz vor dem Ende. Chromium hatte den
// Anfang aus seinem Zwischenspeicher gespielt und brauchte den Rest, bei Jellyfin kam aber keine einzige Anfrage an.
// Ohne eigene Grenze wartet fetch (undici) bis zu 300 s auf die Antwort und noch einmal 300 s auf jedes weitere Stück;
// so lange stand der Ton. Hier gelten kürzere Grenzen, danach gibt es einen neuen Versuch auf frischer Verbindung bzw.
// die Antwort an Chromium bricht ab, und Chromium fragt den Rest neu an.

// So lange darf Jellyfin für die Kopfzeilen brauchen (ein Neustart von Jellyfin dauert länger; dann hilft der
// Wiederholungsweg im Player)
export const HEADERS_MS = 15000;
// So lange darf ein laufender Stream ohne neue Daten sein, obwohl Chromium liest
export const IDLE_MS = 20000;

// fetch mit Frist für die Kopfzeilen, höchstens attempts Versuche. signal: Abbruch von außen (Chromium schließt die
// Anfrage); er gilt auch für den Inhalt, die Frist nur bis zu den Kopfzeilen. Liefert die Antwort oder null.
export async function fetchWithDeadline(url, init, { signal, headersMs = HEADERS_MS, attempts = 2, onTimeout, fetchImpl = fetch } = {}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (signal?.aborted) return null;
    const own = new AbortController();
    const stop = () => own.abort();
    signal?.addEventListener('abort', stop, { once: true });
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      own.abort();
    }, headersMs);
    try {
      return await fetchImpl(url, { ...init, signal: own.signal });
    } catch {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) return null;
      if (late) onTimeout?.(attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

// Beobachtet einen laufenden Stream (source → … → res). Kommen IDLE_MS lang keine Daten, obwohl Chromium liest (res
// wartet nicht auf "drain" und die Quelle ist nicht angehalten), endet beides; onIdle bekommt die Zahl der Bytes bis
// dahin. Erst nach pipeline() aufrufen: Ein eigener "data"-Hörer vorher ließe Daten an der Leitung vorbeilaufen.
export function guardIdle(source, res, { idleMs = IDLE_MS, tickMs = Math.min(5000, idleMs / 2), onIdle, now = Date.now } = {}) {
  let last = now();
  let bytes = 0;
  source.on('data', (chunk) => {
    last = now();
    bytes += chunk.length;
  });
  const timer = setInterval(() => {
    // Chromium hat genug gepuffert und liest gerade nicht: Warten ist hier richtig
    if (res.writableNeedDrain || source.isPaused?.()) {
      last = now();
      return;
    }
    if (now() - last < idleMs) return;
    clearInterval(timer);
    onIdle?.(bytes);
    source.destroy();
    res.destroy();
  }, tickMs);
  timer.unref?.();
  const end = () => clearInterval(timer);
  res.on('close', end);
  source.on('end', end);
  source.on('error', end);
  source.on('close', end);
  return end;
}
