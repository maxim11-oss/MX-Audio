// Deine Bibliothek (Seitenleiste und Handy) und die Playlist-Ansicht
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DOWNLOADS_FROM, FAVORITES_FROM, fromEntry, fromPlaylist } from '../../playsFrom.js';
import { isNative, jf } from '../../api.js';
import { storeText } from '../../player/storage.js';
import { afterFirstScreenDelay, firstScreenReached } from '../../startGate.js';
import { Icon } from '../../icons.jsx';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { plural } from '../../format.js';
import { compareNames } from '../../sortName.js';
import { tap } from '../../haptics.js';
import { notice } from '../../toast.js';
import { FolderArt, PlaylistArt } from '../../playlistArt.jsx';
import { ListMotion } from './ListMotion.jsx';
import { touchWide } from '../../tablet.js';
import { isPinned, isSpecialPin, pinOrder, setPinOrder, usePins } from '../../pins.js';
import { useLibrary } from '../../library.js';
import { folderOf } from '../../libraryFolders.js';
import { localAvailable, useLocalMusic } from '../../localMusic.js';
import { oneVersion } from '../../sameSong.js';
import { downloadSet, offlineAvailable, removeSet, setKey, usage, useOffline } from '../../offline.js';
import { tracksOf } from '../../tracksOf.js';
import { drawPieces, useRowWindow } from '../../useRowWindow.jsx';
import { useLive } from './PlayButtons.jsx';
import { FAVORITES_ENTRY, FAVORITES_DOWNLOAD } from './FavoritesDetail.jsx';
import { LibRow, initialOf, AlphaRail, NO_ROWS, SIDE_VIEWS, LIB_SORTS, LIB_FILTERS, LIB_EMPTY, LibraryBar, usePinDrag } from './LibraryParts.jsx';
import { imageOf, Status, PLAYED, ALBUM_LAYOUTS, remembered } from './shared.jsx';
import { useLoad, usePlaylistsVersion, peekAll } from './loading.jsx';
import { LOCAL_FROM } from './LocalDownloads.jsx';
import { newPlaylist } from './PlaylistDialogs.jsx';
import { openImport } from './lazy.js';

const countText = (n) => plural(n, 'Playlist', 'Playlists');

// Deine Bibliothek wie bei Spotify, am Handy als Seite und am PC links in der Seitenleiste (side):
// Favoriten und Heruntergeladen, dann Angeheftetes in eigener Reihenfolge, dann der Rest sortiert. Ohne Chip
// stehen Playlists und zuletzt gehörte Alben gemischt da; mit Chip nur Playlists, alle Alben oder alle Künstler.
// filter kommt am Handy von den Chips über der Seite, am PC wählt die Seitenleiste selbst.
// compact: Handy (die Lupe steht oben im Kopf, „Zuletzt“ kurz)
export function YourLibrary({ open, filter: outerFilter, side = false, current, compact = !side }) {
  const pins = usePins();
  const player = usePlayerActions();
  // Nur was die Markierung "läuft gerade" braucht; alles andere am Player lässt die Liste in Ruhe
  const live = useLive();
  const { index: offline } = useOffline();
  const { local } = useLocalMusic();
  // Vollständig auf dem Handy: alle Titel der Sammlung liegen im Speicher
  const savedOf = (entry) => {
    const set = !side && offlineAvailable && offline.sets[setKey(entry.type, entry.id)];
    return Boolean(set && set.ids.length && set.ids.every((id) => offline.tracks[id]));
  };
  // Aus dem Menü einer Zeile (lange drücken): ganz abspielen oder hinter den laufenden Titel stellen.
  // Beide Funktionen bleiben dieselben, damit die gemerkten Zeilen nicht ihretwegen neu zeichnen.
  const playEntry = useCallback(
    async (entry, mode) => {
      try {
        const tracks = (await tracksOf(entry)).map(toTrack);
        if (!tracks.length) return notice('Hier ist nichts zum Abspielen.');
        tap();
        if (mode === 'next') {
          player.playNext(tracks);
          notice(tracks.length === 1 ? 'Als Nächstes eingereiht' : `${tracks.length} Titel als Nächstes eingereiht`);
        } else player.playTracks(tracks, 0, { shuffle: mode === 'shuffle', from: fromEntry(entry) });
      } catch {
        notice('Das hat nicht geklappt.');
      }
      return undefined;
    },
    [player]
  );
  const downloadEntry = useCallback((entry, saved) => {
    tap();
    const id = entry.type === 'favorites' ? null : entry.id;
    if (saved) removeSet(entry.type, id).then(() => notice('Download entfernt'));
    else {
      notice('Wird heruntergeladen');
      downloadSet(entry.type === 'favorites' ? FAVORITES_DOWNLOAD : { type: entry.type, id, name: entry.name, imageId: entry.imageId || null, sub: entry.sub }).catch(() => notice('Das Herunterladen hat nicht geklappt.'));
    }
  }, []);
  const rowExtras = (entry) => ({ live: live(fromEntry(entry)), saved: savedOf(entry), onPlay: playEntry, onDownload: !side && offlineAvailable ? downloadEntry : undefined });
  // Reihenfolge aller Angehefteten (auch was der Chip ausblendet), wie gezogen; Favoriten und Heruntergeladen ohne
  // eigenen Platz stehen vorn
  const orderIds = pinOrder(pins);
  // Gezogen: an die Stelle der Kachel, deren Platz sie eingenommen hat
  const holdMotion = useRef(false);
  const drag = usePinDrag((from, to) => {
    const ids = [...orderIds];
    const at = ids.indexOf(to);
    if (ids.indexOf(from) === -1 || at === -1) return;
    ids.splice(ids.indexOf(from), 1);
    ids.splice(at, 0, from);
    setPinOrder(ids);
  }, holdMotion);
  const [ownFilter, setOwnFilter] = useState(() => (side ? remembered('musikapp.sideFilter', [['all'], ...LIB_FILTERS], 'all') : 'all'));
  useEffect(() => {
    if (side) storeText('musikapp.sideFilter', ownFilter);
  }, [side, ownFilter]);
  const filter = side ? ownFilter : outerFilter || 'all';
  const [sort, setSort] = useState(() => remembered('musikapp.libSort', LIB_SORTS, 'recent'));
  useEffect(() => storeText('musikapp.libSort', sort), [sort]);
  const [layout, setLayout] = useState(() => remembered('musikapp.libLayout', ALBUM_LAYOUTS, 'list'));
  useEffect(() => storeText('musikapp.libLayout', layout), [layout]);
  // Ansicht der Bibliothek links am PC: kompakt, Liste oder Raster (nicht am Touch-Tablet und in der App)
  const switchable = side && !(isNative || touchWide());
  const [view, setView] = useState(() => remembered('musikapp.sideView', SIDE_VIEWS, 'list'));
  useEffect(() => storeText('musikapp.sideView', view), [view]);
  const shape = switchable ? view : 'list';
  const bare = shape === 'compact';
  const [query, setQuery] = useState('');
  const version = usePlaylistsVersion();
  // Die Bibliothek enthält nur, was hinzugefügt wurde (library.js). Playlists kommen aus der Liste aller Playlists;
  // Namen und Cover der Alben und Künstler holt ein eigener Abruf je Kennung, einmal und nur für Neues. So bleibt die
  // Liste beim Hinzufügen und Entfernen stehen, statt neu zu laden.
  const library = useLibrary();
  // Geöffneter Playlist-Ordner (libraryFolders.js); gibt es ihn nicht mehr, gilt wieder die ganze Bibliothek
  const [folderOpen, setFolderOpen] = useState(null);
  const openFolder = folderOpen && library.some((e) => e.type === 'folder' && e.id === folderOpen) ? folderOpen : null;
  // Zurück-Taste des Handys (native/android.js): schließt den offenen Ordner, aber nur, wenn er gerade zu sehen ist
  const folderHead = useRef(null);
  useEffect(() => {
    if (!openFolder) return undefined;
    const onBack = (e) => {
      if (!folderHead.current?.getClientRects().length) return;
      e.preventDefault();
      setFolderOpen(null);
    };
    window.addEventListener('app:close-panel', onBack);
    return () => window.removeEventListener('app:close-panel', onBack);
  }, [openFolder]);
  // Ein Ordner beginnt oben, die Bibliothek steht danach wieder an ihrer alten Stelle
  const folderEnd = useRef(null);
  const folderFrom = useRef(0);
  const openFolderAt = (id) => {
    folderFrom.current = folderEnd.current?.closest('.side-lib, .page-wrap')?.scrollTop || 0;
    setFolderOpen(id);
  };
  const shownFolder = useRef(openFolder);
  useLayoutEffect(() => {
    if (shownFolder.current === openFolder) return;
    shownFolder.current = openFolder;
    const box = folderEnd.current?.closest('.side-lib, .page-wrap');
    if (box) box.scrollTop = openFolder ? 0 : folderFrom.current;
  }, [openFolder]);
  const [details, setDetails] = useState(() => new Map()); // Kennung -> Jellyfin-Eintrag (null: gibt es nicht mehr)
  const missing = library.filter((e) => e.type !== 'playlist' && e.type !== 'folder' && !details.has(e.id)).map((e) => e.id);
  const missingKey = missing.join(',');
  useEffect(() => {
    if (!missing.length) return undefined;
    let alive = true;
    const chunks = [];
    for (let i = 0; i < missing.length; i += 60) chunks.push(missing.slice(i, i + 60));
    Promise.all(chunks.map((ids) => jf('Items', { ids: ids.join(','), fields: 'DateCreated' })))
      .then((parts) => {
        if (!alive) return;
        setDetails((now) => {
          const next = new Map(now);
          for (const part of parts) for (const item of part.Items || []) next.set(item.Id, item);
          for (const id of missing) if (!next.has(id)) next.set(id, null);
          return next;
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);
  const queries = [
    ['Items', { includeItemTypes: 'Playlist', recursive: true, fields: 'ChildCount,DateCreated' }],
    ['Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 500 }],
    // Dieselbe Abfrage wie die Favoritenseite (offline.js): Der Zähler zählt jeden Song nur einmal (sameSong.js)
    ['Items', { includeItemTypes: 'Audio', recursive: true, isFavorite: true, sortBy: 'SortName', limit: 2000 }],
  ];
  const { data, error } = useLoad(
    async () => {
      // Steht schon ein gespeicherter Stand da, wartet das große Auffrischen (500 gespielte Titel, 2000 Favoriten) auf den ersten Bildschirm
      if (!firstScreenReached() && (await peekAll(queries)) !== undefined) await afterFirstScreenDelay(300);
      return Promise.all(queries.map(([path, params]) => jf(path, params)));
    },
    [],
    () => peekAll(queries),
    version
  );
  const chips = side && (
    <div className="tabs shelf side-chips" role="group" aria-label="Bibliothek filtern">
      {filter !== 'all' && (
        <button className="shelf-clear" onClick={() => setOwnFilter('all')} aria-label="Auswahl aufheben">
          <Icon name="close" size={14} />
        </button>
      )}
      {LIB_FILTERS.map(([id, label]) => (
        <button key={id} aria-pressed={filter === id} onClick={() => setOwnFilter(filter === id ? 'all' : id)}>
          {label}
        </button>
      ))}
    </div>
  );
  // Die sortierte Liste entsteht nur neu, wenn Daten, Chip oder Sortierung wechseln, nicht bei jedem Zeichnen.
  // So bleiben die Einträge dieselben Objekte, und die gemerkten Zeilen erkennen, dass sich nichts geändert hat.
  const ready = Boolean(data && data.length === queries.length);
  const entries = useMemo(() => {
    if (!ready) return null;
    const [lists, played] = data;
    // Wann zuletzt gehört: je Album und je Künstler der jüngste gespielte Titel
    const albumPlayed = new Map();
    const artistPlayed = new Map();
    for (const t of played.Items) {
      const date = t.UserData?.LastPlayedDate || '';
      if (t.AlbumId && !albumPlayed.has(t.AlbumId)) albumPlayed.set(t.AlbumId, { date, item: t });
      const artist = t.AlbumArtist || t.Artists?.[0];
      if (artist && !artistPlayed.has(artist)) artistPlayed.set(artist, date);
    }
    // "Zuletzt hinzugefügt" zählt das Datum, an dem der Eintrag in die Bibliothek kam (nicht das in Jellyfin)
    const addedMap = new Map(library.map((e) => [e.id, e.addedAt]));
    const addedAt = (id) => (addedMap.get(id) ? new Date(addedMap.get(id)).toISOString() : '');
    const playlistById = new Map(lists.Items.map((list) => [list.Id, list]));
    const playlistEntry = (list) => ({
      type: 'playlist',
      id: list.Id,
      name: list.Name,
      imageId: imageOf(list),
      sub: `Playlist · ${list.ChildCount ?? 0} Titel`,
      played: list.UserData?.LastPlayedDate || '',
      added: addedAt(list.Id),
      creator: '',
    });
    const albumEntry = (album) => ({
      type: 'album',
      id: album.Id,
      name: album.Name,
      sortName: album.SortName,
      imageId: imageOf(album),
      sub: ['Album', album.AlbumArtist].filter(Boolean).join(' · '),
      played: albumPlayed.get(album.Id)?.date || '',
      added: addedAt(album.Id),
      creator: album.AlbumArtist || '',
    });
    const artistEntry = (artist) => ({
      type: 'artist',
      id: artist.Id,
      name: artist.Name,
      sortName: artist.SortName,
      imageId: artist.ImageTags?.Primary ? artist.Id : null,
      sub: 'Künstler',
      played: artistPlayed.get(artist.Name) || '',
      added: addedAt(artist.Id),
      creator: artist.Name,
    });
    // Was in den Ordnern liegt (nur Playlists, die es bei Jellyfin noch gibt): für Anzahl, Bild und Sortierung. Ein
    // Ordner gilt als zuletzt gespielt, wenn eine seiner Playlists es war; sonst stünde er immer ganz unten.
    const inFolders = new Map();
    for (const item of library) {
      const folder = folderOf(library, item);
      const list = folder && playlistById.get(item.id);
      if (list) inFolders.set(folder, [...(inFolders.get(folder) || []), list]);
    }
    // Nur was in der Bibliothek steht; was es bei Jellyfin nicht mehr gibt, fällt weg. In einem geöffneten Ordner nur
    // seine Playlists; sonst stehen Playlists aus Ordnern nicht oben (inFolder), werden aber bei der Suche gefunden.
    const entries = [];
    for (const item of library) {
      const kind = item.type === 'folder' ? 'playlists' : `${item.type}s`;
      if (filter !== 'all' && kind !== filter) continue;
      if (item.type === 'folder') {
        if (openFolder) continue;
        const inside = inFolders.get(item.id) || [];
        const latest = inside.reduce((max, list) => ((list.UserData?.LastPlayedDate || '') > max ? list.UserData.LastPlayedDate : max), '');
        entries.push({ type: 'folder', id: item.id, name: item.name, sub: `Ordner · ${countText(inside.length)}`, lists: inside.slice(0, 4).map((list) => ({ id: list.Id, imageId: imageOf(list) })), played: latest, added: addedAt(item.id), creator: '' });
      } else if (item.type === 'playlist') {
        const list = playlistById.get(item.id);
        const folder = folderOf(library, item);
        if (openFolder && folder !== openFolder) continue;
        if (list) entries.push({ ...playlistEntry(list), inFolder: Boolean(folder) && !openFolder });
      } else {
        if (openFolder) continue;
        const found = details.get(item.id);
        if (found) entries.push(item.type === 'album' ? albumEntry(found) : artistEntry(found));
      }
    }
    // Zuletzt gespielt: Was nie lief, steht nach dem Datum des Hinzufügens dahinter
    const when = (entry, key) => entry[key] || (key === 'played' ? '' : entry.added) || '';
    const newest = (key) => (a, b) => {
      const [x, y] = [when(a, key), when(b, key)];
      return y > x ? 1 : y < x ? -1 : (b.added || '').localeCompare(a.added || '');
    };
    const byName = compareNames;
    entries.sort(sort === 'name' ? byName : sort === 'creator' ? (a, b) => compareNames(a.creator || a.name, b.creator || b.name) || byName(a, b) : newest(sort === 'added' ? 'added' : 'played'));
    return entries;
  }, [ready, data, filter, sort, library, details, openFolder]);
  // Einmal je Antwort: Die Liste zeichnet beim Scrollen neu, und der Vergleich geht über alle Favoriten
  const favoriteCount = useMemo(() => oneVersion(data?.[2]?.Items).length, [data]);
  const q = query.trim().toLowerCase();
  // Was nicht angeheftet ist und zur Suche passt, dazu die Anfangsbuchstaben für die Leiste am Rand
  const listed = useMemo(() => {
    if (!entries) return null;
    // Im geöffneten Ordner stehen auch seine angehefteten Playlists in der Liste (die Angehefteten oben fehlen dort)
    const rest = entries.filter((e) => (openFolder || !isPinned(pins, e.id)) && (q ? `${e.name} ${e.sub}`.toLowerCase().includes(q) : !e.inFolder));
    const railOn = !side && sort === 'name' && !q && rest.length > 30;
    const initials = new Map();
    if (railOn) rest.forEach((entry, i) => initials.has(initialOf(entry)) || initials.set(initialOf(entry), i));
    return { rest, railOn, initials, letters: [...initials.keys()] };
  }, [entries, pins, q, side, sort, openFolder]);
  // Untereinander stehen nur die Zeilen im und um das Bild im Dokument (useRowWindow.jsx), im Raster ebenso nur die Kacheln
  const all = listed?.rest || NO_ROWS;
  const inRows = side ? shape !== 'grid' : layout !== 'grid';
  const { list, long, style, pieces, reveal } = useRowWindow({ total: all.length, kind: `library ${side ? shape : layout}`, scroller: side ? '.side-lib' : '.page-wrap', grid: !inRows, first: true });
  // "Heruntergeladen" bleibt immer erreichbar, auch wenn die Liste offline nicht lädt
  const downloads = offlineAvailable && (filter === 'all' || filter === 'playlists') && (!query.trim() || 'heruntergeladen'.includes(query.trim().toLowerCase())) && (
    <LibRow
      entry={{ name: 'Heruntergeladen', sub: `${usage().count} Titel` }}
      pinned
      current={current === 'downloads'}
      bare={bare}
      live={live(DOWNLOADS_FROM)}
      onClick={() => open({ type: 'downloads' })}
      art={
        <span className="liked-art dl-art">
          <Icon name="downloaded" size={26} />
        </span>
      }
    />
  );
  // "Lokale Musik" (nur am PC, sobald ein Ordner gewählt ist): unter den Angehefteten, ohne eigenen Platz zum Ziehen
  const localCount = local?.tracks?.length || 0;
  const localRow = localAvailable && local?.folders?.length > 0 && (filter === 'all' || filter === 'playlists') && (!q || 'lokale musik'.includes(q)) && (
    <LibRow
      entry={{ name: 'Lokale Musik', sub: local.scanning && !localCount ? 'Wird eingelesen …' : `${localCount} Titel auf diesem PC` }}
      current={current === 'local'}
      bare={bare}
      live={live(LOCAL_FROM)}
      onClick={() => open({ type: 'local' })}
      art={
        <span className="liked-art dl-art">
          <Icon name="computer" size={side ? 18 : 26} />
        </span>
      }
    />
  );
  if (!ready) {
    return (
      <>
        {chips}
        {(downloads || localRow) && <div className={side ? `grid rows side-lib view-${shape}` : 'grid rows'}>{downloads}{localRow}</div>}
        <Status error={error} />
      </>
    );
  }
  const hit = (entry) => !q || `${entry.name} ${entry.sub}`.toLowerCase().includes(q);
  const typeFits = (pin) => !isSpecialPin(pin.id) && (filter === 'all' || `${pin.type}s` === filter);
  const showFavorites = favoriteCount > 0 && (filter === 'all' || filter === 'playlists') && hit({ name: 'Favoriten', sub: 'Playlist' });
  // Favoriten und Heruntergeladen stehen bei den angehefteten Kacheln und lassen sich wie sie verschieben
  const specials = {
    favorites: showFavorites && { entry: { ...FAVORITES_ENTRY, sub: `Playlist · ${favoriteCount} Titel` }, art: <span className="liked-art"><Icon name="heart-full" size={side ? 18 : 26} /></span> },
    downloads: downloads && { special: downloads },
  };
  const pinnedShown = openFolder ? [] : orderIds
    .map((id) => (isSpecialPin(id) ? (specials[id] ? { id, special: specials[id] } : null) : (() => {
      const pin = pins.find((p) => p.id === id);
      if (!pin || !typeFits(pin)) return null;
      const entry = entries.find((e) => e.id === id) || pin;
      return hit(entry) ? { id, entry } : null;
    })()))
    .filter(Boolean);
  const { rest, railOn, initials, letters } = listed;
  const listClass = side ? `grid rows side-lib view-${shape}` : layout === 'grid' ? 'grid' : 'grid rows';
  // Doppelte Anzeigegröße (api.js, pixels): Eine Zeile am Handy zeigt 64 Punkte, das Raster gut 110
  const rowCover = side ? (shape === 'grid' ? 200 : 96) : layout === 'grid' ? 240 : 128;
  const restRow = (entry, i) =>
    entry.type === 'folder' ? (
      <LibRow key={`folder-${entry.id}`} row={i} entry={entry} open={open} onClick={() => openFolderAt(entry.id)} coverSize={rowCover} bare={bare} />
    ) : (
      <LibRow
        key={`${entry.type}-${entry.id}`}
        row={i}
        entry={entry}
        open={open}
        current={current === entry.id}
        coverSize={rowCover}
        bare={bare}
        {...rowExtras(entry)}
      />
    );
  return (
    <>
      {chips}
      <LibraryBar compact={compact} sort={sort} onSort={setSort} layout={layout} onLayout={side ? null : setLayout} query={query} onQuery={setQuery} view={view} onView={switchable ? setView : null} />
      {openFolder && (
        <div className="lib-folder-head" ref={folderHead}>
          <button className="icon-btn" onClick={() => setFolderOpen(null)} aria-label="Zurück zur Bibliothek" title="Zurück zur Bibliothek">
            <Icon name="back" size={20} />
          </button>
          <FolderArt lists={entries.slice(0, 4)} />
          <div>
            <h3>{library.find((e) => e.id === openFolder)?.name}</h3>
            <p>Ordner · {countText(entries.length)}</p>
          </div>
        </div>
      )}
      <ListMotion list={list} style={style} k={`${filter}|${sort}|${shape}|${side ? '' : layout}|${openFolder}|${q}|${orderIds.join()}`} hold={holdMotion} className={listClass + long + (drag.dragging ? ' reordering' : '')}>
        {pinnedShown.map(({ id, special, entry }) => {
          if (special?.special) return <div key={id} {...drag.props(id)} className={['lib-pin', drag.props(id).className].filter(Boolean).join(' ')}>{special.special}</div>;
          if (special) return <LibRow key={id} entry={special.entry} open={open} {...rowExtras(special.entry)} pinned current={current === id} art={special.art} drag={drag.props(id)} bare={bare} />;
          return <LibRow key={`${entry.type}-${id}`} entry={entry} open={open} pinned current={current === id} coverSize={rowCover} drag={drag.props(id)} bare={bare} {...rowExtras(entry)} />;
        })}
        {!openFolder && localRow}
        {drawPieces(pieces, (i) => restRow(all[i], i), 'div')}
      </ListMotion>
      {railOn && letters.length > 4 && <AlphaRail letters={letters} find={(letter) => reveal(initials.get(letter))} />}
      {q && !pinnedShown.length && !rest.length && <p className="widget-note">In deiner Bibliothek gibt es nichts zu „{query.trim()}“.</p>}
      {/* Leerzustand wie bei Spotify; solange Alben und Künstler noch laden (missing), wäre er falsch */}
      {openFolder && !q && !rest.length && <p className="widget-note lib-empty">Hier liegt noch keine Playlist. {side ? 'Klick eine Playlist mit rechts an' : 'Halte eine Playlist gedrückt'} und wähle „In Ordner verschieben …“.</p>}
      {!openFolder && !q && !rest.length && !missing.length && !pinnedShown.some((p) => !p.special) && <p className="widget-note lib-empty">{LIB_EMPTY[filter]}</p>}
      <span ref={folderEnd} hidden />
    </>
  );
}

// Alle Playlists am PC; am Handy und Touch-Tablet zeigt YourLibrary die Bibliothek (Music.jsx, ownLibrary)
export function Playlists({ open }) {
  const version = usePlaylistsVersion();
  const live = useLive();
  const { data, error } = useLoad(
    () => jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName' }),
    [],
    undefined,
    version
  );
  // Neu laden (gebündelt, ohne Leerzustand), wenn anderswo eine Playlist entstanden ist oder Titel dazukamen: usePlaylistsVersion

  if (!data) return <Status error={error} />;
  return (
    <>
      <div className="playlist-new pm-new-row">
        <button className="secondary" onClick={() => newPlaylist()}>
          <Icon name="plus" size={16} /> Neue Playlist
        </button>
        <button type="button" className="ghost" onClick={openImport}>
          Aus Spotify oder CSV importieren
        </button>
      </div>
      {data.Items.length === 0 ? (
        <Status empty="Noch keine Playlists. Leg oben eine an, importiere eine oder nimm im Menü eines Titels „Zur Playlist hinzufügen“." />
      ) : (
        <div className="grid">
          <button className="card" onClick={() => open(FAVORITES_ENTRY)}>
            <span className="liked-art"><Icon name="heart-full" size={56} /></span>
            <strong className={live(FAVORITES_FROM) ? 'lib-live' : undefined}>Favoriten</strong>
          </button>
          {data.Items.map((list) => (
            <button key={list.Id} className="card" onClick={(e) => open({ type: 'playlist', id: list.Id, name: list.Name, imageId: imageOf(list) }, e.currentTarget.querySelector('.cover'))}>
              <PlaylistArt id={list.Id} imageId={imageOf(list)} size={360} />
              <strong className={live(fromPlaylist(list.Id, list.Name)) ? 'lib-live' : undefined}>{list.Name}</strong>
              {list.ChildCount != null && <small>{list.ChildCount} Titel</small>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
