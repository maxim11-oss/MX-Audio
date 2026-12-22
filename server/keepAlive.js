// Verbindungen zu Jellyfin und zum Dienst länger offen halten. fetch schließt eine ruhende Verbindung nach 4 s, wenn der
// Server keine Frist nennt (Jellyfin nennt keine). Die App fragt aber alle 10 s (Meldung der Wiedergabe) oder seltener:
// Fast jede Anfrage baute darum eine neue Verbindung auf, über https mit mehreren Umläufen, bevor das erste Byte eines
// angeklickten Titels kommt.
// 20 s statt länger: Nach dem Ruhezustand des Rechners kann eine alte Verbindung still tot sein; je kürzer sie gilt, desto
// seltener trifft das eine Anfrage. Verschiedene Zwischenserver schließen ruhende Verbindungen nach 60 s und mehr.
export const KEEP_MS = 20000;
const DISPATCHER = Symbol.for('undici.globalDispatcher.1');

// Node legt den Verteiler von fetch unter diesem Schlüssel ab; ein eigenes Paket (undici) braucht es dafür nicht. Fehlt er
// oder heißt er anders (neuere Node-Fassung), bleibt alles, wie es ist.
export function keepConnections(ms = KEEP_MS) {
  try {
    // Den Verteiler gibt es erst, wenn eine der Klassen um fetch einmal angefasst wurde
    void globalThis.Headers;
    const current = globalThis[DISPATCHER];
    if (current?.constructor?.name !== 'Agent') return false;
    globalThis[DISPATCHER] = new current.constructor({ keepAliveTimeout: ms });
    return true;
  } catch {
    return false;
  }
}
