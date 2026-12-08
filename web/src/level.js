// Lautstärke angleichen (in den Einstellungen, von Haus aus aus): Laute Titel werden abgesenkt, damit zwischen zwei Liedern niemand zum Regler greifen
// muss. Jellyfin misst gegen einen recht leisen Zielpegel; der Aufschlag hebt das Ziel an, sodass durchschnittlich
// laute Musik nur wenig leiser wird. Angehoben wird nie – das würde übersteuern.
export const LEVEL_OFFSET_DB = 6;

// Jellyfin liefert je Titel den Messwert (NormalizationGain) und den des ganzen Albums (AlbumNormalizationGain, laut
// API-Beschreibung vom Album geerbt). Ein ganzes Album in Reihenfolge klingt mit dem Albumwert so, wie es gemischt
// wurde: Leise Titel bleiben leiser als laute. Mit dem Titelwert würde jeder auf dieselbe Lautheit gezogen.
// albumMode: Der Titel läuft als Teil eines Albums in Reihenfolge (albumInOrder).
export function levelFactor(track, enabled, albumMode = false) {
  if (!enabled) return 1;
  const own = typeof track?.gainDb === 'number' ? track.gainDb : null;
  const album = typeof track?.albumGainDb === 'number' ? track.albumGainDb : null;
  // Ohne eigenen Messwert (kommt bei Jellyfin vor) gilt der des Albums, das ist besser als gar nicht angleichen
  const gain = albumMode ? album ?? own : own ?? album;
  return typeof gain === 'number' ? Math.pow(10, Math.min(0, gain + LEVEL_OFFSET_DB) / 20) : 1;
}

// Läuft der Titel mit seinen Nachbarn aus demselben Album, ohne Zufall? Dann zählt der Albumwert. Ein einzelner Titel
// aus einer Liste oder die Zufallsfolge bleibt beim Titelwert.
export function albumInOrder(queue, index, shuffle) {
  if (shuffle) return false;
  const here = queue[index]?.albumId;
  if (!here) return false;
  return queue[index - 1]?.albumId === here || queue[index + 1]?.albumId === here;
}
