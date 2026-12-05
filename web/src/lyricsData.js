import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { useProgress } from './player.jsx';

// Songtext eines Titels aus der App-Schnittstelle (Jellyfin, sonst LrcLib). Zwei Stellen im großen Player
// brauchen ihn (Songtext-Ansicht und Karte unter den Knöpfen); der Abruf wird gemerkt, damit er nur einmal läuft.
const cache = new Map();

function fetchLyrics(track, fresh) {
  const key = track.id;
  if (!fresh && cache.has(key)) return cache.get(key);
  // Titel von Spotify kennt Jellyfin nicht: Ihr Text wird nach Name und Künstler nachgeschlagen
  const byName = new URLSearchParams({ name: track.name, artist: track.mainArtist || track.artist.split(', ')[0], album: track.album, seconds: Math.round(track.durationMs / 1000) });
  if (fresh) byName.set('fresh', '1');
  const job = api(track.spotify || track.local ? `/music/lyrics?${byName}` : `/music/lyrics/${track.id}${fresh ? '?fresh=1' : ''}`).then((data) => {
    const lines = (data.Lyrics || []).map((line) => ({ at: line.Start == null ? null : line.Start / 1e7, text: line.Text }));
    const synced = lines.length > 0 && lines.every((line) => line.at !== null);
    return { status: lines.length ? 'ready' : 'none', lines, synced };
  });
  // Ein Fehlschlag bleibt nicht in der Ablage hängen
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  return job;
}

export function useLyricsData(track, attempt = 0) {
  const [state, setState] = useState({ status: 'loading', lines: [], synced: false });
  useEffect(() => {
    let alive = true;
    setState({ status: 'loading', lines: [], synced: false });
    fetchLyrics(track, attempt > 0)
      .then((data) => alive && setState(data))
      .catch(() => alive && setState({ status: 'none', lines: [], synced: false }));
    return () => {
      alive = false;
    };
  }, [track.id, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

// Index der Zeile, die gerade gesungen wird (-1 davor oder ohne Zeitangaben)
export function useActiveLine(state) {
  const { position } = useProgress();
  return useMemo(() => {
    if (!state.synced) return -1;
    let current = -1;
    // Eine Spur voraus, damit die Zeile mit dem Gesang aufleuchtet und nicht danach
    for (let i = 0; i < state.lines.length && state.lines[i].at <= position + 0.25; i++) current = i;
    return current;
  }, [state, position]);
}
