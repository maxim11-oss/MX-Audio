// Bausteine der Bibliothek: Zeile, Buchstabenleiste, Leiste mit Sortierung, Ziehen zum Sortieren
import { memo, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import Menu, { cancelContextMenu, openContextMenu } from '../../Menu.jsx';
import { ShareItem } from '../../ShareSheet.jsx';
import { initialOfName } from '../../sortName.js';
import { tap } from '../../haptics.js';
import { notice } from '../../toast.js';
import { FolderArt, PlaylistArt } from '../../playlistArt.jsx';
import { liftItem } from './dragSort.js';
import { ViewMenu } from '../../TitleBar.jsx';
import { useNarrow } from '../../narrow.js';
import { isPinned, isSpecialPin, movePin, togglePin } from '../../pins.js';
import { inLibrary, removeLibraryFolder, toggleLibrary, useFoldersAvailable, useLibrary } from '../../library.js';
import { moveToFolderDialog, renameFolderDialog } from './FolderDialogs.jsx';

// Einträge im Menü einer Zeile. Sie entstehen erst beim Öffnen (Menu.jsx): Die Suche in der Bibliothek und das Abonnement
// darauf kosten so nur das offene Menü etwas, nicht jede der oft über tausend Zeilen bei jeder Änderung.
function LibRowMenuItems({ entry, open, pinned, onClick, saved, onPlay, onDownload }) {
  const inside = inLibrary(useLibrary(), entry.id);
  const folders = useFoldersAvailable();
  const folder = entry.type === 'folder';
  return (
    <>
      {folder && (
        <>
          <button role="menuitem" onClick={() => renameFolderDialog(entry)}>
            Umbenennen
          </button>
          <button
            role="menuitem"
            onClick={() => {
              removeLibraryFolder(entry.id);
              notice('Ordner gelöscht, die Playlists stehen wieder in der Bibliothek', 3000);
            }}
          >
            Ordner löschen
          </button>
        </>
      )}
      {onPlay && !folder && entry.type !== 'artist' && (
        <>
          <button role="menuitem" onClick={() => onPlay(entry, 'play')}>
            Abspielen
          </button>
          <button role="menuitem" onClick={() => onPlay(entry, 'shuffle')}>
            Zufällig abspielen
          </button>
          <button role="menuitem" onClick={() => onPlay(entry, 'next')}>
            Als Nächstes
          </button>
          {onDownload && (
            <button role="menuitem" onClick={() => onDownload(entry, saved)}>
              {saved ? 'Download entfernen' : 'Herunterladen'}
            </button>
          )}
        </>
      )}
      {/* Die Favoriten gehören immer dazu und stehen immer bei den Angehefteten */}
      {!isSpecialPin(entry.id) && !folder && (
        <>
          <button
            role="menuitem"
            onClick={() => {
              notice(toggleLibrary(entry) ? 'Zur Bibliothek hinzugefügt' : 'Aus der Bibliothek entfernt');
            }}
          >
            {inside ? 'Aus Bibliothek entfernen' : 'Zur Bibliothek hinzufügen'}
          </button>
          <button role="menuitem" onClick={() => togglePin(entry)}>
            {pinned ? 'Lösen' : 'Anheften'}
          </button>
        </>
      )}
      {/* Dasselbe wie Ziehen, ohne Geste (für Bedienungshilfen und unruhige Hände) */}
      {pinned && (
        <>
          <button role="menuitem" onClick={() => movePin(entry.id, -1)}>
            Nach vorne
          </button>
          <button role="menuitem" onClick={() => movePin(entry.id, 1)}>
            Nach hinten
          </button>
        </>
      )}
      {entry.type === 'playlist' && folders && (
        <button role="menuitem" onClick={() => moveToFolderDialog({ id: entry.id, name: entry.name })}>
          In Ordner verschieben …
        </button>
      )}
      {entry.type === 'playlist' && <ShareItem target={{ type: 'playlist', id: entry.id, name: entry.name }} />}
      <button role="menuitem" onClick={(e) => (folder ? onClick?.(e) : open(entry))}>
        Öffnen
      </button>
    </>
  );
}

// Eine Zeile der Bibliothek auf dem Handy. Lange drücken öffnet wie bei Spotify ein kleines Menü zum Anheften;
// der Knopf dafür liegt unsichtbar am rechten Rand, damit das Menü dort aufgeht.
// drag: Eigenschaften zum Verschieben angehefteter Kacheln (usePinDrag)
// live: 'playing' oder 'paused', wenn gerade aus diesem Album oder dieser Playlist gehört wird; saved: liegt
// vollständig auf dem Handy; onPlay(entry, next) spielt den Eintrag ab oder reiht ihn als Nächstes ein
// row: Stelle in der langen Liste (useRowWindow.jsx)
// Gemerkt wie die Titelzeilen: In einer Liste mit 800 Alben zeichnet nur neu, was sich an der Zeile selbst ändert
export const LibRow = memo(function LibRow({ entry, open, pinned, onClick, art, coverSize = 240, current, drag, live, saved, onPlay, onDownload, bare, row }) {
  const folder = entry.type === 'folder';
  return (
    <div
      {...drag}
      data-row={row}
      className={['card-wrap lib-row', pinned && 'pinned', current && 'on', drag?.className].filter(Boolean).join(' ')}
      onContextMenu={(e) => {
        drag?.onContextMenu?.(e);
        if (!entry.type || e.defaultPrevented) return;
        if (!openContextMenu(e)) e.preventDefault();
      }}
    >
      <button className="card" onClick={onClick || ((e) => open(entry, e.currentTarget.querySelector('.cover')))}>
        {bare ? null : art || (folder ? <FolderArt lists={entry.lists} /> : entry.type === 'playlist' ? <PlaylistArt id={entry.id} imageId={entry.imageId} size={coverSize} /> : <Cover id={entry.imageId} size={coverSize} className={entry.type === 'artist' ? 'round' : undefined} />)}
        <strong className={live ? 'lib-live' : undefined}>{entry.name}</strong>
        <small>
          {live && (
            <span className={live === 'playing' ? 'eq lib-eq' : 'eq lib-eq still'} role="img" aria-label="Läuft gerade">
              <i />
              <i />
              <i />
            </span>
          )}
          {pinned && (
            <span className="pin-mark" role="img" aria-label="Angeheftet">
              <Icon name="pin" size={13} />
            </span>
          )}
          {saved && (
            <span className="dl-mark" role="img" aria-label="Heruntergeladen">
              <Icon name="downloaded" size={13} />
            </span>
          )}
          {entry.sub}
        </small>
      </button>
      {entry.type && (
        <Menu
          label={`Mehr zu ${entry.name}`}
          className="icon-btn lib-row-menu"
          head={{ imageId: entry.imageId, title: entry.name, subtitle: entry.sub, round: entry.type === 'artist' }}
        >
          <LibRowMenuItems entry={entry} open={open} pinned={pinned} onClick={onClick} saved={saved} onPlay={onPlay} onDownload={onDownload} />
        </Menu>
      )}
    </div>
  );
});

// Lange Listen der Bibliothek: Der erste Schwung steht sofort, der Rest kommt in kleinen Portionen nach, ohne
// dass man scrollen muss (anders als useChunked: Buchstabenleiste und schnelles Wischen brauchen bald alle
// Zeilen). key steht für die Ansicht (Chip, Sortierung, Suche); wechselt sie, beginnt die Liste wieder klein.
export function useGrowing(items, key, first = 40, step = 120) {
  const [state, setState] = useState({ key, count: first });
  let count = state.count;
  if (state.key !== key) {
    count = first;
    setState({ key, count: first });
  }
  const total = items.length;
  useEffect(() => {
    if (count >= total) return undefined;
    const timer = setTimeout(() => setState((now) => (now.key === key ? { key, count: now.count + step } : now)), 40);
    return () => clearTimeout(timer);
  }, [count, total, key]);
  return count >= total ? items : items.slice(0, count);
}

// Sortieren nach Namen und Buchstabenleiste: überall derselbe Schlüssel (sortName.js)
export const initialOf = initialOfName;

// Buchstabenleiste am rechten Rand (Handy, alphabetische Sortierung): Antippen oder mit dem Finger darüberfahren
// springt zum ersten Eintrag mit diesem Buchstaben. find(Buchstabe) liefert dessen Zeile.
export function AlphaRail({ letters, find }) {
  const [active, setActive] = useState(null);
  const last = useRef(null);
  const pick = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.max(0, Math.min(letters.length - 1, Math.floor(((e.clientY - box.top) / box.height) * letters.length)));
    const letter = letters[at];
    if (letter === last.current) return;
    last.current = letter;
    setActive(letter);
    tap(5);
    // Zweimal: Zeilen außerhalb des Bildes haben nur eine geschätzte Höhe, erst der zweite Sprung sitzt genau
    const jump = () => find(letter)?.scrollIntoView({ block: 'start' });
    jump();
    requestAnimationFrame(jump);
  };
  const end = () => {
    last.current = null;
    setActive(null);
  };
  return (
    <>
      <div
        className="alpha-rail"
        role="group"
        aria-label="Zu einem Buchstaben springen"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => last.current !== null && pick(e)}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {letters.map((letter) => (
          <span key={letter} className={letter === active ? 'on' : undefined}>
            {letter}
          </span>
        ))}
      </div>
      {active && (
        <div className="alpha-bubble" aria-hidden="true">
          {active}
        </div>
      )}
    </>
  );
}

// Angeheftetes zuerst (in der Reihenfolge der Pins), dann der Rest in seiner Sortierung
export function pinnedFirst(entries, pins) {
  const pinned = pins.map((pin) => entries.find((e) => e.id === pin.id) || pin);
  return [...pinned, ...entries.filter((e) => !isPinned(pins, e.id))];
}

export const NO_ROWS = [];
export const SIDE_VIEWS = [['compact'], ['list'], ['grid']];
// Die Sortierung gilt für alles, was nicht angeheftet ist. Angeheftetes steht immer, wie es gezogen wurde (Version
// 0.9.74 sortierte es mit um; das warf die eigene Reihenfolge durcheinander).
export const LIB_SORTS = [['recent'], ['added'], ['name'], ['creator']];
const LIB_SORT_LABELS = { recent: 'Zuletzt gespielt', added: 'Zuletzt hinzugefügt', name: 'Alphabetisch', creator: 'Ersteller' };
// Die Chips der Bibliothek in Spotifys Reihenfolge (Genres nur in der großen Ansicht am Handy)
export const LIB_FILTERS = [
  ['playlists', 'Playlists'],
  ['albums', 'Alben'],
  ['artists', 'Künstler'],
];

// Was die Bibliothek sagt, wenn unter dem gewählten Chip noch nichts steht
export const LIB_EMPTY = {
  all: 'Deine Bibliothek ist noch leer. Über das Plus auf einer Album-, Künstler- oder Playlistseite kommt etwas hinzu.',
  playlists: 'Noch keine Playlists in deiner Bibliothek. Leg eine an oder nimm eine über das Plus auf ihrer Seite auf.',
  albums: 'Noch keine Alben in deiner Bibliothek. Über das Plus auf einer Albumseite kommt eines hinzu.',
  artists: 'Noch keine Künstler in deiner Bibliothek. Über das Plus auf einer Künstlerseite kommt einer hinzu.',
};

// Die Zeile über der Bibliothek, wie bei Spotify: links Suchen und Sortieren, rechts Raster oder Liste
export function LibraryBar({ sort, onSort, layout, onLayout, query, onQuery, view, onView, compact = false }) {
  const narrow = useNarrow();
  const [searching, setSearching] = useState(Boolean(query));
  const field = useRef(null);
  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);
  const close = () => {
    onQuery('');
    setSearching(false);
  };
  // Am Handy öffnet die Lupe oben im Kopf das Suchfeld dieser Zeile
  useEffect(() => {
    if (!compact) return undefined;
    const openSearch = () => {
      setSearching(true);
      field.current?.focus();
    };
    window.addEventListener('app:lib-search', openSearch);
    return () => window.removeEventListener('app:lib-search', openSearch);
  }, [compact]);
  return (
    <div className="toolbar lib-bar">
      {searching ? (
        <label className="lib-search">
          <Icon name="search" size={16} />
          <input
            ref={field}
            className="bare"
            type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && close()}
            placeholder="In Bibliothek suchen"
            aria-label="In Bibliothek suchen"
          />
          <button className="icon-btn" onClick={close} aria-label="Suche schließen">
            <Icon name="close" size={16} />
          </button>
        </label>
      ) : (
        onQuery && !compact && (
          <button className="icon-btn" onClick={() => setSearching(true)} aria-label="In Bibliothek suchen" title="In Bibliothek suchen">
            <Icon name="search" size={18} />
          </button>
        )
      )}
      {!searching && narrow && (
        // Handy: eigenes Sheet statt des Android-Auswahlfensters (grauer Systemdialog, grüner Fokusrahmen)
        <Menu
          label="Sortieren"
          className="lib-sort lib-sort-btn"
          face={
            <>
              <Icon name="sort" size={16} />
              <span>{LIB_SORT_LABELS[sort]}</span>
              <Icon name="chevron-down" size={14} />
            </>
          }
        >
          {LIB_SORTS.map(([id]) => (
            <button key={id} role="menuitem" className="view-choice" aria-current={sort === id ? 'true' : undefined} onClick={() => onSort(id)}>
              {LIB_SORT_LABELS[id]}
              {sort === id && <Icon name="check" size={16} />}
            </button>
          ))}
        </Menu>
      )}
      {!searching && !narrow && (
        <span className="lib-sort">
          <Icon name="sort" size={16} />
          <label className="select">
            Sortieren
            <select value={sort} onChange={(e) => onSort(e.target.value)} aria-label="Sortieren">
              {LIB_SORTS.map(([id]) => (
                <option key={id} value={id}>
                  {LIB_SORT_LABELS[id]}
                </option>
              ))}
            </select>
          </label>
        </span>
      )}
      <span className="lib-gap" />
      {onView && !searching && <ViewMenu view={view} onView={onView} />}
      {onLayout && !searching && (
        <button className="icon-btn" onClick={() => onLayout(layout === 'grid' ? 'list' : 'grid')} aria-label={layout === 'grid' ? 'Als Liste zeigen' : 'Als Raster zeigen'}>
          <Icon name={layout === 'grid' ? 'list' : 'grid'} size={18} />
        </button>
      )}
    </div>
  );
}

// Angeheftete Kacheln direkt verschieben: am Handy kurz gedrückt halten, dann ziehen; mit der Maus einfach ziehen. Die
// Kachel folgt dem Finger, die übrigen rücken beiseite und zeigen den neuen Platz (dragSort.js). Losgelassen gleitet sie
// dorthin, dann gilt onMove(gezogene, die an deren Platz sie kommt). Solange gezogen wird, scrollt nur der Rand mit.
// hold: Ref, die ListMotion anhält, während die neue Reihenfolge gezeichnet wird (alles steht dann schon richtig)
export function usePinDrag(onMove, hold) {
  const [dragging, setDragging] = useState(null); // Kennung der gehobenen Kachel
  const state = useRef(null);
  const stop = useRef(() => {});
  const commit = useRef(onMove);
  commit.current = onMove;
  useEffect(() => () => stop.current(), []);
  const begin = (e, id) => {
    if (e.button > 0 || state.current?.active) return;
    stop.current();
    const element = e.currentTarget;
    const s = { id, x: e.clientX, y: e.clientY, active: false, mouse: e.pointerType === 'mouse', lift: null };
    state.current = s;
    const blockScroll = (ev) => (s.active || s.held) && ev.cancelable && ev.preventDefault();
    const activate = () => {
      const items = [...element.parentElement.children].filter((node) => node.dataset.pinId);
      const from = items.indexOf(element);
      if (from === -1) return;
      s.active = true;
      s.ids = items.map((node) => node.dataset.pinId);
      // In der Liste (alle untereinander) nur auf und ab, im Raster frei
      const [first, second] = items.map((node) => node.offsetLeft);
      s.lift = liftItem({ items, from, x: s.x, y: s.y, vertical: second === undefined || first === second, onSlot: () => tap(6) });
      tap(12);
      setDragging(id);
    };
    // Mit dem Finger hebt langes Drücken die Kachel nicht sofort: Es "hält" nur (held), und das Menü der Zeile
    // (contextmenu, Menu.jsx) geht beim Loslassen auf, wie bei Spotify. Bewegt sich der Finger nach dem Halten,
    // wird daraus Verschieben, und das wartende Menü bleibt zu. Mit der Maus wird sofort gezogen.
    const hold_ = !s.mouse;
    const timer = s.mouse ? null : setTimeout(() => (s.held = true), 380);
    const move = (ev) => {
      if (!s.active) {
        const far = Math.hypot(ev.clientX - s.x, ev.clientY - s.y);
        if (s.mouse && far > 6) activate();
        else if (hold_ && s.held && far > 10) {
          // Das Menü, falls schon offen oder beim Loslassen fällig, bleibt nicht unter der Kachel stehen
          cancelContextMenu();
          document.querySelector('[popover="auto"]:popover-open')?.hidePopover?.();
          activate();
        } else if (!s.mouse && !s.held && far > 10) finish(false);
        if (!s.active) return;
      }
      s.lift.move(ev.clientX, ev.clientY);
    };
    const finish = (done = true) => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      document.removeEventListener('touchmove', blockScroll);
      stop.current = () => {};
      if (!s.active) return;
      // Der Klick nach dem Loslassen öffnet nicht die Kachel
      s.dropped = true;
      setTimeout(() => (s.dropped = false), 0);
      s.lift.drop((from, to) => {
        s.active = false;
        if (hold) hold.current = true;
        flushSync(() => {
          setDragging(null);
          if (from !== to) commit.current(s.ids[from], s.ids[to]);
        });
        if (hold) hold.current = false;
        if (from !== to) tap(15);
      }, !done);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    document.addEventListener('touchmove', blockScroll, { passive: false });
    stop.current = () => finish(false);
  };
  // Was jede angeheftete Kachel bekommt
  const props = (id) => ({
    'data-pin-id': id,
    className: dragging === id ? 'dragging' : undefined,
    onPointerDown: (e) => begin(e, id),
    onClickCapture: (e) => {
      if (state.current?.dropped) {
        state.current.dropped = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    // Langes Drücken öffnet sonst das Menü der Kachel
    onContextMenu: (e) => {
      // Nur, wenn die Kachel schon gehoben ist; sonst öffnet langes Drücken das Menü der Zeile
      if (state.current && !state.current.mouse && state.current.active) e.preventDefault();
    },
  });
  return { dragging: Boolean(dragging), props };
}
