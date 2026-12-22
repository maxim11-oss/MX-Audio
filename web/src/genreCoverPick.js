// Reine Zuordnung für genreCovers.js (eigene Datei, damit sie ohne Browser getestet werden kann)

// Aus Alben (nach Beliebtheit sortiert, je mit GenreItems) und den Kachel-Gruppen (ids = Genre-Ids der Kachel)
// je Gruppe das erste Album, das zu einer ihrer Genre-Ids passt. Ein Album schmückt möglichst nur eine Kachel: Sonst
// stünde das meistgehörte Album mit drei Genres dreimal auf der Seite. Findet eine Gruppe kein eigenes, nimmt sie das
// erste passende, auch wenn es schon vergeben ist. Gruppen ohne Treffer fehlen im Ergebnis.
export function pickCovers(albums, groups) {
  const groupOf = new Map();
  for (const group of groups) for (const id of group.ids) groupOf.set(id, group.key);
  const found = new Map();
  const shared = new Map();
  for (const album of albums || []) {
    if (!album?.Id) continue;
    let used = false;
    for (const genre of album.GenreItems || []) {
      const key = groupOf.get(genre.Id);
      if (key === undefined || found.has(key)) continue;
      if (used) {
        if (!shared.has(key)) shared.set(key, album.Id);
      } else {
        found.set(key, album.Id);
        used = true;
      }
    }
    if (found.size === groups.length) break;
  }
  for (const [key, id] of shared) if (!found.has(key)) found.set(key, id);
  return found;
}
