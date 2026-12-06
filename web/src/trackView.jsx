import { useSyncExternalStore } from 'react';
import { Icon } from './icons.jsx';
import Menu from './Menu.jsx';
import './track-view.css';

// Ansicht der Titeltabelle auf Albumseiten (PC), wie bei Spotify: „Kompakt“ (eine Zeile, Künstler als eigene
// Spalte) oder „Liste“ (Künstler klein unter dem Titel), dazu welche Spalten zu sehen sind. Gilt für alle Alben
// gleich und steht in localStorage 'musikapp.trackView'. Am Handy gibt es keine Tabelle, dort ändert sich nichts.
const KEY = 'musikapp.trackView';
const START = { view: 'compact', artist: true, plays: true, time: true };
export const COLUMNS = [
  ['artist', 'Künstler'],
  ['plays', 'Wiedergaben'],
  ['time', 'Dauer'],
];

let current = read();
const listeners = new Set();

function read() {
  try {
    return { ...START, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...START };
  }
}

export function setTrackView(change) {
  current = { ...current, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Ohne Speicher gilt die Wahl nur bis zum Neuladen
  }
  listeners.forEach((fn) => fn());
}

export function useTrackView() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current
  );
}

// Rechts in der Aktionsreihe: „Kompakt ≡“ bzw. „Liste ☰“, klappt die Wahl auf
export function TrackViewMenu() {
  const { view } = useTrackView();
  const text = view === 'list' ? 'Liste' : 'Kompakt';
  return (
    <Menu label="Ansicht der Titel" className="track-view-btn" face={<>{text}<Icon name={view === 'list' ? 'list' : 'compact'} size={16} /></>}>
      <span className="menu-label" role="presentation">Ansicht</span>
      {[
        ['compact', 'Kompakt'],
        ['list', 'Liste'],
      ].map(([id, label]) => (
        <button key={id} role="menuitem" className="view-choice" aria-current={view === id ? 'true' : undefined} onClick={() => setTrackView({ view: id })}>
          <Icon name={id} size={16} />
          {label}
          {view === id && <Icon name="check" size={16} />}
        </button>
      ))}
    </Menu>
  );
}

// Der kleine Pfeil am Ende des Spaltenkopfs: Spalten ein- und ausblenden. Als menuitemcheckbox bleibt das Menü
// nach einem Klick offen (Menu.jsx), man kann mehrere Spalten nacheinander umschalten.
export function ColumnMenu() {
  const state = useTrackView();
  return (
    <Menu label="Spalten" icon="chevron-down" className="icon-btn dd-h-cols">
      <span className="menu-label" role="presentation">Spalten</span>
      {COLUMNS.map(([id, label]) => (
        <button key={id} role="menuitemcheckbox" aria-checked={state[id]} className="col-choice" onClick={() => setTrackView({ [id]: !state[id] })}>
          {label}
          <span className="col-box" aria-hidden="true">{state[id] && <Icon name="check" size={14} />}</span>
        </button>
      ))}
    </Menu>
  );
}
