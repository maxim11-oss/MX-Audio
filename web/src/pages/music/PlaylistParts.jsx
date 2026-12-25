// Bausteine, die Playlistseite und Favoriten teilen: Suche und Sortieren über der Liste, Kopf beim Laden
import { Icon } from '../../icons.jsx';
import { useNarrow } from '../../narrow.js';
import Menu from '../../Menu.jsx';
import { ListArt } from '../../playlistArt.jsx';
import { ZoomableCover } from '../../CoverZoom.jsx';
import { ddStyle, tintStyle, titleStep } from './DetailHead.jsx';
import { PLAYLIST_SORTS } from './playlistSort.js';
import { Status } from './shared.jsx';

// Suche in der Playlist (nur am Handy sichtbar, phone.css). Sie steht direkt über der Liste neben dem Sortieren: So
// beginnt die Seite wie ein Album mit dem Cover, und beim Tippen sieht man die Treffer.
export function ListFilter({ query, onQuery }) {
  return (
    <label className="list-filter">
      <Icon name="search" size={18} />
      <input className="bare" type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Suchen" aria-label="In Playlist suchen" />
    </label>
  );
}

// sorts: wählbare Sortierungen; noch einmal dieselbe dreht die Richtung
// Am Handy nur das Symbol; gewählt ist etwas anderes als die eigene Reihenfolge, steht es als Wort daneben
export function SortMenu({ sort, onSort, sorts = Object.keys(PLAYLIST_SORTS), children }) {
  const narrow = useNarrow();
  return (
    <div className="pl-sort">
      <Menu
        label={`Sortieren: ${PLAYLIST_SORTS[sort.by].label}`}
        className={narrow ? 'lib-sort-btn' : 'chip-action'}
        face={
          narrow ? (
            <>
              <Icon name="sort-line" size={24} />
              {sort.by !== 'custom' && <span>{PLAYLIST_SORTS[sort.by].label}</span>}
            </>
          ) : <>
            <Icon name="sort" size={16} />
            <span>
              <span className="pl-sort-word">Sortieren: </span>
              {PLAYLIST_SORTS[sort.by].label}
            </span>
          </>
        }
      >
        {sorts.map((by) => (
          <button key={by} role="menuitem" className={sort.by === by ? 'pl-sort-on' : undefined} aria-current={sort.by === by || undefined} onClick={() => onSort(by)}>
            <span>{PLAYLIST_SORTS[by].label}</span>
            {sort.by === by && by !== 'custom' && <Icon name={sort.desc ? 'chevron-down' : 'chevron-up'} size={14} />}
          </button>
        ))}
      </Menu>
      {children}
    </div>
  );
}

export const NoHits = ({ query }) => <p className="widget-note bib-nohits" role="status">Kein Titel passt zu „{query.trim()}“.</p>;

// Solange die Titel laden (oder wenn das nicht klappt), stehen Bild, Name und Farbe schon da, wo sie bleiben: Die Seite
// füllt sich, statt zu springen, und bei einer Störung ist klar, welche Playlist gemeint ist.
// Eine gewöhnliche Funktion und derselbe Aufbau wie im fertigen Kopf (PlaylistDetail, FavoritesDetail; null hält Plätze
// frei): So behält React Kopf, Bild und Titel, wenn die Titel da sind. Als eigene Komponente baute es alles neu, das
// Bild war kurz weg und blendete ein zweites Mal ein.
// face (wahlweise): fertiges Bild statt Cover oder Mosaik
export function pendingHead({ name, imageId, art, tint, error, face }) {
  return (
    <>
      {null}
      <header className="detail tinted dd-head bib-pending" style={{ ...tintStyle(tint), ...ddStyle(tint, imageId || art) }}>
        {face || (imageId ? <ZoomableCover id={imageId} size={520} label={`Cover von ${name} groß anzeigen`} /> : art?.length ? <ListArt ids={art} /> : <span className="mix-art list-art pm-art empty pm-art-head">{error && <Icon name="musik" size={48} />}</span>)}
        <div>
          <h1 className={titleStep(name)}>{name}</h1>
          {null}
          <p className="dd-meta">Playlist</p>
          <p className="detail-meta">Playlist</p>
          <div className="actions" aria-hidden="true" />
        </div>
      </header>
      <Status error={error} />
    </>
  );
}
