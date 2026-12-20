// „Neu von deinen Künstlern“ (wie Spotifys Release Radar): Alben, die in den letzten Wochen in Jellyfin dazukamen und
// von einem Künstler stammen, dem man folgt (Künstler in der Bibliothek, library.js). Jellyfin kennt kein
// Erscheinungsdatum zuverlässig, darum zählt der Tag, an dem das Album auf den Server kam (DateCreated).

export const NEW_DAYS = 60;
// So viele Künstler gehen höchstens in eine Abfrage (die Adresse bleibt kurz genug)
export const MAX_ARTISTS = 150;
const DAY = 24 * 60 * 60 * 1000;

// Kennungen der gefolgten Künstler aus der Bibliothek, die zuletzt hinzugefügten zuerst
export function followedArtists(entries) {
  return (entries || [])
    .filter((entry) => entry?.type === 'artist' && /^[0-9a-f]{32}$/.test(entry.id))
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    .slice(0, MAX_ARTISTS)
    .map((entry) => entry.id);
}

// Aus Jellyfins Antwort nur Alben der gefolgten Künstler, die höchstens `days` Tage alt sind, das neueste zuerst
export function newFromArtists(albums, artistIds, now = Date.now(), days = NEW_DAYS) {
  const followed = new Set(artistIds);
  if (!followed.size) return [];
  const since = now - days * DAY;
  return (albums || [])
    .filter((album) => {
      const added = Date.parse(album?.DateCreated);
      if (!Number.isFinite(added) || added < since) return false;
      const ids = [...(album.AlbumArtists || []), ...(album.ArtistItems || [])].map((artist) => artist?.Id);
      return ids.some((id) => followed.has(id));
    })
    .sort((a, b) => Date.parse(b.DateCreated) - Date.parse(a.DateCreated));
}
