// „Als Playlist speichern“ in der Warteschlange: gemeinsam für die Spalte/das Sheet der Leiste (PlayerBar.jsx) und
// den Reiter „Als Nächstes“ im großen Player. Nur Titel aus Jellyfin gehören in eine Playlist; Spotify-Titel und
// lokale Dateien fallen heraus.
const keepable = (t) => t && !t.spotify && !t.local;

// Gibt es ab dem laufenden Titel etwas zu speichern?
export const canSaveQueue = (queue, index) => queue.slice(index).some(keepable);

export function saveQueueAsPlaylist(queue, index) {
  const tracks = queue
    .slice(index)
    .filter(keepable)
    .map((t) => ({ id: t.id, name: t.name }));
  if (tracks.length) window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: tracks }));
}
