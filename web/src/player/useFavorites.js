// Favoriten (Herz): sofort anzeigen, bei einem Fehler zurücknehmen; alle Versionen desselben Songs zusammen
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { loadFavoriteVersions } from '../offline.js';
import { playlistsChanged } from '../playlistArt.jsx';
import { afterFirstScreen } from '../startGate.js';
import { heartPlan, heartState, versionIndex } from '../sameSong.js';
import * as spotify from '../spotify.js';

export function useFavorites(p) {
  const { setError } = p;
  const [favorites, setFavorites] = useState({});
  // Alle Versionen mit Herz (Single und Album desselben Songs, sameSong.js): Ein Herz auf einer gilt für alle
  const [versions, setVersions] = useState(() => versionIndex(null));
  const heartsSaving = useRef(0); // laufende Speichervorgänge: Solange einer läuft, gilt die Liste von Jellyfin noch nicht
  // Die Liste (bis 2000 Einträge) kommt erst nach dem ersten Bildschirm; bis dahin zählt, was der Titel selbst mitbringt.
  // Ein Herz davor wartet kurz auf sie (ensureLoaded), damit alle Versionen eines Songs mitgehen.
  const loaded = useRef(null);
  const ensureLoaded = useRef(() => Promise.resolve());
  useEffect(() => {
    let alive = true;
    const load = () =>
      loadFavoriteVersions()
        .then((data) => {
          if (!alive) return;
          // Unvollständige Liste (mehr Favoriten als geladen): dann zählt weiter, was der Titel selbst mitbringt
          const known = !(data.TotalRecordCount > (data.Items || []).length);
          setVersions(versionIndex(data.Items, { known }));
          // Jellyfin hat das Wort: Was dieses Gerät sich gemerkt hat, gilt nicht mehr (Spotify-Titel behalten es)
          if (known && !heartsSaving.current) setFavorites((f) => Object.fromEntries(Object.entries(f).filter(([id]) => !/^[0-9a-f]{32}$/.test(id))));
        })
        .catch(() => {});
    const changed = (e) => e.detail?.favorites && load();
    const first = () => (loaded.current ??= load());
    ensureLoaded.current = () => Promise.race([first(), new Promise((resolve) => setTimeout(resolve, 1500))]);
    afterFirstScreen().then(() => alive && first());
    // Wer schon klickt oder tippt, hat seinen ersten Bildschirm: Dann kommt die Liste sofort, sonst zeigte ein gleich
    // gestarteter Song mit Herz auf der anderen Version (Single/Album) kurz kein Herz
    const early = () => alive && first();
    window.addEventListener('pointerdown', early, { once: true, capture: true });
    window.addEventListener('keydown', early, { once: true, capture: true });
    window.addEventListener('app:playlists-changed', changed);
    return () => {
      alive = false;
      window.removeEventListener('pointerdown', early, { capture: true });
      window.removeEventListener('keydown', early, { capture: true });
      window.removeEventListener('app:playlists-changed', changed);
    };
  }, []);

  // Favoriten: sofort anzeigen, bei einem Fehler zurücknehmen (sameSong.js: heartState, heartPlan)
  const isFavorite = useCallback((item) => heartState(item, favorites, versions).shown, [favorites, versions]);
  // wanted: fest setzen statt umschalten (die Auswahl mehrerer Titel legt alle zu den Favoriten)
  const toggleFavorite = useCallback(
    async (item, wanted) => {
      if (item.local) return setError('Lokale Titel liegen nicht in Jellyfin und kommen deshalb nicht in die Favoriten.');
      if (!loaded.current && !item.spotify) await ensureLoaded.current();
      const plan = heartPlan(item, favorites, versions, wanted);
      setFavorites((f) => ({ ...f, ...Object.fromEntries(plan.ids.map((id) => [id, plan.wanted])) }));
      // Jede Anfrage einzeln: Was nicht ankam, geht zurück, was ankam, bleibt
      const send = (id) => (item.spotify ? spotify.setSaved(id, plan.wanted) : api(`/music/favorite/${id}`, { method: 'POST', body: { favorite: plan.wanted } }));
      heartsSaving.current++;
      const results = await Promise.allSettled(plan.ids.map(send)).finally(() => heartsSaving.current--);
      const failed = plan.ids.filter((_, i) => results[i].status === 'rejected');
      if (failed.length) {
        setFavorites((f) => ({ ...f, ...Object.fromEntries(failed.map((id) => [id, plan.before[id] ?? !plan.wanted])) }));
        const why = results.find((r) => r.status === 'rejected').reason?.message;
        setError(`${plan.wanted ? 'Das Herz' : 'Das Entfernen'} wurde nicht gespeichert${why ? `: ${why}` : '.'}`);
      }
      // Erst nach dem Speichern: Favoritenseite und Zähler in der Bibliothek laden dann neu
      if (!item.spotify && failed.length < plan.ids.length) playlistsChanged({ id: 'favorites', favorites: true });
    },
    [favorites, versions]
  );

  // Nur den Herz-Stand setzen, ohne Anfrage (die Auswahl "Zu Playlist hinzufügen" speichert selbst)
  const markFavorite = useCallback((ids, wanted) => {
    const list = Array.isArray(ids) ? ids : [ids];
    if (!list.length) return;
    setFavorites((f) => {
      const next = { ...f };
      for (const id of list) next[id] = wanted;
      return next;
    });
  }, []);
  return { isFavorite, toggleFavorite, markFavorite };
}
