// Reine Zuordnung für genreCovers.js (eigene Datei, damit sie ohne Browser getestet werden kann)

// Aus Alben (nach Beliebtheit sortiert, je mit GenreItems) und den Kachel-Gruppen (ids = Genre-Ids der Kachel)
// je Gruppe das erste Album, das zu einer ihrer Genre-Ids passt. Gruppen ohne Treffer fehlen im Ergebnis.
export function pickCovers(albums, groups) {
  const groupOf = new Map();
  for (const group of groups) for (const id of group.ids) groupOf.set(id, group.key);
  const found = new Map();
  for (const album of albums || []) {
    if (!album?.Id) continue;
    for (const genre of album.GenreItems || []) {
      const key = groupOf.get(genre.Id);
      if (key !== undefined && !found.has(key)) found.set(key, album.Id);
    }
    if (found.size === groups.length) break;
  }
  return found;
}
