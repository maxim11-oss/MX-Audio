// Titelliste mit Zeilen, Spaltenkopf, Mehrfachauswahl und Menüs
import { Eq } from '../../Eq.jsx';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clock, count as numberText } from '../../format.js';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import Menu, { openContextMenu } from '../../Menu.jsx';
import { useNarrow } from '../../narrow.js';
import { toTrack, usePlayerActions, usePlayerValue } from '../../player.jsx';
import { TrackMenuItems } from '../../TrackMenu.jsx';
import { openInMusic } from '../../musicNav.js';
import { songView } from '../../dna.jsx';
import ArtistLinks from '../../ArtistLinks.jsx';
import { swipe } from '../../swipe.js';
import { tap } from '../../haptics.js';
import { notice } from '../../toast.js';
import { columnSteps, columnTemplates, dayText, releaseText } from '../../trackColumns.js';
import { Avatar } from '../../ShareSheet.jsx';
import { ColumnGrip, ColumnMenu, useTrackView } from '../../trackView.jsx';
import { isDownloaded, offlineAvailable } from '../../offline.js';
import { addToPlaylist } from './shared.jsx';
import { useNow } from './PlayButtons.jsx';
import { queueKeys } from '../../queueKeys.js';
import { drawPieces, useRowWindow } from '../../useRowWindow.jsx';
import { useHeardPlays } from '../../heardPlays.js';
import { prefetchHeads } from '../../prefetchHeads.js';
import { Heart } from '../../konzept/Heart.jsx';
const PlaysWho = lazy(() => import('./PlaysWho.jsx'));

// Eine Zeile der Titelliste. Sie ist gemerkt und zeichnet sich nur neu, wenn sich etwas an ihr selbst ändert
// (läuft gerade, Favorit, ausgewählt, gerade eingereiht); ihre Handler holt sie beim Antippen aus host.
// Link in einer Titelzeile (die Zeile ist selbst ein Knopf, darum ein Span): Mit der Maus öffnet ein Klick das Ziel,
// Finger und Stift tippen wie bisher die ganze Zeile an (spielt ab)
function RowLink({ onGo, children }) {
  return (
    <span
      role="link"
      tabIndex={-1}
      className="row-link"
      onClick={(e) => {
        if (e.nativeEvent.pointerType !== 'mouse') return;
        e.stopPropagation();
        onGo();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {children}
    </span>
  );
}
const albumOf = (item) => item.AlbumId && { type: 'album', id: item.AlbumId, name: item.Album };

const TrackRow = memo(function TrackRow({ item, track, i, number, current, playing, favorite, downloaded, selected, bulk, queued, showAlbum, showPlays, count, removable, table, artistCol, albumCol = true, noCover, hideTime, steps, addedAt, addedExact, byId, byName, host }) {
  return (
    <li
      data-row={i}
      className={[current && 'on', selected && 'selected', queued && 'queued'].filter(Boolean).join(' ')}
      onContextMenu={(e) => {
        // Rechtsklick öffnet das Menü an der Maus
        if (!openContextMenu(e, { atPointer: true })) e.preventDefault();
      }}
      {...swipe({
        threshold: 90,
        onArm: () => tap(10),
        onRight: () => {
          host.current.player.playNext([track]);
          host.current.queued(i);
          tap(15);
          notice('Zur Warteschlange hinzugefügt');
        },
      })}
    >
      <button className={['track', showAlbum && !noCover && 'with-cover', showPlays && 'with-plays'].filter(Boolean).join(' ')}
        onClick={(e) => {
          // Mit der Maus wählt ein Klick die Zeile nur aus; Doppelklick oder die Titelnummer spielt ab.
          // Finger und Tastatur spielen wie gewohnt sofort.
          if (e.nativeEvent.pointerType !== 'mouse' || e.target.closest('.track-no')) host.current.play(item);
          else host.current.select(i, e);
        }}
        onDoubleClick={() => host.current.play(item)}
        // Umschalt+Eingabe zeigt per Tastatur, wer wie oft gehört hat (das Feld in der Zeile ist kein eigener Tab-Stopp)
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !e.shiftKey || !count) return;
          const cell = e.currentTarget.querySelector('.track-plays[data-who]');
          if (!cell) return;
          e.preventDefault();
          e.stopPropagation();
          const anchor = cell.getBoundingClientRect();
          const where = cell.closest('dialog[open]') || document.body;
          host.current.whoPlayed((open) => (open?.item === item ? null : { item, anchor, where, el: cell }));
        }}
      >
        <span className="track-no mono" title="Abspielen">
          <span className="track-index">
            {current && playing ? <Eq label="läuft" /> : <span className="dd-num">{number}</span>}
            {/* PC-Tabelle: der pausierte, aktuelle Titel zeigt statt der Nummer die stehende Pegelanzeige */}
            {table && current && !playing && <Eq still className="dd-paused" label="pausiert" />}
          </span>
          <span className="track-go">
            <Icon name="play" size={14} />
          </span>
        </span>
        {showAlbum && !noCover && <Cover id={track.imageId} size={96} />}
        <span className="track-title">
          <strong>
            {/* Mit der Maus: der Name öffnet die SongDNA des Songs (Maxim 8.12., vorher spielte er ab), Künstler und
                Album öffnen ihre Seite. Titel ohne SongDNA (Spotify, lokale Dateien) spielen weiter ab */}
            <RowLink onGo={() => (track.id && !track.spotify && !track.local ? openInMusic(songView(track.id, item.Name, track.imageId)) : host.current.play(item))}>{item.Name}</RowLink>
          </strong>
          <small>
            {/* Wie bei Spotify: der grüne Pfeil vor dem Künstler, wenn der Titel auf dem Handy liegt */}
            {downloaded && !(artistCol && !hideTime) && (
              <span className="track-dl" title="Heruntergeladen">
                <Icon name="downloaded" size={14} />
              </span>
            )}
            {artistCol ? null : (
              <>
                <ArtistLinks track={track} className="row-link" inRow />
                {showAlbum && item.Album && (
                  <span className={table ? `dd-inline-album until-${steps?.album || 720}` : undefined}>
                    {track.artist ? ' · ' : ''}
                    {albumOf(item) ? <RowLink onGo={() => openInMusic(albumOf(item))}>{item.Album}</RowLink> : item.Album}
                  </span>
                )}
              </>
            )}
          </small>
        </span>
        {/* PC-Tabelle: Album als eigene Spalte (am Handy ausgeblendet, detail-desktop.css) */}
        {/* Kompakt (trackView.jsx): Künstler als eigene Spalte, vor dem Album wie bei Spotify */}
        {artistCol && (
          <span className="track-artist" title={track.artist}>
            <ArtistLinks track={track} className="row-link" inRow />
          </span>
        )}
        {table && showAlbum && albumCol && (
          <span className={steps ? `track-album from-${steps.album}` : 'track-album'} title={item.Album}>
            {albumOf(item) ? <RowLink onGo={() => openInMusic(albumOf(item))}>{item.Album}</RowLink> : item.Album}
          </span>
        )}
        {steps?.by && (
          <span className={`track-extra track-by from-${steps.by}`} title={byName}>
            {byName && (
              <span>
                <Avatar id={byId} name={byName} />
                <span>{byName}</span>
              </span>
            )}
          </span>
        )}
        {/* Ohne Vermerk ist nur bekannt, ab wann es frühestens war (server/playlistEntries.js) */}
        {steps?.added && (
          <span className={`track-extra from-${steps.added}`} title={addedAt && !addedExact ? `Frühestens am ${dayText(addedAt)}, der genaue Tag ist nicht bekannt` : undefined}>
            {addedAt ? `${addedExact ? '' : 'ab '}${dayText(addedAt)}` : ''}
          </span>
        )}
        {steps?.release && <span className={`track-extra from-${steps.release}`}>{releaseText(item)}</span>}
        {showPlays && (
          <span
            className={count ? 'track-plays mono who' : 'track-plays mono'}
            data-who={count ? '' : undefined}
            title={count ? `${count}-mal gehört. Antippen oder Umschalt+Eingabe: von wem` : undefined}
            {...(count
              ? {
                  role: 'button',
                  tabIndex: -1,
                  // Antippen zeigt, wer wie oft gehört hat; die Zeile selbst spielt dabei nicht los
                  onClick: (e) => {
                    e.stopPropagation();
                    const anchor = e.currentTarget.getBoundingClientRect();
                    const where = e.currentTarget.closest('dialog[open]') || document.body;
                    const el = e.currentTarget;
                    host.current.whoPlayed((open) => (open?.item === item ? null : { item, anchor, where, el }));
                  },
                  onDoubleClick: (e) => e.stopPropagation(),
                }
              : {})}
          >
            {count == null ? '' : table ? numberText(count) : count}
            {count != null && (
              <>
                <span className="wide-only"> {count === 1 ? 'Wiedergabe' : 'Wiedergaben'}</span>
                <span className="narrow-only">{'\u00a0'}Mal</span>
              </>
            )}
          </span>
        )}
        {!hideTime && (
          <span className="mono dim">
            {/* Kompakt: der Haken fürs Heruntergeladene steht wie bei Spotify vor der Dauer */}
            {downloaded && artistCol && (
              <span className="track-dl" title="Heruntergeladen">
                <Icon name="downloaded" size={14} />
              </span>
            )}
            {clock(track.durationMs / 1000)}
          </span>
        )}
      </button>
      <button
        className={favorite ? 'icon-btn lit' : 'icon-btn'}
        onClick={() => {
          tap();
          host.current.player.toggleFavorite(track);
        }}
        aria-pressed={favorite}
        aria-label={`${item.Name}: Favorit`}
        title="Favorit"
        // Lokale Dateien (localMusic.js) können kein Favorit sein; der Platz bleibt, damit die Spalten stimmen
        {...(track.local && { style: { visibility: 'hidden' }, tabIndex: -1, 'aria-hidden': true })}
      >
        <Heart on={favorite} id={track.id} size={18} />
      </button>
      <Menu label={`Mehr zu ${item.Name}`} head={{ imageId: track.imageId, title: item.Name, subtitle: track.artist }}>
        {/* Gehört die Zeile zu einer Auswahl aus mehreren Titeln, gilt das Menü für alle */}
        {bulk ? (
          <BulkMenuItems host={host} />
        ) : (
          <TrackMenuItems track={track} favorite="narrow">
            {removable && <button role="menuitem" onClick={() => host.current.onRemove(item)}>Aus dieser Playlist entfernen</button>}
          </TrackMenuItems>
        )}
      </Menu>
    </li>
  );
});

// Die Menüeinträge für eine Auswahl aus mehreren Titeln, dieselben Aktionen wie in der Leiste darunter
function BulkMenuItems({ host }) {
  const { player, chosenTracks, forPlaylist } = host.current;
  return (
    <>
      <span className="menu-label" role="presentation">{chosenTracks.length} Titel ausgewählt</span>
      <button role="menuitem" onClick={() => player.playNext(chosenTracks)}>Als Nächstes spielen</button>
      <button role="menuitem" onClick={() => player.addToQueue(chosenTracks)}>Ans Ende der Warteschlange</button>
      {forPlaylist.length > 0 && (
        <button role="menuitem" onClick={() => addToPlaylist(forPlaylist.map((item) => ({ id: item.Id, name: item.Name })))}>
          Zur Playlist hinzufügen …
        </button>
      )}
      <button role="menuitem" onClick={() => chosenTracks.forEach((track) => player.toggleFavorite(track, true))}>Zu den Favoriten</button>
    </>
  );
}

const NO_IDS = new Set();
const downloadedIn = (items) => {
  const out = new Set();
  for (const item of items) if (!item.Missing && isDownloaded(item.Id)) out.add(item.Id);
  return out;
};
const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
// Menge der heruntergeladenen Titel aus items; bleibt dasselbe Objekt, solange sie sich nicht ändert
function useDownloaded(items) {
  const [tick, setTick] = useState(0);
  const known = useRef(NO_IDS);
  const latest = useRef(items);
  latest.current = items;
  const ids = useMemo(() => {
    const next = offlineAvailable ? downloadedIn(items) : NO_IDS;
    if (!sameSet(known.current, next)) known.current = next;
    return known.current;
  }, [items, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!offlineAvailable) return undefined;
    const update = () => {
      if (!sameSet(known.current, downloadedIn(latest.current))) setTick((n) => n + 1);
    };
    window.addEventListener('app:offline', update);
    return () => window.removeEventListener('app:offline', update);
  }, []);
  return ids;
}

// from: Herkunft für den großen Player ({ label, name }), etwa die Playlist, aus der abgespielt wird
export function TrackList({ items, numbered, showAlbum, showPlays: playsProp, plays, context, onRemove, from, table, view, entries }) {
  // Album- und Playlistseite am PC: Ansicht, Spalten und Spaltenbreiten wie bei Spotify wählbar (trackView.jsx).
  // view: 'album' (oder true), 'playlist' bzw. 'favorites'. Ohne view bleibt alles wie bisher.
  // entries: wann und von wem die Titel kamen (usePlaylistEntries.js), nur bei Playlists
  const kind = view === 'playlist' || view === 'favorites' ? view : 'album';
  const columns = useTrackView(kind);
  const narrow = useNarrow();
  const own = Boolean(table && view && !narrow);
  const compact = own && columns.view !== 'list';
  const artistCol = Boolean(compact && columns.artist);
  // Playlists: Album als Spalte wählbar, in Kompakt ohne Cover
  const albumCol = own && kind !== 'album' ? columns.album : true;
  const noCover = own && kind !== 'album' && compact;
  const showPlays = own ? columns.plays : playsProp;
  const hideTime = own ? !columns.time : false;
  // „Wiedergaben“ heißt überall: alle Konten dieses Servers zusammen (Maxim 8.12.). Wer die Zahlen nicht mitgibt
  // (Startseite, Künstlerseite), bekommt sie hier geholt. Nie Jellyfins PlayCount: Das zählt nur das eigene Konto,
  // wer den Titel selbst nicht gehört hatte, sah dort 0.
  const fetched = useHeardPlays(showPlays && plays === undefined ? items.filter((item) => item.Id && !item.Missing).slice(0, 300).map((item) => item.Id).join(',') : '');
  const counts = plays === undefined ? fetched : plays;
  // Spalten der Reihe nach mit Breite; gezogene Breiten in Pixeln, sonst teilen sie sich den Platz mit dem Titel
  const sized = (id, auto) => (columns.widths?.[id] ? `${columns.widths[id]}px` : auto);
  const layout = own
    ? [
        ['no', '16px'],
        showAlbum && !noCover && ['cover', '40px'],
        ['title', 'minmax(0, 1fr)'],
        artistCol && ['artist', sized('artist', 'minmax(0, 0.7fr)')],
        showAlbum && albumCol && ['album', sized('album', 'minmax(0, 0.8fr)')],
        columns.by && ['by', sized('by', 'minmax(0, 0.6fr)')],
        columns.added && ['added', sized('added', '7.5rem')],
        columns.release && ['release', sized('release', '7.5rem')],
        showPlays && ['plays', sized('plays', '8rem')],
        !hideTime && ['time', '4.5rem'],
      ].filter(Boolean)
    : null;
  // Eine Fassung je Breite der Mitte (Containerabfragen in track-view.css): Ist es eng, fallen Spalten von hinten weg,
  // damit der Titel lesbar bleibt (trackColumns.js)
  const steps = useMemo(() => (own ? columnSteps(layout.map(([key]) => key), columns.widths) : null), [own, showAlbum, columns, showPlays]); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = own ? Object.fromEntries(Object.entries(columnTemplates(layout, steps)).map(([step, template]) => [`--dd-cols-${step}`, template])) : undefined;
  const has = (id) => !own || layout.some(([key]) => key === id);
  const listClass = ['tracks', table && 'dd-table', table && showAlbum && 'dd-album', table && showPlays && 'dd-plays', compact && 'dd-compact', own && 'dd-own'].filter(Boolean).join(' ');
  // Lange Listen: Nur die Zeilen im und um das Bild stehen im Dokument (useRowWindow.jsx)
  const { list, pieces, long, style, reveal } = useRowWindow({ total: items.length, kind: `${listClass} ${showAlbum} ${noCover} ${narrow}`, scroller: '.page-wrap' });
  const player = usePlayerActions();
  const { trackId, playing } = useNow();
  const isFavorite = usePlayerValue((p) => p.isFavorite);
  // Ausgewählte Zeilen (Stellen in items). Ein Klick wählt eine, Strg+Klick nimmt dazu oder weg,
  // Umschalt+Klick wählt alles bis zur zuletzt angeklickten Zeile.
  const [selected, setSelected] = useState(() => new Set());
  const anchor = useRef(null);
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
  }, [items.length]);
  // Einträge mit Missing stehen nur als Platzhalter in der Liste (fehlende Titel einer importierten Playlist)
  // Erst umrechnen, wenn eine Zeile oder die Auswahl den Titel braucht: Bei langen Playlists stand das Öffnen sonst still
  const trackAt = useMemo(() => {
    const made = new Map();
    return (i) => {
      if (!made.has(i)) made.set(i, !items[i] || items[i].Missing ? null : toTrack(items[i]));
      return made.get(i);
    };
  }, [items]);
  // Schlüssel hängen am Titel, nicht an der Stelle: Beim Suchen, Sortieren und Entfernen behalten die Zeilen ihr Cover
  const keys = useMemo(() => queueKeys(items.map((item) => ({ id: item.Missing ? `missing-${item.Artist}-${item.Name}` : item.Id }))), [items]);
  // Die Köpfe der ersten Titel liegen beim Abspielen schon auf der Platte des Servers (server/headCache.js)
  useEffect(() => {
    prefetchHeads(items.slice(0, 30).map((item) => (item.Missing || item.spotify ? null : item.Id)));
  }, [items]);
  // Welche Titel dieser Liste heruntergeladen sind (Abzeichen in der Zeile). Die Liste zeichnet nur neu, wenn sich
  // diese Menge ändert, nicht bei jedem Fortschritt.
  const downloadedIds = useDownloaded(items);
  // Die Zeilen sind einzeln gemerkt und holen ihre Handler erst beim Antippen von hier: So bleibt eine Zeile
  // unberührt, wenn sich nur der laufende Titel ändert
  const host = useRef(null);
  // Gehört die Liste zu einer größeren Reihenfolge, spielt die Liste diese ab und beginnt beim gewählten Titel
  const play = (item) => {
    const playable = items.filter((entry) => !entry.Missing);
    const queue = context ? context.map(toTrack) : playable.map(toTrack);
    const offset = context ? Math.max(0, context.indexOf(items[0])) : 0;
    player.playTracks(queue, offset + playable.indexOf(item), { from });
  };
  // Nach rechts gewischt: Der Titel kommt als Nächstes, die Zeile leuchtet kurz zur Bestätigung
  const [queued, setQueued] = useState(null);
  useEffect(() => {
    if (queued === null) return undefined;
    const timer = setTimeout(() => setQueued(null), 1400);
    return () => clearTimeout(timer);
  }, [queued]);

  const select = (i, e) => {
    const add = e.ctrlKey || e.metaKey;
    if (e.shiftKey && anchor.current !== null) {
      const next = add ? new Set(selected) : new Set();
      for (let n = Math.min(anchor.current, i); n <= Math.max(anchor.current, i); n++) if (!items[n].Missing) next.add(n);
      setSelected(next);
      return;
    }
    anchor.current = i;
    if (!add) return setSelected(new Set([i]));
    const next = new Set(selected);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setSelected(next);
  };
  const clear = () => {
    setSelected(new Set());
    anchor.current = null;
  };
  // Strg+A wählt die ganze Liste, Esc hebt die Auswahl auf. Pfeil hoch/runter, Pos1 und Ende wandern von Titel
  // zu Titel (statt dreimal Tab je Zeile); mit Umschalt wächst dabei die Auswahl.
  const onKeyDown = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
    if (step && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const from = Number(e.target.closest('li')?.dataset.row ?? -1);
      if (from === -1) return;
      // Platzhalter fehlender Titel überspringen; Pos1 und Ende suchen vom Rand her
      const dir = Number.isFinite(step) ? step : -Math.sign(step);
      let to = Number.isFinite(step) ? from + step : step > 0 ? items.length - 1 : 0;
      while (items[to]?.Missing) to += dir;
      if (!items[to]) to = from;
      e.preventDefault();
      reveal(to)?.querySelector('button.track')?.focus();
      if (e.shiftKey) {
        if (anchor.current === null) anchor.current = from;
        select(to, { shiftKey: true });
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelected(new Set(items.flatMap((item, n) => (item.Missing ? [] : [n]))));
    } else if (e.key === 'Escape' && selected.size) {
      e.stopPropagation();
      clear();
    }
  };
  const chosen = [...selected].sort((a, b) => a - b).filter((n) => trackAt(n));
  const chosenTracks = chosen.map((n) => trackAt(n));
  const forPlaylist = chosen.map((n) => items[n]).filter((item) => !item.spotify && !item.local);
  const [who, setWho] = useState(null); // { item, anchor }: wer den Titel wie oft gehört hat (PlaysWho.jsx)
  const closeWho = useCallback(() => setWho(null), []);
  host.current = { player, play, select, onRemove, queued: setQueued, chosenTracks, forPlaylist, whoPlayed: setWho };

  return (
    <>
    {who && (
      <Suspense fallback={null}>
        <PlaysWho item={who.item} anchor={who.anchor} el={who.el} host={who.where} onClose={closeWho} />
      </Suspense>
    )}
    {/* PC: Spaltenkopf der Tabelle (am Handy ausgeblendet) */}
    {table && (
      <div className={['dd-thead', showAlbum && has('cover') && 'dd-album', showPlays && 'dd-plays', own && 'dd-own'].filter(Boolean).join(' ')} style={cols}>
        <span className="dd-h-no" aria-hidden="true">#</span>
        <span className="dd-h-title" aria-hidden="true">Titel</span>
        {artistCol && (
          <span className="dd-h-artist">
            <span aria-hidden="true">Künstler</span>
            <ColumnGrip kind={kind} column="artist" label="Künstler" />
          </span>
        )}
        {showAlbum && albumCol && (
          <span className={steps ? `dd-h-album from-${steps.album}` : 'dd-h-album'}>
            <span aria-hidden="true">Album</span>
            {own && <ColumnGrip kind={kind} column="album" label="Album" />}
          </span>
        )}
        {own &&
          [
            ['by', 'Hinzugefügt von'],
            ['added', 'Hinzugefügt am'],
            ['release', 'Erschienen'],
          ].map(
            ([id, label]) =>
              steps[id] && (
                <span key={id} className={`dd-h-extra from-${steps[id]}`}>
                  <span aria-hidden="true">{label}</span>
                  <ColumnGrip kind={kind} column={id} label={label} />
                </span>
              )
          )}
        {showPlays && (
          <span className="dd-h-plays">
            <span aria-hidden="true">Wiedergaben</span>
            {own && <ColumnGrip kind={kind} column="plays" label="Wiedergaben" />}
          </span>
        )}
        {!hideTime && <span className="dd-h-time" aria-hidden="true"><Icon name="clock" size={16} /></span>}
        {own && <ColumnMenu kind={kind} />}
      </div>
    )}
    <ol ref={list} className={listClass + long} style={{ ...cols, ...style }} onKeyDown={onKeyDown}>
      {drawPieces(pieces, (i) => {
        const item = items[i];
        if (item.Missing) {
          return (
            <li key={keys[i]} data-row={i} className="missing">
              <div className={showAlbum && !noCover ? 'track with-cover' : 'track'}>
                <span className="track-no mono">{i + 1}</span>
                {showAlbum && !noCover && <Cover id={null} size={96} />}
                <span className="track-title">
                  <strong>{item.Name}</strong>
                  <small>{item.Artist}</small>
                </span>
                <span className="track-missing">Nicht vorhanden</span>
              </div>
            </li>
          );
        }
        const current = trackId === item.Id;
        const entry = entries?.items[item.Id];
        return (
          <TrackRow
            key={keys[i]}
            item={item}
            track={trackAt(i)}
            i={i}
            number={numbered ? (item.IndexNumber ?? i + 1) : i + 1}
            current={current}
            playing={current && playing}
            favorite={isFavorite(trackAt(i))}
            downloaded={downloadedIds.has(item.Id)}
            selected={selected.has(i)}
            bulk={selected.has(i) && chosen.length > 1}
            queued={queued === i}
            showAlbum={showAlbum}
            showPlays={showPlays}
            // Albumseite (own): nur die Zahl der Statistik; solange sie fehlt, bleibt die Zelle leer
            count={counts?.[item.Id]}
            removable={Boolean(onRemove)}
            table={table}
            artistCol={artistCol}
            albumCol={albumCol}
            noCover={noCover}
            hideTime={hideTime}
            steps={steps}
            addedAt={entry?.at}
            addedExact={entry?.exact}
            byId={entry?.by}
            byName={entries?.people[entry?.by]}
            host={host}
          />
        );
      })}
    </ol>
    {chosen.length > 1 && (
      <div className="selection-bar" role="toolbar" aria-label="Ausgewählte Titel">
        <strong>{chosen.length} Titel ausgewählt</strong>
        <button className="secondary" onClick={() => player.playTracks(chosenTracks, 0, { shuffle: false, from })}>
          <Icon name="play" size={14} /> Abspielen
        </button>
        <button className="secondary" onClick={() => player.playNext(chosenTracks)}>Als Nächstes</button>
        <button className="secondary" onClick={() => player.addToQueue(chosenTracks)}>Ans Ende</button>
        {forPlaylist.length > 0 && (
          <button className="secondary" onClick={() => addToPlaylist(forPlaylist.map((item) => ({ id: item.Id, name: item.Name })))}>
            Zur Playlist …
          </button>
        )}
        <button className="secondary" onClick={() => chosenTracks.forEach((track) => player.toggleFavorite(track, true))}>
          <Icon name="heart" size={14} /> Zu den Favoriten
        </button>
        <button className="icon-btn" onClick={clear} aria-label="Auswahl aufheben" title="Auswahl aufheben (Esc)">
          <Icon name="close" size={16} />
        </button>
      </div>
    )}
    </>
  );
}
