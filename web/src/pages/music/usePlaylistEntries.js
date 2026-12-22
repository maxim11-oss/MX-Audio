// Wann und von wem die Titel einer Playlist kamen (server/playlistEntries.js), für die Spalten der Titeltabelle
import { useEffect, useState } from 'react';
import { api } from '../../api.js';

const known = new Map(); // Playlist-Id → letzte Antwort, damit die Spalten beim nächsten Öffnen gleich stehen
const MAX = 40;

// stamp: ändert sich, wenn die Playlist neu geladen ist; dann wird still nachgefragt. on = false lädt nichts.
export function usePlaylistEntries(id, on, stamp) {
  const [answer, setAnswer] = useState(null); // { id, data }
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    api(`/music/playlists/${id}/entries`)
      .then((data) => {
        if (!data?.items) return;
        known.delete(id);
        known.set(id, data);
        if (known.size > MAX) known.delete(known.keys().next().value);
        if (alive) setAnswer({ id, data });
      })
      .catch(() => {}); // Ohne Antwort bleiben die Zellen leer oder beim letzten Stand
    return () => {
      alive = false;
    };
  }, [id, on, stamp]);
  if (!on) return null;
  return answer?.id === id ? answer.data : known.get(id) || null;
}
