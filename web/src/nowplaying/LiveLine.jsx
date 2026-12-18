import { useState } from 'react';
import { liveLineText } from '../lyricsLine.js';
import { useActiveLine, useLyricsData } from '../lyricsData.js';

// Die gerade gesungene Zeile zwischen Cover und Titel (Handy, wie bei Spotify). Die Daten und die Zeile kommen aus
// lyricsData.js (derselbe Abruf wie Songtext und Karte). Wechselt die Zeile, gleitet die alte nach oben hinaus
// und die neue kommt von unten (transform + opacity, player-phone.css, „weniger Bewegung“: nur Überblenden).
// Ohne zeitgestempelte Zeilen bleibt die Fläche leer, behält aber ihre Höhe, damit das Cover nicht springt.
export function LiveLine({ track, onOpen }) {
  const state = useLyricsData(track);
  const active = useActiveLine(state);
  const now = state.synced ? liveLineText(state.lines, active) : null;
  // Vorige Zeile merken, solange sie hinausgleitet (Zustand beim Zeichnen anpassen, kein Effekt nötig)
  const [seen, setSeen] = useState({ at: active, text: now, prev: null });
  if (seen.at !== active) setSeen({ at: active, text: now, prev: seen.text !== null ? { at: seen.at, text: seen.text } : null });
  const prev = seen.at === active ? seen.prev : null;
  const line = (entry, kind) => (
    <span key={`${kind}-${entry.at}`} className={entry.text === 'pause' ? `np-live-line ${kind} pause` : `np-live-line ${kind}`} aria-hidden={kind === 'out' ? 'true' : undefined}>
      {entry.text === 'pause' ? '♪' : entry.text}
    </span>
  );
  return (
    <div className="np-live" data-empty={now === null ? 'true' : undefined}>
      {prev && line(prev, 'out')}
      {now !== null && (
        <button type="button" className="np-live-hit" onClick={onOpen} aria-label={`Songtext öffnen: ${now === 'pause' ? 'Pause' : now}`}>
          {line({ at: active, text: now }, 'in')}
        </button>
      )}
    </div>
  );
}
