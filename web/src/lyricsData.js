import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { withEarly } from './lyricsFlow.js';
import { activeLineAt } from './lyricsLine.js';
import { usePlayerValue, useProgress } from './player.jsx';

// Songtext eines Titels aus der App-Schnittstelle (Jellyfin, sonst LrcLib). Zwei Stellen im großen Player
// brauchen ihn (Songtext-Ansicht und Karte unter den Knöpfen); der Abruf wird gemerkt, damit er nur einmal läuft.
const cache = new Map();
// Schon angekommene Texte: Eine zweite Stelle zeigt sie sofort, ohne ein Bild lang „lädt“ (die Zeilen fliegen beim Öffnen)
const arrived = new Map();
const LOADING = { status: 'loading', lines: [], synced: false };

function fetchLyrics(track, fresh) {
  const key = track.id;
  if (!fresh && cache.has(key)) return cache.get(key);
  // Titel von Spotify kennt Jellyfin nicht: Ihr Text wird nach Name und Künstler nachgeschlagen
  const byName = new URLSearchParams({ name: track.name, artist: track.mainArtist || track.artist.split(', ')[0], album: track.album, seconds: Math.round(track.durationMs / 1000) });
  if (fresh) byName.set('fresh', '1');
  const job = api(track.spotify || track.local ? `/music/lyrics?${byName}` : `/music/lyrics/${track.id}${fresh ? '?fresh=1' : ''}`).then((data) => {
    const lines = (data.Lyrics || []).map((line) => ({ at: line.Start == null ? null : line.Start / 1e7, text: line.Text }));
    const synced = lines.length > 0 && lines.every((line) => line.at !== null);
    const state = { status: lines.length ? 'ready' : 'none', lines, synced };
    if (cache.get(key) === job) arrived.set(key, state);
    return state;
  });
  // Ein Fehlschlag bleibt nicht in der Ablage hängen
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  if (cache.size > 12) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
    arrived.delete(oldest);
  }
  return job;
}

export function useLyricsData(track, attempt = 0) {
  const [state, setState] = useState(() => arrived.get(track.id) || LOADING);
  useEffect(() => {
    let alive = true;
    const known = attempt === 0 && arrived.get(track.id);
    setState(known || LOADING);
    if (known) return undefined;
    fetchLyrics(track, attempt > 0)
      .then((data) => alive && setState(data))
      .catch(() => alive && setState({ status: 'none', lines: [], synced: false, failed: true }));
    return () => {
      alive = false;
    };
  }, [track.id, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

// Vorlauf wie in activeLineAt
const LEAD = 0.25;

// Index der Zeile, die gerade gesungen wird (-1 davor oder ohne Zeitangaben). Die Stelle im Titel kommt nur etwa
// viermal pro Sekunde; damit die Zeile nicht bis zu einer Viertelsekunde zu spät wechselt, stellt sich diese Funktion
// einen Wecker auf den Beginn der nächsten.
export function useActiveLine(state) {
  const { position } = useProgress();
  const playing = usePlayerValue((p) => p.playing);
  const [early, setEarly] = useState(null);
  const base = useMemo(() => (state.synced ? activeLineAt(state.lines, position, LEAD) : -1), [state, position]);
  const next = state.synced && playing ? state.lines[base + 1] : null;
  useEffect(() => {
    if (!next) return undefined;
    const wait = (next.at - LEAD - position) * 1000;
    // Weiter weg kommt vorher noch eine neue Stelle
    if (wait > 600) return undefined;
    const timer = setTimeout(() => setEarly({ lines: state.lines, index: base + 1, position }), wait);
    return () => clearTimeout(timer);
  }, [next, position, base, state]);
  return early?.lines === state.lines ? withEarly(state.lines, base, position, early, LEAD) : base;
}
