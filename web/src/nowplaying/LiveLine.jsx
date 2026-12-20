import { useState } from 'react';
import { liveLineText } from '../lyricsLine.js';
import { useActiveLine, useLyricsData } from '../lyricsData.js';

// Dieselbe Zeile im Refrain bleibt stehen. Beim Spulen höchstens eine alte Zeile mitnehmen.
export function LiveLine({ track, onOpen }) {
  const state = useLyricsData(track);
  const active = useActiveLine(state);
  const text = state.synced ? liveLineText(state.lines, active) : null;
  const [lines, setLines] = useState({ current: text, previous: null, backwards: false, index: active });
  if (lines.current !== text) {
    setLines({ current: text, previous: lines.current, backwards: active < lines.index, index: active });
  } else if (lines.index !== active) {
    setLines({ ...lines, index: active });
  }

  return (
    <div className="np-live" data-backwards={lines.backwards || undefined}>
      {lines.previous !== null && (
        <span
          className="np-live-line out"
          aria-hidden="true"
          key={lines.previous}
          onAnimationEnd={() => setLines((value) => ({ ...value, previous: null }))}
        >
          {lines.previous === 'pause' ? '♪' : lines.previous}
        </span>
      )}
      {text !== null && (
        <button type="button" className="np-live-hit" onClick={onOpen} aria-label={`Songtext öffnen: ${text === 'pause' ? 'Pause' : text}`}>
          <span key={text} className="np-live-line in">{text === 'pause' ? '♪' : text}</span>
        </button>
      )}
    </div>
  );
}
