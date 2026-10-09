// Räumt die Warteschlange von Lidarr auf. Läuft an zwei Stellen: in der App, wenn dort Lidarr eingetragen
// ist, und im Vergleichsdienst neben Jellyfin, wenn Lidarr dort für alle eingetragen ist. Deshalb kommt die
// Datei ohne fremde Pakete aus.

// Gibt der Download-Dienst einen Torrent auf, meldet Lidarr das nur als Warnung und wartet für immer.
// Was eine halbe Stunde so hängt, fliegt deshalb aus der Warteschlange, wird gesperrt und neu gesucht.
// Downloads ohne jede Quelle bekommen sechs Stunden, weil sie sich manchmal noch fangen.
const PATIENCE = [
  [/is reporting an error/i, 30 * 60 * 1000],
  [/stalled with no connections/i, 6 * 60 * 60 * 1000],
];

// lidarr(pfad, { method, timeout }) fragt Lidarr und bringt Adresse und Schlüssel selbst mit
export function createSweep(lidarr) {
  const stuck = new Map(); // Warteschlangen-Id → seit wann
  return async function sweep() {
    try {
      const queue = await lidarr('queue?pageSize=500&includeArtist=true&includeAlbum=true', { timeout: 120000 });
      const patience = (item) => PATIENCE.find(([pattern]) => [item.errorMessage, ...(item.statusMessages || []).map((m) => m.title)].some((text) => pattern.test(text || '')))?.[1];
      const failed = queue.records.filter(patience);
      for (const id of stuck.keys()) if (!failed.some((item) => item.id === id)) stuck.delete(id);
      for (const item of failed) {
        if (!stuck.has(item.id)) stuck.set(item.id, Date.now());
        if (Date.now() - stuck.get(item.id) < patience(item)) continue;
        await lidarr(`queue/${item.id}?removeFromClient=true&blocklist=true&skipRedownload=false`, { method: 'DELETE', timeout: 120000 });
        stuck.delete(item.id);
        console.log(`Gescheiterter Download entfernt und neu gesucht: ${item.artist?.artistName || '?'} – ${item.album?.title || item.title}`);
      }
    } catch (err) {
      console.error(`Warteschlange nicht aufgeräumt: ${err.cause || err.name === 'TimeoutError' ? 'Lidarr antwortet nicht.' : err.message}`);
    }
  };
}
