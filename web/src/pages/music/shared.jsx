// Kleinteile, die fast alle Ansichten der Musikseite brauchen
import { RETRY } from './loading.jsx';

export const TRACK_SORT = 'ParentIndexNumber,IndexNumber,SortName';
export const imageOf = (item) => (item.ImageTags?.Primary ? item.Id : null);

// Ladehinweis, Leertext oder Fehler. Ein Fehler sagt, was los ist, und bietet den nächsten Versuch an.
export function Status({ error, empty, shape = 'rows' }) {
  if (!error && empty) return <p className="widget-note">{empty}</p>;
  if (!error) {
    // Beim Laden steht schon die Form dessen da, was gleich erscheint: ein Raster oder eine Liste
    const count = shape === 'grid' ? 12 : 6;
    return (
      <>
        <p className="sr-only" role="status">
          Lädt …
        </p>
        <div className={shape === 'grid' ? 'grid skeleton' : 'skeleton rows'} aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <span key={i}>
              <i />
              <b />
              <b />
            </span>
          ))}
        </div>
      </>
    );
  }
  return (
    <p className="widget-note failure" role="alert">
      {error}{' '}
      <button className="link" onClick={() => window.dispatchEvent(new Event(RETRY))}>
        Erneut versuchen
      </button>
    </p>
  );
}

// Öffnet die Auswahl "Zur Playlist hinzufügen" für einen oder mehrere Titel
export const addToPlaylist = (tracks) => window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: tracks }));

export const PLAYED = { includeItemTypes: 'Audio', recursive: true, filters: 'IsPlayed', sortOrder: 'Descending' };

export const ALBUM_LAYOUTS = [['grid'], ['list']];

export function remembered(key, choices, fallback) {
  try {
    const value = localStorage.getItem(key);
    return choices.some(([id]) => id === value) ? value : fallback;
  } catch {
    return fallback;
  }
}
export function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ohne Speicher beginnt die App beim nächsten Mal auf dem ersten Reiter
  }
}
