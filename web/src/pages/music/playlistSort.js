// Sortierung von Playlists und Favoriten
import { useState } from 'react';
import { forget, store, stored } from '../../player/storage.js';
import { compareNames } from '../../sortName.js';

// Sortierung der Playlist-Ansicht (nur die Anzeige; die Playlist selbst in Jellyfin bleibt, wie sie ist).
// Jellyfin liefert für Playlist-Einträge kein Datum, wann ein Titel zur Playlist kam (DateCreated wäre das Datum
// in der Bibliothek), darum gibt es "Hinzugefügt" hier nicht. Gemerkt pro Playlist: musikapp.playlistSort.<id>
export const PLAYLIST_SORTS = {
  custom: { label: 'Eigene Reihenfolge' },
  title: { label: 'Titel', get: (t) => t.Name || '' },
  artist: { label: 'Künstler', get: (t) => t.Artists?.[0] || t.AlbumArtist || '' },
  album: { label: 'Album', get: (t) => t.Album || '' },
  duration: { label: 'Dauer', get: (t) => t.RunTimeTicks || 0 },
};
const sortKey = (id) => `musikapp.playlistSort.${id}`;
// fallback: die Vorgabe, solange nichts gemerkt ist
function readSort(id, fallback) {
  const saved = stored(sortKey(id), null);
  return saved && saved.by in PLAYLIST_SORTS && saved.by !== 'custom' ? { id, by: saved.by, desc: Boolean(saved.desc) } : { id, by: fallback, desc: false };
}
// [Sortierung, wählen]: Dieselbe noch einmal dreht die Richtung (nicht die eigene Reihenfolge). Die Vorgabe wird nicht gespeichert.
export function usePlaylistSort(id, fallback = 'custom') {
  const [state, setState] = useState(() => readSort(id, fallback));
  // Wechselt die Playlist, gilt die gemerkte der neuen
  const sort = state.id === id ? state : readSort(id, fallback);
  const choose = (by) => {
    const desc = by !== 'custom' && sort.by === by && !sort.desc;
    setState({ id, by, desc });
    if (by === fallback && !desc) forget(sortKey(id));
    else store(sortKey(id), { by, desc });
  };
  return [sort, choose];
}
export function sortPlaylistRows(rows, { by, desc }) {
  const sort = PLAYLIST_SORTS[by];
  if (by === 'custom' || !sort?.get) return rows;
  const present = rows.filter((item) => !item.Missing);
  const key = sort.get;
  const text = (t) => `${t.Name || ''}`;
  const sorted = present
    .map((item, n) => ({ item, n }))
    .sort((a, b) => {
      const x = key(a.item);
      const y = key(b.item);
      let c = typeof x === 'number' ? x - y : compareNames(x, y);
      // Bei Gleichstand (außer beim Titel selbst): nach Titel, am Ende die bisherige Reihenfolge
      if (!c && by !== 'title') c = compareNames(text(a.item), text(b.item));
      if (!c) return a.n - b.n;
      return desc ? -c : c;
    })
    .map((entry) => entry.item);
  // Fehlende Titel (nicht in der Bibliothek) stehen immer am Ende
  return sorted.concat(rows.filter((item) => item.Missing));
}
