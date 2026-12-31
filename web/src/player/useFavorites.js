// Favoriten (Herz) für den Player. Die Logik steckt in hearts.js; hier nur Laden, Speichern und Meldungen.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api.js';
import { loadFavoriteVersions } from '../offline.js';
import { playlistsChanged } from '../playlistArt.jsx';
import { afterFirstScreen } from '../startGate.js';
import { createHearts } from '../hearts.js';
import { markLiked } from '../konzept/liked.js';
import * as spotify from '../spotify.js';
import { sleep } from '../util.js';

const save = (id, on, item) => (item.spotify ? spotify.setSaved(id, on) : api(`/music/favorite/${id}`, { method: 'POST', body: { favorite: on } }));

export function useFavorites({ setError }) {
  const [hearts] = useState(() => createHearts({ save, load: loadFavoriteVersions, onLike: markLiked }));
  const version = useSyncExternalStore(hearts.subscribe, hearts.version);

  useEffect(() => {
    let alive = true;
    let started = false;
    const first = () => {
      if (!alive || started) return;
      started = true;
      hearts.reload();
    };
    // Die Liste kommt nach dem ersten Bildschirm, oder sofort, sobald jemand klickt oder tippt
    afterFirstScreen().then(first);
    window.addEventListener('pointerdown', first, { once: true, capture: true });
    window.addEventListener('keydown', first, { once: true, capture: true });
    // Anderswo geändert (Favoritenseite, „Zu Playlist hinzufügen“): neu fragen
    const changed = (e) => e.detail?.favorites && !e.detail?.fromHeart && hearts.reload();
    // Zurück in der App: Ein anderes Gerät kann inzwischen etwas geändert haben
    const visible = () => document.visibilityState === 'visible' && started && hearts.reload();
    window.addEventListener('app:playlists-changed', changed);
    document.addEventListener('visibilitychange', visible);
    return () => {
      alive = false;
      window.removeEventListener('pointerdown', first, { capture: true });
      window.removeEventListener('keydown', first, { capture: true });
      window.removeEventListener('app:playlists-changed', changed);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [hearts]);

  // version gehört in die Abhängigkeiten: Neue Funktion bei jedem neuen Stand, sonst zeichnet die Leiste nicht neu
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const isFavorite = useCallback((item) => hearts.isFavorite(item), [hearts, version]);

  const toggleFavorite = useCallback(
    async (item, wanted) => {
      if (!item?.id) return;
      if (item.local) return setError('Lokale Titel liegen nicht in Jellyfin und kommen deshalb nicht in die Favoriten.');
      // Vor dem ersten Laden: kurz auf die Liste warten, damit andere Versionen des Songs mitzählen
      if (!hearts.loaded() && !item.spotify) await Promise.race([hearts.reload(), sleep(1500)]);
      const result = await hearts.toggle(item, wanted);
      if (!result.ok) setError(`${result.wanted ? 'Das Herz' : 'Das Entfernen'} wurde nicht gespeichert${result.error?.message ? `: ${result.error.message}` : '.'}`);
      if (!item.spotify && result.saved) {
        // Favoritenseite und Zähler laden neu; das Herz selbst fragt danach Jellyfin, ob alles angekommen ist
        playlistsChanged({ id: 'favorites', favorites: true, fromHeart: true });
        hearts.reload();
      }
      return result;
    },
    [hearts, setError]
  );

  const markFavorite = useCallback((ids, wanted) => hearts.mark(ids, wanted), [hearts]);
  return { isFavorite, toggleFavorite, markFavorite };
}
