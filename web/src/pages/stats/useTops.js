import { useEffect, useMemo, useState } from 'react';
import { jf } from '../../api.js';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { useNow } from '../music/PlayButtons.jsx';

// Die Titel einer Rangliste als echte Titel der Bibliothek (Kennung → Titel). Bei „Ich“ liefert der Server sie mit, bei
// den Freunden nennt der Dienst nur Kennungen: Dann werden sie nachgeladen, die Zeilen stehen trotzdem sofort da.
export function useItems(tracks) {
  const missing = tracks.filter((t) => !t.item && t.id).map((t) => t.id).join(',');
  const [loaded, setLoaded] = useState({ ids: '', items: [], done: true });
  useEffect(() => {
    if (!missing) return undefined;
    let alive = true;
    jf('Items', { ids: missing })
      .then((data) => alive && setLoaded({ ids: missing, items: data.Items || [] }))
      .catch(() => alive && setLoaded({ ids: missing, items: [] }));
    return () => {
      alive = false;
    };
  }, [missing]);
  const items = useMemo(() => {
    const map = new Map(loaded.items.map((item) => [item.Id, item]));
    for (const t of tracks) if (t.item) map.set(t.item.Id, t.item);
    return map;
  }, [tracks, loaded]);
  return { items, ready: !missing || loaded.ids === missing };
}

export const itemOf = (items, entry) => items.get(entry.item?.Id || entry.id) || null;

// Was ein Tipp auf einen Platz tut: Titel spielt die Rangliste ab hier, Künstler und Album öffnen ihre Seite. Was nicht
// in der Bibliothek liegt (nur bei Last.fm gezählt), öffnet das Album zum Anfragen; ohne Ziel ist der Platz kein Knopf.
export function useTopActions({ tracks, items, open, name }) {
  const player = usePlayerActions();
  const now = useNow();
  const from = useMemo(() => ({ label: 'Aus der Statistik', name }), [name]);
  const playFrom = (entry) => {
    const list = tracks.map((t) => itemOf(items, t)).filter(Boolean);
    const start = entry ? list.indexOf(itemOf(items, entry)) : 0;
    if (list.length && start >= 0) player.playTracks(list.map(toTrack), start, { from, shuffle: false });
  };
  const pick = (kind, entry) => {
    if (kind === 'artists') return entry.id ? () => open({ type: 'artist', id: entry.id, name: entry.name }) : null;
    if (kind === 'albums') return () => open(entry.id ? { type: 'album', id: entry.id } : { type: 'wanted', id: `album:${entry.artist}|${entry.name}`, name: entry.name, artist: entry.artist, album: entry.name });
    if (entry.item || entry.id) return () => playFrom(entry);
    return () => open({ type: 'wanted', id: `track:${entry.artist}|${entry.name}`, name: entry.name, artist: entry.artist, title: entry.name });
  };
  return { now, from, playFrom, pick };
}
