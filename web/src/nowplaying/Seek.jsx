import { useRef, useState } from 'react';
import { clock } from '../format.js';
import { tap } from '../haptics.js';
import { usePlayerActions, useProgress } from '../player.jsx';
import { positionText, sliderKey } from './sliderKeys.js';

const TIME_LEFT = 'musikapp.timeLeft';

// Fortschritt und Zeiten, eine Leiste für den großen Player und die Player-Leiste. Beim Ziehen läuft nur die
// Anzeige mit, gespult wird erst beim Loslassen: So springt der Ton nicht bei jedem Zwischenwert. Mit der Tastatur
// gibt es kein Loslassen, dort spulen die Pfeile (5 s) und Bild hoch/runter (30 s) gleich.
// compact: Leiste unten (rechts steht nur die Länge); sonst großer Player: ein Tipp auf die rechte Zeit wechselt
// zwischen Länge und Restzeit.
export function Seek({ compact = false }) {
  const { seek } = usePlayerActions();
  const { position, duration } = useProgress();
  const [drag, setDrag] = useState(null);
  const held = useRef(false);
  const wanted = useRef(null);
  const total = duration || 0;
  const shown = drag ?? Math.min(position, total);
  const release = () => {
    if (!held.current) return;
    held.current = false;
    if (wanted.current !== null) seek(wanted.current);
    wanted.current = null;
    setDrag(null);
  };
  const scrubbing = drag !== null;
  return (
    <div className={compact ? 'player-seek' : scrubbing ? 'player-seek np-seek scrubbing' : 'player-seek np-seek'}>
      <span className="mono">{clock(shown)}</span>
      <input
        type="range"
        min={0}
        max={total}
        step={0.5}
        value={shown}
        onPointerDown={() => {
          held.current = true;
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onBlur={release}
        onKeyDown={(e) => {
          const next = sliderKey(e, { value: shown, min: 0, max: total, small: 5, big: 30 });
          if (next === null) return;
          // Die Ein-Tasten-Kürzel der App (← →) sollen hier nicht zusätzlich spulen
          e.preventDefault();
          e.stopPropagation();
          seek(next);
        }}
        onChange={(e) => {
          const value = Number(e.target.value);
          // Ohne gehaltenen Zeiger (Tastatur, Hilfstechnik): gleich spulen
          if (!held.current) return seek(value);
          wanted.current = value;
          return setDrag(value);
        }}
        style={{ '--fill': `${total ? (shown / total) * 100 : 0}%` }}
        aria-label="Position im Titel"
        aria-valuetext={positionText(shown, total, clock)}
      />
      {compact ? <span className="mono">{clock(total)}</span> : <TimeToggle total={total} shown={shown} />}
    </div>
  );
}

// Rechte Zeit im großen Player: Länge oder Restzeit, die Wahl bleibt gemerkt
function TimeToggle({ total, shown }) {
  const [left, setLeft] = useState(() => {
    try {
      return localStorage.getItem(TIME_LEFT) === 'on';
    } catch {
      return false;
    }
  });
  const toggleLeft = () => {
    tap();
    setLeft((on) => {
      try {
        localStorage.setItem(TIME_LEFT, on ? 'off' : 'on');
      } catch {
        // Ohne Speicher gilt die Wahl bis zum Schließen
      }
      return !on;
    });
  };
  return (
    <button className="mono np-time" onClick={toggleLeft} aria-label={left ? 'Restzeit, antippen für die Länge' : 'Länge, antippen für die Restzeit'}>
      {left && total ? `-${clock(Math.max(0, total - shown))}` : clock(total)}
    </button>
  );
}
