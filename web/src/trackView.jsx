import { useSyncExternalStore } from 'react';
import { Icon } from './icons.jsx';
import Menu from './Menu.jsx';
import './track-view.css';

// Ansicht der Titeltabelle am PC, wie bei Spotify: „Kompakt“ (eine Zeile, Künstler als eigene Spalte) oder „Liste“
// (Künstler klein unter dem Titel), dazu welche Spalten zu sehen sind und wie breit sie sind. Alben, Playlists und
// Favoriten haben je ihre eigene Wahl, sie gilt für alle Alben bzw. alle Playlists gleich und steht in localStorage.
// Am Handy gibt es keine Tabelle, dort ändert sich nichts.
const KINDS = {
  album: {
    key: 'musikapp.trackView',
    start: { view: 'compact', artist: true, plays: true, time: true },
    columns: [
      ['artist', 'Künstler'],
      ['plays', 'Wiedergaben'],
      ['time', 'Dauer'],
    ],
  },
  // Playlists beginnen kompakt (ohne Cover) mit den Spalten von Spotify (Maxim 22.12.)
  playlist: {
    key: 'musikapp.trackView.playlist',
    start: { view: 'compact', artist: true, album: true, by: true, added: true, release: false, plays: false, time: true },
    columns: [
      ['artist', 'Künstler'],
      ['album', 'Album'],
      ['by', 'Hinzugefügt von'],
      ['added', 'Hinzugefügt am'],
      ['release', 'Erscheinungsdatum'],
      ['plays', 'Wiedergaben'],
      ['time', 'Dauer'],
    ],
  },
  // Favoriten: Jellyfin merkt sich nicht, wann ein Herz dazukam, darum ohne „Hinzugefügt“
  favorites: {
    key: 'musikapp.trackView.favorites',
    start: { view: 'compact', artist: true, album: true, release: false, plays: false, time: true },
    columns: [
      ['artist', 'Künstler'],
      ['album', 'Album'],
      ['release', 'Erscheinungsdatum'],
      ['plays', 'Wiedergaben'],
      ['time', 'Dauer'],
    ],
  },
};

// Spalten mit ziehbarer Breite (Pixel in widths). Ohne Eintrag teilt sich die Spalte den Platz mit dem Titel.
export const RESIZABLE = ['artist', 'album', 'by', 'added', 'release', 'plays'];
export const WIDTH = { min: 72, max: 520 };

const current = {};
const listeners = new Set();

function read(kind) {
  const { key, start } = KINDS[kind];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return { ...start, ...saved, widths: { ...(saved.widths || {}) } };
  } catch {
    return { ...start, widths: {} };
  }
}
const stateOf = (kind) => (current[kind] ??= read(kind));

// save: false beim Ziehen (jede Bewegung), gespeichert wird beim Loslassen
export function setTrackView(kind, change, { save = true } = {}) {
  current[kind] = { ...stateOf(kind), ...change };
  if (save) {
    try {
      localStorage.setItem(KINDS[kind].key, JSON.stringify(current[kind]));
    } catch {
      // Ohne Speicher gilt die Wahl nur bis zum Neuladen
    }
  }
  listeners.forEach((fn) => fn());
}

export function setColumnWidth(kind, column, width, options) {
  const widths = { ...stateOf(kind).widths };
  if (width == null) delete widths[column];
  else widths[column] = Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, width)));
  setTrackView(kind, { widths }, options);
}

export function useTrackView(kind = 'album') {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => stateOf(kind)
  );
}

// Rechts in der Aktionsreihe: „Kompakt ≡“ bzw. „Liste ☰“, klappt die Wahl auf
export function TrackViewMenu({ kind = 'album' }) {
  const { view } = useTrackView(kind);
  const text = view === 'list' ? 'Liste' : 'Kompakt';
  return (
    <Menu label="Ansicht der Titel" className="track-view-btn" face={<>{text}<Icon name={view === 'list' ? 'list' : 'compact'} size={16} /></>}>
      <span className="menu-label" role="presentation">Ansicht</span>
      {[
        ['compact', 'Kompakt'],
        ['list', 'Liste'],
      ].map(([id, label]) => (
        <button key={id} role="menuitem" className="view-choice" aria-current={view === id ? 'true' : undefined} onClick={() => setTrackView(kind, { view: id })}>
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
export function ColumnMenu({ kind = 'album' }) {
  const state = useTrackView(kind);
  const sized = RESIZABLE.some((id) => state.widths[id] != null);
  return (
    <Menu label="Spalten" icon="chevron-down" className="icon-btn dd-h-cols">
      <span className="menu-label" role="presentation">Spalten</span>
      {KINDS[kind].columns.map(([id, label]) => (
        <button key={id} role="menuitemcheckbox" aria-checked={state[id]} className="col-choice" onClick={() => setTrackView(kind, { [id]: !state[id] })}>
          {label}
          <span className="col-box" aria-hidden="true">{state[id] && <Icon name="check" size={14} />}</span>
        </button>
      ))}
      {sized && (
        <button role="menuitem" onClick={() => setTrackView(kind, { widths: {} })}>
          Spaltenbreiten zurücksetzen
        </button>
      )}
    </Menu>
  );
}

// Griff am linken Rand eines Spaltenkopfs, wie die Trennstriche bei Spotify: Ziehen nach links macht die Spalte
// breiter (der Titel gibt Platz ab), nach rechts schmaler. Doppelklick: wieder automatisch. Mit der Tastatur:
// Pfeil links/rechts in 16er-Schritten.
export function ColumnGrip({ kind, column, label }) {
  const start = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const cell = e.currentTarget.parentElement;
    const from = e.clientX;
    const width = cell.getBoundingClientRect().width;
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    document.documentElement.classList.add('col-resizing');
    const move = (ev) => setColumnWidth(kind, column, width + (from - ev.clientX), { save: false });
    const end = (ev) => {
      setColumnWidth(kind, column, width + (from - ev.clientX));
      document.documentElement.classList.remove('col-resizing');
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  };
  const key = (e) => {
    const step = { ArrowLeft: 16, ArrowRight: -16 }[e.key];
    if (!step) return;
    e.preventDefault();
    const width = e.currentTarget.parentElement.getBoundingClientRect().width;
    setColumnWidth(kind, column, width + step);
  };
  return (
    <span
      className="col-grip"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Breite der Spalte ${label}`}
      title="Ziehen: Breite ändern · Doppelklick: automatisch"
      tabIndex={0}
      onPointerDown={start}
      onKeyDown={key}
      onDoubleClick={() => setColumnWidth(kind, column, null)}
    />
  );
}
