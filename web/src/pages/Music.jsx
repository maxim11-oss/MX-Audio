import { refreshDevices, steer, useSteered } from '../devices.js';
import { Suspense, lazy, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DOWNLOADS_FROM, FAVORITES_FROM, fromAlbum, fromArtist, fromEntry, fromPlaylist, playsFrom } from '../playsFrom.js';
import { api, cover, isNative, jf, jfRemembered } from '../api.js';
import { knownWanted, mayEdit, noteAccess, peekPlaylistInfo,peekPlaylistInfoSync, peekPlaylistSync, playlistInfo, scheduleWarmPlaylists, steadyWanted } from '../warmPlaylists.js';
import { clock } from '../format.js';
import { Icon } from '../icons.jsx';
import { Cover } from '../Cover.jsx';
import { MixArt } from '../MixArt.jsx';
import Menu, { cancelContextMenu, openContextMenu } from '../Menu.jsx';
import Dialog from '../Dialog.jsx';
import Deferred from '../Deferred.jsx';
import '../profile-settings.css';
import { FriendActivity } from '../FriendActivity.jsx';
import WeekReminder from '../WeekReminder.jsx';
import PhoneMenu, { ProfileButton } from './PhoneMenu.jsx';
import { matcher } from '../importLib.js';
import { useNarrow } from '../narrow.js';
import ShareSheet, { ShareItem } from '../ShareSheet.jsx';
import { startSocial, useSocialAvailable, useUnread, wantOwnProfile } from '../social.js';
import { GenreTiles, QuickTiles, Shelf, groupGenres } from '../HomeShelf.jsx';
import ErrorBoundary from '../ErrorBoundary.jsx';
import { toTrack, usePlayerActions, usePlayerValue } from '../player.jsx';
import { TrackContextMenu, TrackMenuItems } from '../TrackMenu.jsx';
import { openInMusic, takeMusicView } from '../musicNav.js';
import { useHeardPlays } from '../heardPlays.js';
import ArtistLinks, { openArtist } from '../ArtistLinks.jsx';
import { AddToPlaylistHost, openAddToPlaylist } from '../AddToPlaylist.jsx';
import { UploadHost, openUpload, useMayUpload } from '../Upload.jsx';
import { artistParts, artistsOf, singleArtists } from '../artistNames.js';
import { morph } from '../morph.js';
import { slideOut, swipe } from '../swipe.js';
import { tap } from '../haptics.js';
import { notice, noticeAction } from '../toast.js';
import { ListArt, PlaylistArt, artOf, playlistEntries, playlistsChanged, recentPlaylists, rememberPlaylists } from '../playlistArt.jsx';
import { useTint, warmTint } from '../tint.js';
import { touchWide, useTablet } from '../tablet.js';
import { AccountMenu, ViewMenu, useWindowFrame } from '../TitleBar.jsx';
import '../tablet-nav.css';
import SideGrip from '../SideGrip.jsx';
import '../card-menu.css';
import { isPinned, isSpecialPin, movePin, pinOrder, setPinOrder, togglePin, usePins } from '../pins.js';
import { addToLibrary, inLibrary, toggleLibrary, useLibrary } from '../library.js';
import { localAvailable, localItems, refreshLocal, useLocalMusic } from '../localMusic.js';
import { ZoomableCover } from '../CoverZoom.jsx';
import { CreditsHost } from '../credits.jsx';
import { DnaPairPane, DnaPersonPane, DnaSongPane } from '../dna.jsx';
import { ColumnGrip, ColumnMenu, TrackViewMenu, useTrackView } from '../trackView.jsx';
import { oneVersion } from '../sameSong.js';
import { downloadSet, loadAlbum, loadFavorites, loadPlaylist, isDownloaded, offlineAvailable, peekAlbum, peekFavorites, peekPlaylist, removeSet, setKey, setState, sizeText, usage, useOffline } from '../offline.js';

// Das Cover im Kopf einer geöffneten Seite: Ziel und Start des mitwandernden Bildes (siehe morph.js)
const HEAD_COVER = '.detail > .cover';

// Playlists der Bibliothek im Leerlauf vorladen (einmal pro Start, frühestens nach ein paar Sekunden)
scheduleWarmPlaylists();

const PAGE = 60;
const TRACK_SORT = 'ParentIndexNumber,IndexNumber,SortName';
const imageOf = (item) => (item.ImageTags?.Primary ? item.Id : null);

// peek (wahlweise): liefert sofort den zuletzt gespeicherten Stand (api.js). Dann steht die Seite gleich, und der
// frische Stand ersetzt ihn, sobald er da ist; scheitert das Laden, bleibt der gespeicherte stehen.
// soft: zählt stilles Neuladen hoch (etwa nach app:playlists-changed). Die bisherigen Daten bleiben dabei stehen,
// bis die neuen da sind (kein Skelett, kein Leerzustand); ändern sich dagegen deps, beginnt die Ansicht von vorn.
// peekSync (wahlweise): wie peek, aber ohne zu warten. Liefert er etwas, steht es schon im ersten Zeichnen (kein Skelett).
function useLoad(loader, deps, peek, soft = 0, peekSync) {
  const seed = useRef(undefined);
  const [state, setState] = useState(() => {
    const cached = peekSync?.();
    seed.current = cached;
    return { data: cached === undefined ? null : cached, error: null };
  });
  const [attempt, setAttempt] = useState(0);
  const hard = useRef(null);
  useEffect(() => {
    let alive = true;
    let fresh = false;
    const key = JSON.stringify(deps);
    const keep = hard.current === key;
    hard.current = key;
    if (!keep) {
      // Der erste Stand kam schon beim Anlegen des Zustands (peekSync): nichts zurücksetzen
      const seeded = seed.current;
      seed.current = undefined;
      const quick = seeded !== undefined ? seeded : peekSync?.();
      if (seeded === undefined) setState({ data: quick === undefined ? null : quick, error: null });
      if (quick === undefined) {
        peek?.()
          .then((cached) => alive && !fresh && cached !== undefined && setState({ data: cached, error: null }))
          .catch(() => {});
      }
    }
    loader()
      .then((data) => {
        fresh = true;
        if (alive) setState({ data, error: null });
      })
      .catch((err) => {
        fresh = true;
        if (alive) setState((now) => (now.data ? now : { data: null, error: err.message }));
      });
    return () => {
      alive = false;
    };
  }, [...deps, attempt, soft]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Erneut versuchen" unter einer Fehlermeldung lädt alles neu, was gerade gescheitert ist
  const failed = Boolean(state.error);
  useEffect(() => {
    if (!failed) return undefined;
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener(RETRY, retry);
    return () => window.removeEventListener(RETRY, retry);
  }, [failed]);
  return state;
}
const RETRY = 'app:retry';
// Zählt hoch, wenn sich Playlists geändert haben, gebündelt: mehrere Ereignisse kurz hintereinander ergeben einen
// Lauf. onEvent sieht jedes Ereignis sofort und liefert false, wenn es diese Ansicht nicht betrifft.
function usePlaylistsVersion(onEvent, delay = 300) {
  const [version, setVersion] = useState(0);
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    let timer = 0;
    const changed = (e) => {
      if (handler.current && handler.current(e) === false) return;
      clearTimeout(timer);
      timer = setTimeout(() => setVersion((v) => v + 1), delay);
    };
    window.addEventListener('app:playlists-changed', changed);
    return () => {
      window.removeEventListener('app:playlists-changed', changed);
      clearTimeout(timer);
    };
  }, [delay]);
  return version;
}
// Zählt hoch, wenn eine Ansicht wieder in den Blick kommt (erneut geöffnet, Fenster oder App wieder vorn), damit
// sie holt, was inzwischen auf einem anderen Gerät dazukam. Den ersten Aufbau lädt die Ansicht ohnehin selbst.
function useReturns(active) {
  const [count, setCount] = useState(0);
  const seen = useRef(false);
  useEffect(() => {
    if (!active) return undefined;
    const again = () => {
      if (document.visibilityState === 'visible') setCount((n) => n + 1);
    };
    if (seen.current) again();
    seen.current = true;
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [active]);
  return count;
}
// Eine Jellyfin-Abfrage für eine Ansicht: zuerst der gespeicherte Stand, dann der frische
function useJf(path, params, deps = []) {
  return useLoad(() => jf(path, params), deps, () => jfRemembered(path, params));
}
// Gespeicherter Stand mehrerer Jellyfin-Abfragen, nur wenn alle da sind
const peekAll = (queries) => Promise.all(queries.map(([path, params]) => jfRemembered(path, params))).then((parts) => (parts.every((part) => part !== undefined) ? parts : undefined));

// Lange Listen wachsen beim Scrollen stückweise, statt tausend Einträge auf einmal aufzubauen. Der erste Schwung
// ist klein: So steht eine geöffnete Seite sofort, und die Animation beim Öffnen läuft nicht in einen
// blockierten Hauptthread hinein.
const FIRST = 40;
const CHUNK = 100;
function useChunked(items) {
  const [count, setCount] = useState(FIRST);
  const sentinel = useRef(null);
  const total = items.length;
  useEffect(() => setCount(FIRST), [total]);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || count >= total) return undefined;
    const observer = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setCount((c) => Math.min(c + CHUNK, total)),
      { rootMargin: '800px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [count, total]);
  return { shown: count >= total ? items : items.slice(0, count), more: count < total ? <div ref={sentinel} className="list-more" /> : null };
}

// Ladehinweis, Leertext oder Fehler. Ein Fehler sagt, was los ist, und bietet den nächsten Versuch an.
function Status({ error, empty, shape = 'rows' }) {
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

function Connect({ server: suggested, onConnected }) {
  const [server, setServer] = useState(suggested || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState([]);

  // Jellyfin-Server im Heimnetz suchen; ein einzelner Fund füllt das leere Feld gleich aus
  useEffect(() => {
    let alive = true;
    api('/music/discover')
      .then((data) => {
        if (!alive) return;
        setFound(data.servers);
        if (data.servers.length === 1) setServer((current) => current || data.servers[0].address);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/music/connect', { method: 'POST', body: { server, username, password } });
      onConnected();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <form className="connect" onSubmit={submit}>
        <h1>
          Musik aus <em>Jellyfin</em>
        </h1>
        <p className="dim">
          Einmal mit deinem Jellyfin-Konto verbinden. Die App merkt sich nur den Zugangsschlüssel, den Jellyfin
          ausstellt, nicht das Passwort.
        </p>
        <label>
          Adresse des Jellyfin-Servers
          <input value={server} onChange={(e) => setServer(e.target.value)} placeholder="http://192.168.1.50:8096" inputMode="url" required />
        </label>
        {found.some((entry) => entry.address !== server) && (
          <div className="connect-found">
            <span className="dim">Im Heimnetz gefunden:</span>
            {found
              .filter((entry) => entry.address !== server)
              .map((entry) => (
                <button key={entry.address} type="button" className="secondary" onClick={() => setServer(entry.address)} title={entry.address}>
                  {entry.name}
                </button>
              ))}
          </div>
        )}
        <label>
          Jellyfin-Benutzername
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Jellyfin-Passwort
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          Verbinden
        </button>
      </form>
    </div>
  );
}

// Menü der Kachel (Rechtsklick, Menütaste, Shift+F10): dieselben Einträge wie bei LibRow. Die Einträge entstehen erst
// beim Öffnen (Menu.jsx), darum kostet das Abonnieren von Pins und Bibliothek hier nur das geöffnete Menü etwas.
function AlbumMenuItems({ album, host }) {
  const pins = usePins();
  const inside = inLibrary(useLibrary(), album.Id);
  const entry = { type: 'album', id: album.Id, name: album.Name, imageId: imageOf(album), sub: ['Album', album.AlbumArtist].filter(Boolean).join(' · ') };
  const pinned = isPinned(pins, album.Id);
  const artist = album.AlbumArtists?.[0];
  return (
    <>
      <button role="menuitem" onClick={() => host.current.play(album)}>Abspielen</button>
      <button role="menuitem" onClick={() => host.current.queue(album, 'next')}>Als Nächstes spielen</button>
      <button role="menuitem" onClick={() => host.current.queue(album, 'end')}>Zur Warteschlange hinzufügen</button>
      <button role="menuitem" onClick={() => notice(toggleLibrary(entry) ? 'Zur Bibliothek hinzugefügt' : 'Aus der Bibliothek entfernt')}>
        {inside ? 'Aus der Bibliothek entfernen' : 'Zur Bibliothek hinzufügen'}
      </button>
      <button role="menuitem" onClick={() => togglePin(entry)}>{pinned ? 'Lösen' : 'Anheften'}</button>
      {(artist?.Id || album.AlbumArtist) && (
        <button role="menuitem" onClick={() => openArtist(artist?.Id ? { id: artist.Id, name: artist.Name } : { name: album.AlbumArtist })}>
          Zum Künstler
        </button>
      )}
    </>
  );
}

// swipe: auf dem Handy eine Reihe zum Wischen statt eines Rasters (Startseite, "Mehr von …")
// rows: als Liste mit kleinem Cover (Bibliothek auf dem Handy, wenn so gewählt)
// Jede Karte ist für sich gemerkt: Wechselt der Titel oder wird pausiert, zeichnet sich nur die Karte neu, deren
// Anzeige sich ändert (state: 'busy' oder 'failed' beim Abspielknopf). Die Handler holt sie bei Bedarf aus host.
const AlbumCard = memo(function AlbumCard({ album, current, playing, state, host }) {
  return (
    <div
      className="card-wrap album-card"
      onContextMenu={(e) => {
        if (!openContextMenu(e, { atPointer: true })) e.preventDefault();
      }}
    >
      <button className="card" onClick={(e) => host.current.open({ type: 'album', id: album.Id, name: album.Name, imageId: imageOf(album) }, e.currentTarget.querySelector('.cover'))}>
        <span className="card-art">
          <Cover id={imageOf(album)} size={360} />
          {current && (
            <span className={playing ? 'eq card-eq' : 'eq card-eq still'} role="img" aria-label="läuft gerade">
              <i />
              <i />
              <i />
            </span>
          )}
        </span>
        <strong>{album.Name}</strong>
        <small>{[album.AlbumArtist, album.ProductionYear].filter(Boolean).join(' · ')}</small>
      </button>
      <button
        className={state ? `card-play ${state}` : 'card-play'}
        onClick={() => host.current.play(album)}
        disabled={state === 'busy'}
        aria-label={state === 'failed' ? `${album.Name}: Abspielen hat nicht geklappt, erneut versuchen` : `${album.Name} abspielen`}
      >
        <Icon name="play" size={18} />
      </button>
      <Menu label={`Mehr zu ${album.Name}`} className="icon-btn card-menu" head={{ imageId: imageOf(album), title: album.Name, subtitle: album.AlbumArtist }}>
        <AlbumMenuItems album={album} host={host} />
      </Menu>
    </div>
  );
});

function AlbumGrid({ albums, open, swipe, rows }) {
  // Nur was die Karten brauchen: Die Reihe zeichnet nicht bei jeder Änderung am Player neu
  const albumId = usePlayerValue((p) => p.track?.albumId);
  const playing = usePlayerValue((p) => p.playing);
  const { playTracks, playNext, addToQueue } = usePlayerActions();
  // Welcher Abspielknopf gerade arbeitet oder zuletzt gescheitert ist
  const [playState, setPlayState] = useState(null);
  const host = useRef(null);
  host.current = {
    open,
    play: async (album) => {
      setPlayState({ id: album.Id });
      try {
        const data = await jf('Items', { parentId: album.Id, includeItemTypes: 'Audio', sortBy: 'ParentIndexNumber,IndexNumber,SortName' });
        playTracks(data.Items.map(toTrack), 0, { from: fromAlbum(album.Id, album.Name) });
        setPlayState(null);
      } catch {
        // Ohne Antwort bleibt alles, wie es war; das Album lässt sich weiter öffnen
        setPlayState({ id: album.Id, failed: true });
      }
    },
    // Aus dem Menü: alle Titel hinter den laufenden stellen oder ans Ende der Warteschlange
    queue: async (album, where) => {
      try {
        const data = await jf('Items', { parentId: album.Id, includeItemTypes: 'Audio', sortBy: TRACK_SORT });
        const tracks = data.Items.map(toTrack);
        if (!tracks.length) return notice('Hier ist nichts zum Abspielen.');
        (where === 'next' ? playNext : addToQueue)(tracks);
        notice(where === 'next' ? 'Als Nächstes eingereiht' : 'Zur Warteschlange hinzugefügt');
      } catch {
        notice('Das hat nicht geklappt.');
      }
      return undefined;
    },
  };
  return (
    <div className={swipe ? 'grid swipe' : rows ? 'grid rows' : 'grid'}>
      {albums.map((album) => {
        const current = albumId === album.Id;
        const state = playState?.id === album.Id ? (playState.failed ? 'failed' : 'busy') : null;
        return <AlbumCard key={album.Id} album={album} current={current} playing={current && playing} state={state} host={host} />;
      })}
    </div>
  );
}

// Öffnet die Auswahl "Zur Playlist hinzufügen" für einen oder mehrere Titel
const addToPlaylist = (tracks) => window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: tracks }));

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

const TrackRow = memo(function TrackRow({ item, track, i, number, current, playing, favorite, downloaded, selected, bulk, queued, showAlbum, showPlays, count, removable, table, artistCol, albumCol = true, noCover, hideTime, host }) {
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
      >
        <span className="track-no mono" title="Abspielen">
          <span className="track-index">
            {current && playing ? <span className="eq" role="img" aria-label="läuft"><i /><i /><i /></span> : <span className="dd-num">{number}</span>}
            {/* PC-Tabelle: der pausierte, aktuelle Titel zeigt statt der Nummer die stehende Pegelanzeige */}
            {table && current && !playing && <span className="eq still dd-paused" role="img" aria-label="pausiert"><i /><i /><i /></span>}
          </span>
          <span className="track-go">
            <Icon name="play" size={14} />
          </span>
        </span>
        {showAlbum && !noCover && <Cover id={track.imageId} size={96} />}
        <span className="track-title">
          <strong>
            {/* Wie bei Spotify: Name spielt, Künstler und Album öffnen ihre Seite (nur mit der Maus) */}
            <RowLink onGo={() => host.current.play(item)}>{item.Name}</RowLink>
          </strong>
          <small>
            {/* Wie bei Spotify: der grüne Pfeil vor dem Künstler, wenn der Titel auf dem Handy liegt */}
            {downloaded && (
              <span className="track-dl" title="Heruntergeladen">
                <Icon name="downloaded" size={14} />
              </span>
            )}
            {artistCol ? null : (
              <>
                <ArtistLinks track={track} className="row-link" inRow />
                {showAlbum && item.Album && (
                  <span className={table ? 'dd-inline-album' : undefined}>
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
          <span className="track-album" title={item.Album}>
            {albumOf(item) ? <RowLink onGo={() => openInMusic(albumOf(item))}>{item.Album}</RowLink> : item.Album}
          </span>
        )}
        {showPlays && (
          <span className="track-plays mono" title={count == null ? undefined : `Auf diesem Server ${count}-mal gehört`}>
            {count == null ? '' : table ? count.toLocaleString('de-DE') : count}
            <span className="wide-only"> {count === 1 ? 'Wiedergabe' : 'Wiedergaben'}</span>
            <span className="narrow-only">×</span>
          </span>
        )}
        {!hideTime && <span className="mono dim">{clock(track.durationMs / 1000)}</span>}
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
        <Icon name={favorite ? 'heart-full' : 'heart'} size={18} />
      </button>
      <Menu label={`Mehr zu ${item.Name}`} head={{ imageId: track.imageId, title: item.Name, subtitle: track.artist }}>
        {/* Gehört die Zeile zu einer Auswahl aus mehreren Titeln, gilt das Menü für alle */}
        {bulk > 1 ? (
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
function TrackList({ items, numbered, showAlbum, showPlays: playsProp, plays, context, onRemove, from, table, view }) {
  // Album- und Playlistseite am PC: Ansicht, Spalten und Spaltenbreiten wie bei Spotify wählbar (trackView.jsx).
  // view: 'album' (oder true) bzw. 'playlist'. Ohne view bleibt alles wie bisher.
  const kind = view === 'playlist' ? 'playlist' : 'album';
  const columns = useTrackView(kind);
  const narrow = useNarrow();
  const own = Boolean(table && view && !narrow);
  const compact = own && columns.view !== 'list';
  const artistCol = Boolean(compact && columns.artist);
  // Playlists: Album als Spalte wählbar, in Kompakt ohne Cover
  const albumCol = own && kind === 'playlist' ? columns.album : true;
  const noCover = own && kind === 'playlist' && compact;
  const showPlays = own ? columns.plays : playsProp;
  const hideTime = own ? !columns.time : false;
  // Spalten der Reihe nach mit Breite; gezogene Breiten in Pixeln, sonst teilen sie sich den Platz mit dem Titel
  const sized = (id, auto) => (columns.widths?.[id] ? `${columns.widths[id]}px` : auto);
  const layout = own
    ? [
        ['no', '16px'],
        showAlbum && !noCover && ['cover', '40px'],
        ['title', 'minmax(0, 1fr)'],
        artistCol && ['artist', sized('artist', 'minmax(0, 0.7fr)')],
        showAlbum && albumCol && ['album', sized('album', 'minmax(0, 0.8fr)')],
        showPlays && ['plays', sized('plays', '8rem')],
        !hideTime && ['time', '4.5rem'],
      ].filter(Boolean)
    : null;
  // Zwei Fassungen: mit Albumspalte und ohne. Welche gilt, entscheidet die Breite der Mitte (track-view.css), wie
  // bisher steht das Album bei schmaler Mitte nicht als eigene Spalte da
  const cols = own
    ? {
        '--dd-cols-wide': layout.map(([, width]) => width).join(' '),
        '--dd-cols-slim': layout.filter(([key]) => key !== 'album').map(([, width]) => width).join(' '),
      }
    : undefined;
  const has = (id) => !own || layout.some(([key]) => key === id);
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
  const tracks = useMemo(() => items.map((item) => (item.Missing ? null : toTrack(item))), [items]);
  const { shown, more } = useChunked(items);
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
      const rows = [...e.currentTarget.children].filter((row) => row.querySelector('button.track'));
      const from = rows.indexOf(e.target.closest('li'));
      if (from === -1) return;
      const to = Math.max(0, Math.min(rows.length - 1, Number.isFinite(step) ? from + step : step > 0 ? rows.length - 1 : 0));
      e.preventDefault();
      rows[to].querySelector('button.track').focus();
      if (e.shiftKey) {
        if (anchor.current === null) anchor.current = Number(rows[from].dataset.row);
        select(Number(rows[to].dataset.row), { shiftKey: true });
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
  const chosen = [...selected].sort((a, b) => a - b).filter((n) => tracks[n]);
  const chosenTracks = chosen.map((n) => tracks[n]);
  const forPlaylist = chosen.map((n) => items[n]).filter((item) => !item.spotify && !item.local);
  host.current = { player, play, select, onRemove, queued: setQueued, chosenTracks, forPlaylist };

  return (
    <>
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
          <span className="dd-h-album">
            <span aria-hidden="true">Album</span>
            {own && <ColumnGrip kind={kind} column="album" label="Album" />}
          </span>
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
    <ol className={['tracks', table && 'dd-table', table && showAlbum && 'dd-album', table && showPlays && 'dd-plays', compact && 'dd-compact', own && 'dd-own'].filter(Boolean).join(' ')} style={cols} onKeyDown={onKeyDown}>
      {shown.map((item, i) => {
        if (item.Missing) {
          return (
            <li key={`missing-${i}`} className="missing">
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
        return (
          <TrackRow
            key={`${item.Id}-${i}`}
            item={item}
            track={tracks[i]}
            i={i}
            number={numbered ? (item.IndexNumber ?? i + 1) : i + 1}
            current={current}
            playing={current && playing}
            favorite={isFavorite(tracks[i])}
            downloaded={downloadedIds.has(item.Id)}
            selected={selected.has(i)}
            bulk={selected.has(i) ? chosen.length : 0}
            queued={queued === i}
            showAlbum={showAlbum}
            showPlays={showPlays}
            // Albumseite (own): nur die Zahl der Statistik; solange sie fehlt, bleibt die Zelle leer
            count={own ? plays?.[item.Id] : (plays?.[item.Id] ?? item.UserData?.PlayCount ?? 0)}
            removable={Boolean(onRemove)}
            table={table}
            artistCol={artistCol}
            albumCol={albumCol}
            noCover={noCover}
            hideTime={hideTime}
            host={host}
          />
        );
      })}
    </ol>
    {more}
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

// more: weitere Einträge für das Menü der Knopfzeile (etwa Umbenennen und Löschen einer Playlist)
// pin: Eintrag für "Anheften" im Menü (Handy: Pins oben in der Bibliothek, PC: in der Seitenleiste); dieselbe
// Angabe füttert den Knopf "Zur Bibliothek hinzufügen" (LibraryButton)
// download: was der Download-Knopf festhält (offline.js), { type, id, name, imageId, sub }
// Herunterladen fürs Offline-Hören (nur am Handy): leer, lädt (mit Fortschritt) oder fertig. Fertig öffnet ein
// Menü zum Entfernen; was automatisch geladen ist (Favoriten, Angeheftetes), sagt das dort.
function DownloadButton({ desc }) {
  useOffline();
  if (!offlineAvailable || !desc) return null;
  const state = setState(desc.type, desc.id);
  if (state.state === 'none') {
    return (
      <button className="secondary dl-btn" onClick={() => downloadSet(desc).catch(() => {})} aria-label="Herunterladen" title="Herunterladen">
        <Icon name="download" size={18} /> <span className="btn-text">Herunterladen</span>
      </button>
    );
  }
  const busy = state.state !== 'done';
  const label = busy ? `Lädt ${state.have} von ${state.total}` : 'Heruntergeladen';
  return (
    <span className={busy ? 'dl-wrap busy' : 'dl-wrap'} style={busy && state.total ? { '--dl': `${Math.round((state.have / state.total) * 100)}%` } : undefined}>
      <Menu label={label} icon={busy ? 'download' : 'downloaded'} className={busy ? 'secondary dl-btn busy' : 'secondary dl-btn done'}>
        {state.manual ? (
          <button role="menuitem" onClick={() => removeSet(desc.type, desc.id)}>
            {busy ? 'Download abbrechen' : 'Download entfernen'}
          </button>
        ) : (
          <button role="menuitem" disabled>
            Automatisch geladen (Favoriten oder angeheftet)
          </button>
        )}
      </Menu>
    </span>
  );
}

// Zur Bibliothek hinzufügen oder daraus entfernen (wie bei Spotify: Plus im Kreis, danach grüner Haken).
// entry: { type: 'album' | 'artist' | 'playlist', id, ... }. Entfernen löst auch das Anheften (library.js).
function LibraryIcon({ on, size = 24 }) {
  return (
    <svg className={on ? 'lib-icon on' : 'lib-icon'} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {on ? (
        <>
          <circle cx="12" cy="12" r="9.500" fill="currentColor" stroke="none" />
          <path d="M7.800 12.300l3 3 5.400-6" stroke="#000" strokeWidth="2.200" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9.500" />
          <path d="M12 7.500v9M7.500 12h9" />
        </>
      )}
    </svg>
  );
}

function LibraryButton({ entry }) {
  const inside = inLibrary(useLibrary(), entry.id);
  const label = inside ? 'Aus Bibliothek entfernen' : 'Zur Bibliothek hinzufügen';
  return (
    <button
      className={inside ? 'secondary lib-add on' : 'secondary lib-add'}
      onClick={() => {
        tap();
        notice(toggleLibrary(entry) ? 'Zur Bibliothek hinzugefügt' : 'Aus der Bibliothek entfernt');
      }}
      aria-pressed={inside}
      aria-label={label}
      title={label}
    >
      <LibraryIcon on={inside} /> <span className="btn-text">{label}</span>
    </button>
  );
}

// Zufall wie bei Spotify: Der Knopf im Kopf schaltet nur um, gespielt wird allein über den Abspielknopf. Ist ein
// anderes Gerät gewählt (MX Connect), gilt dessen Zustand wie in der Player-Leiste, und der eigene zieht mit.
function useShuffle() {
  const local = usePlayerValue((p) => p.shuffle);
  const { toggleShuffle } = usePlayerActions();
  const remote = useSteered((device) => (device.track ? device.id : undefined));
  const remoteOn = useSteered((device) => device.shuffle === true);
  const on = remote ? remoteOn : local;
  const toggle = () => {
    tap();
    if (remote) steer(remote, 'toggleShuffle');
    if (!remote || local === on) toggleShuffle();
  };
  return [on, toggle];
}

function ShuffleButton({ on, onClick }) {
  return (
    <button className="secondary shuffle" onClick={onClick} aria-pressed={on} aria-label="Zufällige Reihenfolge" title="Zufällige Reihenfolge">
      <Icon name="shuffle" size={16} /> <span className="btn-text">Zufällig</span>
    </button>
  );
}

// Welcher Titel läuft, wie ihn die Leiste unten zeigt: der eigene oder der des anderen Geräts (MX Connect)
function useNow() {
  const own = {
    device: null,
    trackId: usePlayerValue((p) => p.track?.id),
    albumId: usePlayerValue((p) => p.track?.albumId),
    origin: usePlayerValue((p) => p.origin),
    playing: usePlayerValue((p) => p.playing),
  };
  const other = {
    device: useSteered((d) => (d.track ? d.id : undefined)),
    trackId: useSteered((d) => d.track?.id),
    albumId: useSteered((d) => d.track?.albumId),
    origin: useSteered((d) => d.origin) || null,
    playing: useSteered((d) => d.playing) === true,
  };
  return other.device ? other : own;
}

// Woraus gerade gehört wird: live(from) ist 'playing', 'paused' oder null
function useLive() {
  const { trackId, albumId, origin, playing } = useNow();
  return (from) => (trackId && playsFrom(from, origin, albumId) ? (playing ? 'playing' : 'paused') : null);
}

// Abspielknopf einer Seite wie bei Spotify: Läuft sie gerade, hält er an (zwei Striche), danach geht es an derselben
// Stelle weiter. Sonst beginnt er sie von vorn (start). Gibt [spielt gerade, Druck auf den Knopf] zurück.
function usePlayToggle(from, start) {
  const { toggle } = usePlayerActions();
  const { device } = useNow();
  const live = useLive()(from);
  const press = () => {
    if (!live) return start();
    return device ? steer(device, live === 'playing' ? 'pause' : 'play') : toggle({ own: true });
  };
  return [live === 'playing', press];
}

// Der große grüne Knopf im Kopf einer Seite
function PlayButton({ from, start, disabled, text = 'Abspielen' }) {
  const [on, press] = usePlayToggle(from, start);
  return (
    <button className="primary" onClick={press} disabled={disabled} aria-label={on ? 'Pause' : text}>
      <Icon name={on ? 'pause' : 'play'} size={16} /> <span className="btn-text">{on ? 'Pause' : text}</span>
    </button>
  );
}

function PlayButtons({ items, radioId, extra, more, pin, from, download }) {
  const pins = usePins();
  const player = usePlayerActions();
  const [shuffle, toggleShuffle] = useShuffle();
  const tracks = items.map(toTrack);
  return (
    <div className="actions">
      {/* Auf dem Handy werden daraus runde Symbolknöpfe, Abspielen groß am rechten Rand (wie bei Spotify).
          Zufällig steht überall direkt links neben Abspielen (Reihenfolge per CSS, app.css) */}
      <PlayButton from={from} start={() => player.playTracks(tracks, 0, { shuffle, from })} disabled={!tracks.length} />
      <ShuffleButton on={shuffle} onClick={toggleShuffle} />
      {pin && <LibraryButton entry={pin} />}
      <DownloadButton desc={download} />
      {radioId && (
        <button className="secondary" onClick={() => player.startRadio(radioId)} title="Ähnliche Titel abspielen" aria-label="Radio">
          <Icon name="radio" size={16} /> <span className="btn-text">Radio</span>
        </button>
      )}
      {(tracks.length > 0 || more || pin) && (
        <Menu label={more || pin ? 'Weitere Aktionen' : 'Alle Titel einreihen oder in eine Playlist legen'}>
          {pin && (
            <button role="menuitem" onClick={() => togglePin(pin)}>
              {isPinned(pins, pin.id) ? 'Lösen' : 'Anheften'}
            </button>
          )}
          {tracks.length > 0 && (
            <>
              <button role="menuitem" onClick={() => player.playNext(tracks)}>Alle als Nächstes spielen</button>
              <button role="menuitem" onClick={() => player.addToQueue(tracks)}>Alle ans Ende der Warteschlange</button>
              {!items[0].spotify && !items[0].local && <button role="menuitem" onClick={() => addToPlaylist(items.map((item) => ({ id: item.Id, name: item.Name })))}>Alle zur Playlist hinzufügen …</button>}
            </>
          )}
          {more}
        </Menu>
      )}
      {extra}
    </div>
  );
}

// Suche in einer Liste: Titel, Künstler oder Album enthalten den Text
const matchesQuery = (item, query) => {
  const q = query.trim().toLowerCase();
  return !q || [item.Name, item.Album, item.Artist, ...(item.Artists || [item.AlbumArtist])].some((text) => String(text || '').toLowerCase().includes(q));
};
// Farbe für den Verlauf oben auf Album- und Playlistseiten (phone.css: --head-tint)
const tintStyle = (tint) => (tint ? { '--head-tint': tint } : undefined);

// PC (detail-desktop.css): Farbe für Verlauf und mitlaufende Leiste. Eigener Name, damit der Handy-Verlauf
// (--head-tint, phone.css) nicht auf Seiten anspringt, die ihn dort nie hatten.
const ddStyle = (tint, art) => {
  if (!tint) return undefined;
  const style = { '--dd-tint': tint };
  // Dazu das Cover selbst als weicher Grund hinter dem Kopf (detail-desktop.css, ::after). Winzig geladen (32 px)
  // und vom Browser groß gezogen: Das Strecken macht es weich, ohne Weichzeichner und ohne dessen dunklen Rand.
  // Lokale Cover kommen nur in Originalgröße und bleiben deshalb beim Verlauf.
  const id = Array.isArray(art) ? art[0] : art;
  const url = typeof id === 'string' && !id.startsWith('local:') ? cover(id, 32, true) : null;
  if (url) style['--dd-art'] = `url("${url}")`;
  return style;
};
// Titelgröße nach Länge: lange Titel werden kleiner, kurze bleiben riesig
// Auch das längste Einzelwort zählt: „Lieblingssongs“ ist kurz, bricht aber nicht um und lief rechts aus dem Bild
const titleStep = (text) => {
  const name = text || '';
  const word = name.split(/\s+/).reduce((max, w) => Math.max(max, w.length), 0);
  return name.length > 40 || word > 18 ? 'dd-long' : name.length > 22 || word > 11 ? 'dd-mid' : undefined;
};
// Gesamtdauer wie bei Spotify: "23 Min." oder "1 Std. 12 Min."
function lengthText(items) {
  const minutes = Math.round(items.reduce((sum, t) => sum + (t.RunTimeTicks || 0), 0) / 600000000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.` : `${minutes} Min.`;
}

// PC: Ist der Kopf der Seite aus dem Bild gescrollt? Dann erscheint die mitlaufende Leiste (DetailBar).
// Gibt [Ref für den Kopf, ob er hinausgescrollt ist] zurück.
function useHeadPast() {
  const [node, setNode] = useState(null);
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!node) return undefined;
    const observer = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting), { root: node.closest('.page-wrap'), rootMargin: '-72px 0px 0px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, past];
}

// PC: Leiste in der Coverfarbe oben im Inhalt, sobald der Kopf hinausgescrollt ist: kleiner Abspielknopf und Titel.
// Am Handy ausgeblendet (detail-desktop.css). onPlay ersetzt das Abspielen der Titel (Künstlerseite).
function DetailBar({ title, tint, past, items, from, onPlay }) {
  const player = usePlayerActions();
  const [shuffle] = useShuffle();
  const empty = !onPlay && !items?.length;
  const [on, press] = usePlayToggle(from, onPlay || (() => player.playTracks(items.map(toTrack), 0, { shuffle, from })));
  return (
    <div className="dd-bar-wrap">
      <div className={past ? 'dd-bar on' : 'dd-bar'} style={ddStyle(tint)} inert={!past}>
        <button className="dd-bar-play" onClick={press} disabled={empty} aria-label={`${title}: ${on ? 'Pause' : 'Abspielen'}`}>
          <Icon name={on ? 'pause' : 'play'} size={18} />
        </button>
        <strong>{title}</strong>
      </div>
    </div>
  );
}

// Aus den zuletzt gehörten Titeln die Alben ableiten, jedes nur einmal
function albumsOf(tracks) {
  const seen = new Set();
  const albums = [];
  for (const t of tracks) {
    if (!t.AlbumId || seen.has(t.AlbumId)) continue;
    seen.add(t.AlbumId);
    albums.push({ Id: t.AlbumId, Name: t.Album, AlbumArtist: t.AlbumArtist, ImageTags: t.AlbumPrimaryImageTag ? { Primary: t.AlbumPrimaryImageTag } : {} });
  }
  return albums;
}

const AUDIO = { includeItemTypes: 'Audio', recursive: true };
const MIXES = [
  { id: 'favorites', name: 'Favoriten-Mix', blurb: 'Alles mit Herz, gemischt', query: { ...AUDIO, isFavorite: true, sortBy: 'Random' } },
  { id: 'top', name: 'Dauerbrenner', blurb: 'Was du am meisten hörst', query: { ...AUDIO, filters: 'IsPlayed', sortBy: 'PlayCount', sortOrder: 'Descending' }, shuffle: true },
  { id: 'unplayed', name: 'Noch nie gehört', blurb: 'Bisher ungespielt', query: { ...AUDIO, filters: 'IsUnplayed', sortBy: 'Random' } },
  { id: 'new', name: 'Neu dabei', blurb: 'Zuletzt hinzugefügte Titel', query: { ...AUDIO, sortBy: 'DateCreated', sortOrder: 'Descending' }, shuffle: true },
  { id: 'random', name: 'Quer durch', blurb: 'Zufällig aus allem', query: { ...AUDIO, sortBy: 'Random' } },
];

// Fertige Mischungen zum Sofort-Abspielen, jede mit ihrem eigenen Zeichen (MixArt.jsx)
function Mixes() {
  const player = usePlayerActions();
  // Leere Mischungen (etwa ohne einen einzigen Favoriten) bleiben weg: false heißt leer
  const [filled, setFilled] = useState({});
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    let alive = true;
    for (const mix of MIXES) {
      jf('Items', { ...mix.query, limit: 1 })
        .then((data) => alive && setFilled((current) => ({ ...current, [mix.id]: data.Items.length > 0 })))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, []);

  const play = async (mix) => {
    setBusy(mix.id);
    try {
      const data = await jf('Items', { ...mix.query, limit: 80 });
      const tracks = data.Items.map(toTrack);
      if (mix.shuffle) tracks.sort(() => Math.random() - 0.5);
      player.playTracks(tracks, 0, { shuffle: false, from: { label: 'Aus dem Mix', name: mix.name } });
      setProblem(null);
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(null);
    }
  };

  const shown = MIXES.filter((mix) => filled[mix.id] !== false);
  if (!shown.length) return null;
  return (
    <>
      <Shelf title="Mixe für dich">
      <div className="mixes">
        {shown.map((mix) => (
          <button key={mix.id} className="mix" onClick={() => play(mix)} disabled={busy === mix.id}>
            <span className="mix-art">
              <MixArt id={mix.id} />
              <span className="mix-play">
                <Icon name="play" size={20} />
              </span>
            </span>
            <strong>{mix.name}</strong>
            <small>{mix.blurb}</small>
          </button>
        ))}
      </div>
      </Shelf>
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}

const PLAYED = { includeItemTypes: 'Audio', recursive: true, filters: 'IsPlayed', sortOrder: 'Descending' };

// Schnellzugriff oben auf der Startseite (Handy), wie bei Spotify: kleine Kacheln in zwei Spalten mit den
// Playlists und den zuletzt gehörten Alben
function QuickAccess({ albums, open }) {
  const narrow = useNarrow();
  const lists = useLoad(() => jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'DatePlayed,SortName', sortOrder: 'Descending', limit: 3 }), []);
  const tiles = [
    ...(lists.data?.Items || []).map((list) => ({ type: 'playlist', id: list.Id, name: list.Name, imageId: imageOf(list) })),
    ...albums.map((album) => ({ type: 'album', id: album.Id, name: album.Name, imageId: imageOf(album) })),
  ];
  // Am PC eigene Kacheln mit Abspielknopf (HomeShelf.jsx)
  if (!narrow) return tiles.length ? <QuickTiles tiles={tiles} open={open} /> : null;
  // Immer volle Reihen: 8, 6, 4 oder 2 Kacheln
  const shown = tiles.slice(0, Math.min(8, tiles.length - (tiles.length % 2)));
  if (!shown.length) return null;
  return (
    <div className="quick">
      {shown.map((tile) => (
        <button key={`${tile.type}-${tile.id}`} className="quick-tile" onClick={(e) => open(tile, e.currentTarget.querySelector('.cover'))}>
          <Cover id={tile.imageId} size={120} />
          <span>{tile.name}</span>
        </button>
      ))}
    </div>
  );
}

function Discover({ open, onRequest, onWeek }) {
  // Handy und Tablet: auf der Startseite nur eigene Musik, keine Vorschläge zum Anfragen
  const narrow = useNarrow();
  const tablet = useTablet();
  const latest = useJf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'DateCreated', sortOrder: 'Descending', limit: 12 });
  const random = useJf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'Random', limit: 12 });
  const recent = useJf('Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 80 });
  const top = useJf('Items', { ...PLAYED, sortBy: 'PlayCount', limit: 8 });
  if (latest.error) return <Status error={latest.error} />;
  if (!latest.data) return <Status shape="grid" />;
  if (!latest.data.Items.length) return <Status empty="Die Musikbibliothek in Jellyfin ist noch leer." />;
  const recentAlbums = recent.data ? albumsOf(recent.data.Items).slice(0, 12) : [];
  return (
    <>
      {recent.data && <QuickAccess albums={recentAlbums} open={open} />}
      <WeekReminder onOpen={onWeek} />
      <Mixes />
      <Suspense fallback={null}>
        <FriendActivity Frame={PlaylistSheet} open={open} title="Was deine Freunde hören" />
      </Suspense>
      {recentAlbums.length > 0 && (
        <Shelf title="Zuletzt gehört">
          <AlbumGrid albums={recentAlbums} open={open} swipe />
        </Shelf>
      )}
      {top.data?.Items.length > 0 && (
        <>
          <h2 className="section-title">Am häufigsten gehört</h2>
          <TrackList items={top.data.Items} showAlbum showPlays from={{ label: 'Von der Startseite', name: 'Am häufigsten gehört' }} />
        </>
      )}
      <Shelf title="Neu hinzugefügt">
        <AlbumGrid albums={latest.data.Items} open={open} swipe />
      </Shelf>
      {random.data?.Items.length > 0 && (
        <Shelf title="Mal wieder hören">
          <AlbumGrid albums={random.data.Items} open={open} swipe />
        </Shelf>
      )}
      <Suspense fallback={null}>
        <Recommendations open={open} onRequest={onRequest} ownOnly={narrow || tablet} />
      </Suspense>
    </>
  );
}

const ALBUM_LAYOUTS = [['grid'], ['list']];
const ALBUM_SORTS = {
  name: { label: 'Name', sortBy: 'SortName', sortOrder: 'Ascending' },
  artist: { label: 'Künstler', sortBy: 'AlbumArtist,SortName', sortOrder: 'Ascending' },
  added: { label: 'Zuletzt hinzugefügt', sortBy: 'DateCreated', sortOrder: 'Descending' },
  year: { label: 'Jahr', sortBy: 'ProductionYear,SortName', sortOrder: 'Descending' },
};

// Jahrzehnte für den Filter über den Alben, das neueste zuerst
const DECADES = Array.from({ length: 8 }, (_, i) => 2020 - i * 10);

// Welche Alben die Filter über der Liste durchlassen, als Zusatz zur Abfrage an Jellyfin.
// filter: { genre: Id eines Genres oder '', decade: erstes Jahr eines Jahrzehnts (etwa 1990) oder '',
// favorites: true, wenn nur Alben mit Herz }. Jellyfin versteht genreIds, years (Jahre durch Kommas
// getrennt) und isFavorite.
function albumFilterQuery(filter) {
  const query = {};
  if (filter.genre) query.genreIds = filter.genre;
  if (filter.decade) query.years = Array.from({ length: 10 }, (_, i) => filter.decade + i).join(',');
  if (filter.favorites) query.isFavorite = true;
  return query;
}

function Albums({ open }) {
  const [sort, setSort] = useState('name');
  const [filter, setFilter] = useState({ genre: '', decade: '', favorites: false });
  // Auf dem Handy stehen Sortieren und Filter in einer schmalen Zeile; die Filter klappen erst auf Wunsch auf
  const narrow = useNarrow();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [layout, setLayout] = useState(() => remembered('musikapp.albumLayout', ALBUM_LAYOUTS, 'grid'));
  useEffect(() => remember('musikapp.albumLayout', layout), [layout]);
  const genres = useLoad(() => jf('MusicGenres', { sortBy: 'SortName' }), []);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (startIndex) => {
      setBusy(true);
      try {
        const { sortBy, sortOrder } = ALBUM_SORTS[sort];
        const data = await jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy, sortOrder, startIndex, limit: PAGE, ...albumFilterQuery(filter) });
        setItems((prev) => (startIndex ? [...prev, ...data.Items] : data.Items));
        setTotal(data.TotalRecordCount);
      } catch (err) {
        setError(err.message);
      }
      setBusy(false);
    },
    [sort, filter]
  );
  useEffect(() => {
    load(0);
  }, [load]);
  const filtered = Boolean(filter.genre || filter.decade || filter.favorites);
  const choose = (patch) => setFilter((current) => ({ ...current, ...patch }));
  // Kommt das Ende der Liste in Sicht, lädt die nächste Seite von selbst; der Knopf bleibt für die Tastatur
  const sentinel = useRef(null);
  const more = total !== null && items.length < total;
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !more || busy) return undefined;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && load(items.length), { rootMargin: '800px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [more, busy, items.length, load]);
  // Nach einem Fehler: "Erneut versuchen" lädt von vorn
  useEffect(() => {
    if (!error) return undefined;
    const retry = () => {
      setError(null);
      load(0);
    };
    window.addEventListener(RETRY, retry);
    return () => window.removeEventListener(RETRY, retry);
  }, [error, load]);

  if (error) return <Status error={error} />;
  if (total === null) return <Status shape="grid" />;
  if (total === 0 && !filtered) return <Status empty="Die Musikbibliothek in Jellyfin ist noch leer." />;
  const count = <span className="dim">{total === 1 ? '1 Album' : `${total} Alben`}</span>;
  const sorting = (
    <label className="select">
      Sortieren
      <select value={sort} onChange={(e) => setSort(e.target.value)}>
        {Object.entries(ALBUM_SORTS).map(([key, s]) => (
          <option key={key} value={key}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
  const active = [filter.genre, filter.decade, filter.favorites].filter(Boolean).length;
  const filters = (
    <>
          {genres.data?.Items.length > 0 && (
            <label className="select">
              Genre
              <select value={filter.genre} onChange={(e) => choose({ genre: e.target.value })}>
                <option value="">Alle</option>
                {genres.data.Items.map((genre) => (
                  <option key={genre.Id} value={genre.Id}>
                    {genre.Name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="select">
            Jahrzehnt
            <select value={filter.decade} onChange={(e) => choose({ decade: e.target.value && Number(e.target.value) })}>
              <option value="">Alle</option>
              {DECADES.map((decade) => (
                <option key={decade} value={decade}>
                  {decade}er
                </option>
              ))}
            </select>
          </label>
          <button className="secondary" aria-pressed={filter.favorites} onClick={() => choose({ favorites: !filter.favorites })}>
            <Icon name={filter.favorites ? 'heart-full' : 'heart'} size={16} /> Nur Favoriten
          </button>
    </>
  );
  return (
    <>
      {narrow ? (
        <>
          <div className="toolbar lib-bar">
            <span className="lib-sort">
              <Icon name="sort" size={16} />
              {sorting}
            </span>
            <span className="lib-gap" />
            <button
              className={active ? 'icon-btn lit' : 'icon-btn'}
              onClick={() => setFiltersOpen((current) => !current)}
              aria-expanded={filtersOpen}
              aria-label={active ? `Filter (${active} aktiv)` : 'Filter'}
            >
              <Icon name="filter" size={18} />
              {active > 0 && <span className="badge">{active}</span>}
            </button>
            <button
              className="icon-btn"
              onClick={() => setLayout(layout === 'grid' ? 'list' : 'grid')}
              aria-label={layout === 'grid' ? 'Als Liste zeigen' : 'Als Raster zeigen'}
            >
              <Icon name={layout === 'grid' ? 'list' : 'grid'} size={18} />
            </button>
          </div>
          {filtersOpen && <div className="lib-filters">{filters}</div>}
        </>
      ) : (
        <div className="toolbar">
          {count}
          <div className="toolbar-filters">
            {filters}
            {sorting}
          </div>
        </div>
      )}
      {total === 0 ? (
        <p className="widget-note">
          Keine Alben passen zu diesen Filtern.{' '}
          <button className="link" onClick={() => setFilter({ genre: '', decade: '', favorites: false })}>
            Filter zurücksetzen
          </button>
        </p>
      ) : (
        <AlbumGrid albums={items} open={open} rows={narrow && layout === 'list'} />
      )}
      {items.length < total && (
        <>
          <div ref={sentinel} className="list-more" />
          <button className="secondary more" onClick={() => load(items.length)} disabled={busy}>
            {busy ? 'Lädt …' : 'Mehr laden'}
          </button>
        </>
      )}
    </>
  );
}

function Genres({ open }) {
  const { data, error } = useLoad(() => jf('MusicGenres', { sortBy: 'SortName', fields: 'ItemCounts' }), []);
  // Schreibweisen desselben Genres ("Hip Hop", "Hip-Hop") stehen wie in der Suche als ein Eintrag da, hier nach Namen
  const groups = useMemo(() => groupGenres(data?.Items || []).sort((a, b) => DE.compare(a.name, b.name)), [data]);
  if (!data) return <Status error={error} shape="grid" />;
  if (!data.Items.length) return <Status empty="Jellyfin kennt in deiner Bibliothek keine Genres." />;
  return (
    <>
      <div className="toolbar">
        <span className="dim">{groups.length} Genres</span>
      </div>
      <div className="genres">
        {groups.map((group) => (
          <button key={group.key} className="genre" onClick={() => open({ type: 'genre', id: group.ids.join(','), name: group.name })}>
            <strong>{group.name}</strong>
          </button>
        ))}
      </div>
    </>
  );
}

// Ein Genre: seine Alben, das neueste zuerst; Abspielen nimmt bis zu 300 Titel daraus
function GenreDetail({ id, name, open }) {
  const { data, error } = useLoad(
    () =>
      Promise.all([
        jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, genreIds: id, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending', limit: 300 }),
        jf('Items', { includeItemTypes: 'Audio', recursive: true, genreIds: id, sortBy: 'Random', limit: 300 }),
      ]),
    [id]
  );
  const [albums, tracks] = data ? [data[0], data[1]] : [null, null];
  return (
    <>
      {/* dd-head: am PC derselbe Kopf wie Alben (runder Abspielknopf), siehe Heruntergeladen */}
      <header className="detail plain dd-head">
        <div>
          <p className="dd-kind">Genre</p>
          <h1>{name}</h1>
          <p className="detail-meta">{data ? `Genre · ${albums.TotalRecordCount === 1 ? '1 Album' : `${albums.TotalRecordCount} Alben`} · ${tracks.TotalRecordCount} Titel` : 'Genre'}</p>
          {data && <p className="dd-meta">{albums.TotalRecordCount === 1 ? '1 Album' : `${albums.TotalRecordCount} Alben`} · {tracks.TotalRecordCount} Titel</p>}
          <PlayButtons items={tracks?.Items || []} from={{ label: 'Aus dem Genre', name }} />
        </div>
      </header>
      {data ? albums.Items.length ? <AlbumGrid albums={albums.Items} open={open} /> : <Status empty="Zu diesem Genre gibt es keine Alben." /> : <Status error={error} shape="grid" />}
    </>
  );
}

function Artists({ open }) {
  const { data, error } = useLoad(() => jf('Artists/AlbumArtists', { sortBy: 'SortName', limit: 1000 }), []);
  if (!data) return <Status error={error} shape="grid" />;
  if (!data.Items.length) return <Status empty="Keine Künstler gefunden." />;
  return (
    <>
      <div className="toolbar">
        <span className="mono dim">{data.Items.length} Künstler</span>
      </div>
      <ArtistGrid artists={data.Items} open={open} />
    </>
  );
}

function ArtistGrid({ artists, open }) {
  const { shown, more } = useChunked(artists);
  return (
    <>
      <div className="grid round">
        {shown.map((artist) => (
          <button key={artist.Id} className="card" onClick={(e) => open({ type: 'artist', id: artist.Id, name: artist.Name, imageId: imageOf(artist) }, e.currentTarget.querySelector('.cover'))}>
            <Cover id={imageOf(artist)} size={360} />
            <strong>{artist.Name}</strong>
            {artist.oftWith && <small>Oft mit {artist.oftWith}</small>}
          </button>
        ))}
      </div>
      {more}
    </>
  );
}

// Eine Zeile der Bibliothek auf dem Handy. Lange drücken öffnet wie bei Spotify ein kleines Menü zum Anheften;
// der Knopf dafür liegt unsichtbar am rechten Rand, damit das Menü dort aufgeht.
// drag: Eigenschaften zum Verschieben angehefteter Kacheln (usePinDrag)
// live: 'playing' oder 'paused', wenn gerade aus diesem Album oder dieser Playlist gehört wird; saved: liegt
// vollständig auf dem Handy; onPlay(entry, next) spielt den Eintrag ab oder reiht ihn als Nächstes ein
// Gemerkt wie die Titelzeilen: In einer Liste mit 800 Alben zeichnet nur neu, was sich an der Zeile selbst ändert
const LibRow = memo(function LibRow({ entry, open, pinned, onClick, art, coverSize = 240, current, drag, live, saved, onPlay, initial, onDownload, bare }) {
  const inside = inLibrary(useLibrary(), entry.id);
  return (
    <div
      {...drag}
      data-initial={initial || undefined}
      className={['card-wrap lib-row', current && 'on', drag?.className].filter(Boolean).join(' ')}
      onContextMenu={(e) => {
        drag?.onContextMenu?.(e);
        if (!entry.type || e.defaultPrevented) return;
        if (!openContextMenu(e)) e.preventDefault();
      }}
    >
      <button className="card" onClick={onClick || ((e) => open(entry, e.currentTarget.querySelector('.cover')))}>
        {bare ? null : art || (entry.type === 'playlist' ? <PlaylistArt id={entry.id} imageId={entry.imageId} size={coverSize} /> : <Cover id={entry.imageId} size={coverSize} className={entry.type === 'artist' ? 'round' : undefined} />)}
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
          {onPlay && entry.type !== 'artist' && (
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
          {!isSpecialPin(entry.id) && (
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
          {entry.type === 'playlist' && <ShareItem target={{ type: 'playlist', id: entry.id, name: entry.name }} />}
          <button role="menuitem" onClick={() => open(entry)}>
            Öffnen
          </button>
        </Menu>
      )}
    </div>
  );
});

// Lange Listen der Bibliothek: Der erste Schwung steht sofort, der Rest kommt in kleinen Portionen nach, ohne
// dass man scrollen muss (anders als useChunked: Buchstabenleiste und schnelles Wischen brauchen bald alle
// Zeilen). key steht für die Ansicht (Chip, Sortierung, Suche); wechselt sie, beginnt die Liste wieder klein.
function useGrowing(items, key, first = 40, step = 120) {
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

// Sortieren nach Namen: ein vorbereiteter Vergleich ist um ein Vielfaches schneller als localeCompare je Paar
const DE = new Intl.Collator('de');

// Anfangsbuchstabe für die Buchstabenleiste: A bis Z, alles andere unter #
const initialOf = (name) => {
  const letter = (name || '').trim().charAt(0).toLocaleUpperCase('de').normalize('NFD').charAt(0);
  return letter >= 'A' && letter <= 'Z' ? letter : '#';
};

// Buchstabenleiste am rechten Rand (Handy, alphabetische Sortierung): Antippen oder mit dem Finger darüberfahren
// springt zum ersten Eintrag mit diesem Buchstaben. Die Zeilen tragen dafür data-initial.
function AlphaRail({ letters }) {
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
    const jump = () => document.querySelector(`.lib-row[data-initial="${letter}"]`)?.scrollIntoView({ block: 'start' });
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
function pinnedFirst(entries, pins) {
  const pinned = pins.map((pin) => entries.find((e) => e.id === pin.id) || pin);
  return [...pinned, ...entries.filter((e) => !isPinned(pins, e.id))];
}

const NO_ROWS = [];
const SIDE_VIEWS = [['compact'], ['list'], ['grid']];
// Die Sortierung gilt für alles, was nicht angeheftet ist. Angeheftetes steht immer, wie es gezogen wurde (Version
// 0.9.74 sortierte es mit um; das warf die eigene Reihenfolge durcheinander).
const LIB_SORTS = [['recent'], ['added'], ['name'], ['creator']];
const LIB_SORT_LABELS = { recent: 'Zuletzt gespielt', added: 'Zuletzt hinzugefügt', name: 'Alphabetisch', creator: 'Ersteller' };
// Die Chips der Bibliothek in Spotifys Reihenfolge (Genres nur in der großen Ansicht am Handy)
const LIB_FILTERS = [
  ['playlists', 'Playlists'],
  ['albums', 'Alben'],
  ['artists', 'Künstler'],
];

// Was die Bibliothek sagt, wenn unter dem gewählten Chip noch nichts steht
const LIB_EMPTY = {
  all: 'Deine Bibliothek ist noch leer. Tippe auf einer Album-, Künstler- oder Playlistseite auf das Plus, um etwas hinzuzufügen.',
  playlists: 'Noch keine Playlists in deiner Bibliothek. Lege eine an oder tippe auf einer Playlistseite auf das Plus.',
  albums: 'Noch keine Alben in deiner Bibliothek. Tippe auf einer Albumseite auf das Plus, um es hinzuzufügen.',
  artists: 'Noch keine Künstler in deiner Bibliothek. Tippe auf einer Künstlerseite auf das Plus, um sie hinzuzufügen.',
};

// Die Zeile über der Bibliothek, wie bei Spotify: links Suchen und Sortieren, rechts Raster oder Liste
function LibraryBar({ sort, onSort, layout, onLayout, query, onQuery, view, onView, compact = false }) {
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
      {!searching && (
        <span className="lib-sort">
          <Icon name="sort" size={16} />
          <label className="select">
            Sortieren
            <select value={sort} onChange={(e) => onSort(e.target.value)} aria-label="Sortieren">
              {LIB_SORTS.map(([id]) => (
                <option key={id} value={id}>
                  {compact && id === 'recent' ? 'Zuletzt' : LIB_SORT_LABELS[id]}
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

// Angeheftete Kacheln direkt verschieben: am Handy kurz gedrückt halten, bis die Kachel sich hebt, dann ziehen;
// mit der Maus einfach ziehen. Die Kachel folgt dem Finger, die Kachel darunter wird markiert; losgelassen
// rückt die gezogene an deren Platz (onMove). Solange gezogen wird, scrollt die Seite nicht.
function usePinDrag(onMove) {
  const [drag, setDrag] = useState(null); // { id, dx, dy, over }
  const state = useRef(null);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  const begin = (e, id) => {
    if (e.button > 0) return;
    stop.current();
    const s = { id, x: e.clientX, y: e.clientY, active: false, mouse: e.pointerType === 'mouse', over: id };
    state.current = s;
    const blockScroll = (ev) => (s.active || s.held) && ev.cancelable && ev.preventDefault();
    const activate = () => {
      s.active = true;
      navigator.vibrate?.(12);
      setDrag({ id, dx: 0, dy: 0, over: id });
    };
    // Mit dem Finger hebt langes Drücken die Kachel nicht sofort: Es "hält" nur (held), und das Menü der Zeile
    // (contextmenu, Menu.jsx) geht beim Loslassen auf, wie bei Spotify. Bewegt sich der Finger nach dem Halten,
    // wird daraus Verschieben, und das wartende Menü bleibt zu. Mit der Maus wird sofort gezogen.
    const hold = !s.mouse;
    const timer = s.mouse ? null : setTimeout(() => (s.held = true), 380);
    const move = (ev) => {
      const dx = ev.clientX - s.x;
      const dy = ev.clientY - s.y;
      if (!s.active) {
        if (s.mouse && Math.hypot(dx, dy) > 6) activate();
        else if (hold && s.held && Math.hypot(dx, dy) > 10) {
          // Das Menü, falls schon offen oder beim Loslassen fällig, bleibt nicht unter der Kachel stehen
          cancelContextMenu();
          document.querySelector('[popover="auto"]:popover-open')?.hidePopover?.();
          activate();
        } else if (!s.mouse && !s.held && Math.hypot(dx, dy) > 10) finish(false);
        return;
      }
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-pin-id]');
      s.over = under?.dataset.pinId || s.over;
      setDrag({ id, dx, dy, over: s.over });
    };
    const finish = (done = true) => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      document.removeEventListener('touchmove', blockScroll);
      stop.current = () => {};
      if (done && s.active && s.over !== s.id) onMove(s.id, s.over);
      // Der Klick nach dem Loslassen öffnet nicht die Kachel
      s.dropped = s.active;
      setDrag(null);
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
    className: drag?.id === id ? 'dragging' : drag && drag.over === id ? 'drop-target' : undefined,
    style: drag?.id === id ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined,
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
  return { dragging: Boolean(drag), props };
}

// Musik aus Ordnern auf diesem PC (localMusic.js): alle Titel nach Künstler, Album und Nummer. Wer Ordner wählen
// will, findet das in den Einstellungen unter Offline und Speicher.
const LOCAL_FROM = { type: 'local', id: 'local', label: 'Von diesem PC', name: 'Lokale Musik' };
function LocalPane() {
  const { local, error } = useLocalMusic();
  // Beim Öffnen kurz nachsehen, ob in den Ordnern etwas dazugekommen ist (nur stat je Datei, schnell)
  useEffect(() => {
    refreshLocal();
  }, []);
  const player = usePlayerActions();
  const [shuffle, toggleShuffle] = useShuffle();
  const all = local?.tracks;
  const items = useMemo(() => localItems(all || []), [all]);
  const tracks = useMemo(() => items.map(toTrack), [items]);
  const skipped = (all?.length || 0) - items.length;
  const meta = [`${items.length} Titel`, local?.scanning && 'wird eingelesen …', skipped > 0 && `${skipped} nicht abspielbar (Apple Lossless)`].filter(Boolean).join(' · ');
  return (
    <>
      <header className="detail plain dd-head">
        <div>
          <h1>Lokale Musik</h1>
          <p className="detail-meta">{meta}</p>
          <p className="dd-meta">{meta}</p>
          <div className="actions">
            <PlayButton from={LOCAL_FROM} start={() => player.playTracks(tracks, 0, { shuffle, from: LOCAL_FROM })} disabled={!tracks.length} />
            <ShuffleButton on={shuffle} onClick={toggleShuffle} />
          </div>
        </div>
      </header>
      {items.length ? (
        <TrackList items={items} showAlbum table from={LOCAL_FROM} />
      ) : (
        <Status error={error} empty={!local ? undefined : local.scanning ? 'Wird eingelesen …' : 'In den gewählten Ordnern liegt keine Musik, die MX Audio abspielen kann. Ordner wählst du in den Einstellungen unter Offline und Speicher.'} />
      )}
    </>
  );
}

// Die Bibliothek auf dem Handy ohne gewählten Chip, wie bei Spotify: oben die Favoriten, dann Playlists und
// zuletzt gehörte Alben gemischt, nach dem letzten Hören oder nach Namen sortiert
// Was offline da ist (Handy): Sammlungen, ganz oder teilweise heruntergeladen, und alle Titel zum Abspielen
function Downloads() {
  const { index, progress } = useOffline();
  const player = usePlayerActions();
  const [shuffle, toggleShuffle] = useShuffle();
  const tracks = Object.values(index.tracks).map((entry) => entry.track);
  // Der Speicher kennt die Titel im Format des Players; die Liste zeichnet Jellyfin-Einträge: Felder zurückübersetzen
  const items = useMemo(
    () =>
      tracks
        .map((t) => ({
          Id: t.id,
          Name: t.name,
          Artists: t.artists?.length ? t.artists.map((a) => a.name) : t.artist ? [t.artist] : [],
          AlbumArtist: t.mainArtist || t.artist || '',
          Album: t.album || '',
          AlbumId: t.albumId || null,
          ArtistItems: t.artistId ? [{ Id: t.artistId }] : [],
          ...(t.imageId && t.imageId === t.albumId ? { AlbumPrimaryImageTag: 'x' } : t.imageId ? { ImageTags: { Primary: 'x' } } : {}),
          RunTimeTicks: (t.durationMs || 0) * 10000,
          UserData: { IsFavorite: Boolean(t.favorite) },
          HasLyrics: Boolean(t.hasLyrics),
          NormalizationGain: t.gainDb ?? undefined,
        }))
        .sort((a, b) => a.Name.localeCompare(b.Name, 'de')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Object.keys(index.tracks).join('|')]
  );
  const { count, bytes } = usage();
  const left = progress.total - progress.done;
  return (
    <>
      {/* dd-head: am PC derselbe Kopf wie Alben und Playlists (runder Abspielknopf, detail-desktop.css); am Handy
          gilt weiter detail-meta, am PC dd-meta */}
      <header className="detail plain dd-head">
        <div>
          <h1>Heruntergeladen</h1>
          <p className="detail-meta">
            {count} Titel · {sizeText(bytes)}
            {left > 0 && ` · lädt noch ${left}`}
          </p>
          <p className="dd-meta">
            {count} Titel · {sizeText(bytes)}
            {left > 0 && ` · lädt noch ${left}`}
          </p>
          <div className="actions">
            <PlayButton from={DOWNLOADS_FROM} start={() => player.playTracks(tracks, 0, { shuffle, from: DOWNLOADS_FROM })} disabled={!tracks.length} />
            <ShuffleButton on={shuffle} onClick={toggleShuffle} />
          </div>
        </div>
      </header>
      {/* Wie bei Spotify: die heruntergeladenen Titel selbst, nicht die Sammlungen dahinter */}
      {items.length ? (
        <TrackList items={items} showAlbum table from={DOWNLOADS_FROM} />
      ) : (
        <Status empty="Noch nichts heruntergeladen. Der Pfeil auf Alben und Playlists lädt sie aufs Handy; Favoriten und Angeheftetes kommen im WLAN von selbst." />
      )}
    </>
  );
}

// Deine Bibliothek wie bei Spotify, am Handy als Seite und am PC links in der Seitenleiste (side):
// Favoriten und Heruntergeladen, dann Angeheftetes in eigener Reihenfolge, dann der Rest sortiert. Ohne Chip
// stehen Playlists und zuletzt gehörte Alben gemischt da; mit Chip nur Playlists, alle Alben oder alle Künstler.
// filter kommt am Handy von den Chips über der Seite, am PC wählt die Seitenleiste selbst.
// compact: Handy (die Lupe steht oben im Kopf, „Zuletzt“ kurz)
function YourLibrary({ open, filter: outerFilter, side = false, current, compact = !side }) {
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
        const items = entry.type === 'album' ? (await loadAlbum(entry.id))[1].Items : entry.type === 'favorites' ? (await loadFavorites()).Items : (await loadPlaylist(entry.id)).Items;
        const tracks = items.map(toTrack);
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
  // Gezogen: an die Stelle der Kachel darunter
  const drag = usePinDrag((from, to) => {
    const ids = [...orderIds];
    const at = ids.indexOf(to);
    if (ids.indexOf(from) === -1 || at === -1) return;
    ids.splice(ids.indexOf(from), 1);
    ids.splice(at, 0, from);
    setPinOrder(ids);
  });
  const [ownFilter, setOwnFilter] = useState(() => (side ? remembered('musikapp.sideFilter', [['all'], ...LIB_FILTERS], 'all') : 'all'));
  useEffect(() => {
    if (side) remember('musikapp.sideFilter', ownFilter);
  }, [side, ownFilter]);
  const filter = side ? ownFilter : outerFilter || 'all';
  const [sort, setSort] = useState(() => remembered('musikapp.libSort', LIB_SORTS, 'recent'));
  useEffect(() => remember('musikapp.libSort', sort), [sort]);
  const [layout, setLayout] = useState(() => remembered('musikapp.libLayout', ALBUM_LAYOUTS, 'list'));
  useEffect(() => remember('musikapp.libLayout', layout), [layout]);
  // Ansicht der Bibliothek links am PC: kompakt, Liste oder Raster (nicht am Touch-Tablet und in der App)
  const switchable = side && !(isNative || touchWide());
  const [view, setView] = useState(() => remembered('musikapp.sideView', SIDE_VIEWS, 'list'));
  useEffect(() => remember('musikapp.sideView', view), [view]);
  const shape = switchable ? view : 'list';
  const bare = shape === 'compact';
  const [query, setQuery] = useState('');
  const version = usePlaylistsVersion();
  // Die Bibliothek enthält nur, was hinzugefügt wurde (library.js). Playlists kommen aus der Liste aller Playlists;
  // Namen und Cover der Alben und Künstler holt ein eigener Abruf je Kennung, einmal und nur für Neues. So bleibt die
  // Liste beim Hinzufügen und Entfernen stehen, statt neu zu laden.
  const library = useLibrary();
  const [details, setDetails] = useState(() => new Map()); // Kennung -> Jellyfin-Eintrag (null: gibt es nicht mehr)
  const missing = library.filter((e) => e.type !== 'playlist' && !details.has(e.id)).map((e) => e.id);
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
    () => Promise.all(queries.map(([path, params]) => jf(path, params))),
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
      imageId: artist.ImageTags?.Primary ? artist.Id : null,
      sub: 'Künstler',
      played: artistPlayed.get(artist.Name) || '',
      added: addedAt(artist.Id),
      creator: artist.Name,
    });
    // Nur was in der Bibliothek steht; was es bei Jellyfin nicht mehr gibt, fällt weg
    const entries = [];
    for (const item of library) {
      if (filter !== 'all' && `${item.type}s` !== filter) continue;
      if (item.type === 'playlist') {
        const list = playlistById.get(item.id);
        if (list) entries.push(playlistEntry(list));
      } else {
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
    const byName = (a, b) => DE.compare(a.name, b.name);
    entries.sort(sort === 'name' ? byName : sort === 'creator' ? (a, b) => DE.compare(a.creator || a.name, b.creator || b.name) || byName(a, b) : newest(sort === 'added' ? 'added' : 'played'));
    return entries;
  }, [ready, data, filter, sort, library, details]);
  const q = query.trim().toLowerCase();
  // Was nicht angeheftet ist und zur Suche passt, dazu die Anfangsbuchstaben für die Leiste am Rand
  const listed = useMemo(() => {
    if (!entries) return null;
    const rest = entries.filter((e) => !isPinned(pins, e.id) && (!q || `${e.name} ${e.sub}`.toLowerCase().includes(q)));
    const railOn = !side && sort === 'name' && !q && rest.length > 30;
    const initials = new Map();
    if (railOn) for (const entry of rest) if (!initials.has(initialOf(entry.name))) initials.set(initialOf(entry.name), entry.id);
    return { rest, railOn, initials, letters: [...initials.keys()] };
  }, [entries, pins, q, side, sort]);
  const shownRest = useGrowing(listed?.rest || NO_ROWS, `${filter}|${sort}|${q}`);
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
  if (!data || data.length !== queries.length) {
    return (
      <>
        {chips}
        {(downloads || localRow) && <div className={side ? `grid rows side-lib view-${shape}` : 'grid rows'}>{downloads}{localRow}</div>}
        <Status error={error} />
      </>
    );
  }
  const favorites = { TotalRecordCount: oneVersion(data[2].Items).length };
  const hit = (entry) => !q || `${entry.name} ${entry.sub}`.toLowerCase().includes(q);
  const typeFits = (pin) => !isSpecialPin(pin.id) && (filter === 'all' || `${pin.type}s` === filter);
  const showFavorites = favorites.TotalRecordCount > 0 && (filter === 'all' || filter === 'playlists') && hit({ name: 'Favoriten', sub: 'Playlist' });
  // Favoriten und Heruntergeladen stehen bei den angehefteten Kacheln und lassen sich wie sie verschieben
  const specials = {
    favorites: showFavorites && { entry: { ...FAVORITES_ENTRY, sub: `Playlist · ${favorites.TotalRecordCount} Titel` }, art: <span className="liked-art"><Icon name="heart-full" size={side ? 18 : 26} /></span> },
    downloads: downloads && { special: downloads },
  };
  const pinnedShown = orderIds
    .map((id) => (isSpecialPin(id) ? (specials[id] ? { id, special: specials[id] } : null) : (() => {
      const pin = pins.find((p) => p.id === id);
      if (!pin || !typeFits(pin)) return null;
      const entry = entries.find((e) => e.id === id) || pin;
      return hit(entry) ? { id, entry } : null;
    })()))
    .filter(Boolean);
  const { rest, railOn, initials, letters } = listed;
  const listClass = side ? `grid rows side-lib view-${shape}` : layout === 'grid' ? 'grid' : 'grid rows';
  const rowCover = side ? (shape === 'grid' ? 200 : 96) : 240;
  return (
    <>
      {chips}
      <LibraryBar compact={compact} sort={sort} onSort={setSort} layout={layout} onLayout={side ? null : setLayout} query={query} onQuery={setQuery} view={view} onView={switchable ? setView : null} />
      <div className={drag.dragging ? `${listClass} reordering` : listClass}>
        {pinnedShown.map(({ id, special, entry }) => {
          if (special?.special) return <div key={id} {...drag.props(id)} className={['lib-pin', drag.props(id).className].filter(Boolean).join(' ')}>{special.special}</div>;
          if (special) return <LibRow key={id} entry={special.entry} open={open} {...rowExtras(special.entry)} pinned current={current === id} art={special.art} drag={drag.props(id)} bare={bare} />;
          return <LibRow key={`${entry.type}-${id}`} entry={entry} open={open} pinned current={current === id} coverSize={rowCover} drag={drag.props(id)} bare={bare} {...rowExtras(entry)} />;
        })}
        {localRow}
        {shownRest.map((entry) => (
          <LibRow
            key={`${entry.type}-${entry.id}`}
            entry={entry}
            open={open}
            current={current === entry.id}
            coverSize={rowCover}
            bare={bare}
            initial={railOn && initials.get(initialOf(entry.name)) === entry.id ? initialOf(entry.name) : undefined}
            {...rowExtras(entry)}
          />
        ))}
      </div>
      {railOn && letters.length > 4 && <AlphaRail letters={letters} />}
      {q && !pinnedShown.length && !rest.length && <p className="widget-note">In deiner Bibliothek gibt es nichts zu „{query.trim()}“.</p>}
      {/* Leerzustand wie bei Spotify; solange Alben und Künstler noch laden (missing), wäre er falsch */}
      {!q && !rest.length && !missing.length && !pinnedShown.some((p) => !p.special) && <p className="widget-note lib-empty">{LIB_EMPTY[filter]}</p>}
    </>
  );
}

function Playlists({ open }) {
  const version = usePlaylistsVersion();
  // Auf dem Handy wie bei Spotify zuerst die zuletzt gehörten, am PC nach Namen
  const [sort, setSort] = useState(() => remembered('musikapp.libSort', LIB_SORTS, 'recent'));
  useEffect(() => remember('musikapp.libSort', sort), [sort]);
  const [layout, setLayout] = useState(() => remembered('musikapp.libLayout', ALBUM_LAYOUTS, 'list'));
  useEffect(() => remember('musikapp.libLayout', layout), [layout]);
  const byRecent = useNarrow() && sort === 'recent';
  const pins = usePins();
  const live = useLive();
  const { data, error } = useLoad(
    () => jf('Items', { includeItemTypes: 'Playlist', recursive: true, ...(byRecent ? { sortBy: 'DatePlayed,SortName', sortOrder: 'Descending' } : { sortBy: 'SortName' }) }),
    [byRecent],
    undefined,
    version
  );
  const narrow = useNarrow();

  // Neu laden (gebündelt, ohne Leerzustand), wenn anderswo eine Playlist entstanden ist oder Titel dazukamen: usePlaylistsVersion

  if (!data) return <Status error={error} />;
  return (
    <>
      {narrow ? (
        <LibraryBar sort={sort} onSort={setSort} layout={layout} onLayout={setLayout} />
      ) : (
        <div className="playlist-new pm-new-row">
          <button className="secondary" onClick={() => newPlaylist()}>
            <Icon name="plus" size={16} /> Neue Playlist
          </button>
          <button type="button" className="ghost" onClick={openImport}>
            Aus Spotify oder CSV importieren
          </button>
        </div>
      )}
      {data.Items.length === 0 ? (
        <Status empty="Noch keine Playlists. Leg oben eine an, importiere eine oder nimm im Menü eines Titels „Zur Playlist hinzufügen“." />
      ) : (
        <div className={narrow && layout === 'list' ? 'grid rows' : 'grid'}>
          {narrow
            ? pinnedFirst(
                data.Items.map((list) => ({ type: 'playlist', id: list.Id, name: list.Name, imageId: imageOf(list), sub: `Playlist · ${list.ChildCount ?? 0} Titel` })),
                pins.filter((pin) => pin.type === 'playlist')
              ).map((entry) => <LibRow key={entry.id} entry={entry} open={open} pinned={isPinned(pins, entry.id)} coverSize={360} live={live(fromEntry(entry))} />)
            : [
                <button key="favorites" className="card" onClick={() => open(FAVORITES_ENTRY)}>
                  <span className="liked-art"><Icon name="heart-full" size={56} /></span>
                  <strong className={live(FAVORITES_FROM) ? 'lib-live' : undefined}>Favoriten</strong>
                </button>,
                ...data.Items.map((list) => (
                <button key={list.Id} className="card" onClick={(e) => open({ type: 'playlist', id: list.Id, name: list.Name, imageId: imageOf(list) }, e.currentTarget.querySelector('.cover'))}>
                  <PlaylistArt id={list.Id} imageId={imageOf(list)} size={360} />
                  <strong className={live(fromPlaylist(list.Id, list.Name)) ? 'lib-live' : undefined}>{list.Name}</strong>
                  {list.ChildCount != null && <small>{list.ChildCount} Titel</small>}
                </button>
                )),
              ]}
        </div>
      )}
    </>
  );
}

// Öffnen von außen: neue Playlist anlegen (ids: Titel, die gleich hineinkommen), Playlist bearbeiten, Titel hinzufügen
const newPlaylist = (ids) => window.dispatchEvent(new CustomEvent('app:playlist-new', { detail: ids?.length ? { ids } : null }));
const editPlaylist = (detail) => window.dispatchEvent(new CustomEvent('app:playlist-edit', { detail }));
const addSongs = (detail) => window.dispatchEvent(new CustomEvent('app:playlist-add-songs', { detail }));

// Rahmen für Erstellen und Auswählen: am Handy ein Bottom-Sheet von unten (full: fast Vollbild), am PC ein Dialog.
// children bekommt die Funktion zum Schließen (am Handy gleitet das Sheet erst hinaus).
function PlaylistSheet({ label, onClose, full = false, children }) {
  const narrow = useNarrow();
  const sheet = useRef(null);
  const going = useRef(false);
  const leave = useRef(onClose);
  leave.current = onClose;
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => {
    if (going.current) return;
    going.current = true;
    if (!narrow) {
      leave.current();
      return;
    }
    setClosing(true);
    slideOut(sheet.current, () => leave.current());
  }, [narrow]);
  if (!narrow) {
    return (
      <Dialog className="picker pm-picker" label={label} onClose={close} closeOnBackdrop>
        <div className="picker-body">{children(close)}</div>
      </Dialog>
    );
  }
  return (
    <Dialog className={['sheet-host pm-sheet-host', closing && 'closing'].filter(Boolean).join(' ')} label={label} onClose={close} closeOnBackdrop>
      <div className={full ? 'sheet pm-sheet full' : 'sheet pm-sheet'} ref={sheet}>
        <span className="sheet-grip" aria-hidden="true" />
        {children(close)}
      </div>
    </Dialog>
  );
}

// "Neue Playlist" wie bei Spotify: großes Namensfeld mit Vorschlag, "Erstellen" legt an und geht hinein
function PlaylistCreate({ open }) {
  const [request, setRequest] = useState(null);
  useEffect(() => {
    const onNew = (e) => setRequest({ ids: e.detail?.ids || [], key: Date.now() });
    window.addEventListener('app:playlist-new', onNew);
    return () => window.removeEventListener('app:playlist-new', onNew);
  }, []);
  if (!request) return null;
  return <CreateForm key={request.key} ids={request.ids} open={open} onClose={() => setRequest(null)} />;
}

function CreateForm({ ids, open, onClose }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const input = useRef(null);
  const typed = useRef(false);

  // Vorschlag "Meine Playlist #N", N = Anzahl der Playlists + 1
  useEffect(() => {
    let alive = true;
    const suggest = (n) => alive && !typed.current && setName(`Meine Playlist #${n}`);
    jf('Items', { includeItemTypes: 'Playlist', recursive: true, limit: 1 })
      .then((data) => suggest((data.TotalRecordCount ?? 0) + 1))
      .catch(() => suggest(1));
    return () => {
      alive = false;
    };
  }, []);
  // Der Vorschlag steht markiert da: Lostippen ersetzt ihn
  useEffect(() => {
    if (name && !typed.current) input.current?.select();
  }, [name]);

  const submit = async (e, close) => {
    e.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await api('/music/playlists', { method: 'POST', body: ids.length ? { name: value, ids } : { name: value } });
      const title = made.name || value;
      tap();
      // Selbst angelegte Playlists stehen gleich in der Bibliothek
      addToLibrary({ type: 'playlist', id: made.id });
      playlistsChanged({ id: made.id, name: title });
      close();
      if (ids.length) {
        rememberPlaylists([made.id]);
        notice(`Zu „${title}“ hinzugefügt`);
      } else {
        // Direkt in die leere Playlist, dort gleich "Titel hinzufügen"
        open({ type: 'playlist', id: made.id, name: title });
        setTimeout(() => addSongs({ id: made.id, name: title }), 150);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <PlaylistSheet label="Neue Playlist" onClose={onClose}>
      {(close) => (
        <form className="pm-create" onSubmit={(e) => submit(e, close)}>
          <h2>Gib deiner Playlist einen Namen</h2>
          <input
            ref={input}
            className="pm-create-name"
            value={name}
            onChange={(e) => {
              typed.current = true;
              setName(e.target.value);
            }}
            maxLength={80}
            placeholder="Name der Playlist"
            aria-label="Name der Playlist"
            autoFocus
            required
          />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="pm-create-actions">
            <button type="button" className="ghost pm-round" onClick={close}>
              Abbrechen
            </button>
            <button className="primary pm-round" disabled={busy || !name.trim()}>
              {busy ? 'Wird erstellt …' : 'Erstellen'}
            </button>
          </div>
        </form>
      )}
    </PlaylistSheet>
  );
}

// "Zur Playlist hinzufügen" wie bei Spotify (AddToPlaylist.jsx). Das Ereignis bleibt, weil auch der große Player es auslöst.
function PlaylistPicker() {
  useEffect(() => {
    const onOpen = (e) => e.detail?.length && openAddToPlaylist(e.detail);
    window.addEventListener('app:add-to-playlist', onOpen);
    return () => window.removeEventListener('app:add-to-playlist', onOpen);
  }, []);
  return <AddToPlaylistHost />;
}

// Führt von der Suche in der eigenen Bibliothek zum Anfragen bei Lidarr
function RequestHint({ onRequest }) {
  return (
    <p className="request-hint">
      Nicht dabei?{' '}
      <button className="link" onClick={onRequest}>
        Bei Lidarr anfragen
      </button>
    </p>
  );
}

// Was die Spotify-Ansichten aus diesem Bereich mitbenutzen
const SPOTIFY_UI = { TrackList, PlayButtons, Status };

// spotifyFirst: aus dem Bereich Spotify heraus gesucht, stehen dessen Treffer vor denen der eigenen Bibliothek
// Zuletzt gesucht: was aus einer Suche heraus geöffnet wurde (Album, Künstler, Playlist), sonst der Suchbegriff.
// Höchstens zehn Einträge, der neueste zuerst; liegt nur im Speicher dieses Geräts.
const RECENT_KEY = 'musikapp.recentSearch';
const RECENT_TYPES = { album: 'Album', artist: 'Künstler', playlist: 'Playlist', genre: 'Genre' };
function readRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function writeRecent(list) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Ohne Speicher gibt es keine Liste der letzten Suchen
  }
}
function rememberSearch(term, view) {
  const entry = RECENT_TYPES[view?.type] ? { type: view.type, id: view.id, name: view.name, imageId: view.imageId || null } : { term };
  const same = (e) => (entry.term ? e.term?.toLowerCase() === entry.term.toLowerCase() : e.id === entry.id);
  writeRecent([entry, ...readRecent().filter((e) => !same(e))].slice(0, 10));
}

// Der Bereich Suche auf dem Handy, bevor etwas eingetippt ist: oben die letzten Suchen, darunter alle Genres
function SearchHome({ open, onTerm }) {
  const [recent, setRecent] = useState(readRecent);
  const genres = useLoad(() => jf('MusicGenres', { sortBy: 'SortName', fields: 'ItemCounts' }), []);
  // Beim Zurückkommen in die Suche steht der eben geöffnete Treffer schon oben
  useEffect(() => {
    const refresh = () => setRecent(readRecent());
    window.addEventListener('popstate', refresh);
    return () => window.removeEventListener('popstate', refresh);
  }, []);
  const drop = (entry) => {
    const next = recent.filter((e) => e !== entry);
    setRecent(next);
    writeRecent(next);
  };
  const clearAll = () => {
    setRecent([]);
    writeRecent([]);
  };
  return (
    <>
      {recent.length > 0 && (
        <>
          <div className="search-recent-head">
            <h2 className="section-title">Zuletzt gesucht</h2>
            <button className="ghost" onClick={clearAll}>
              Alle löschen
            </button>
          </div>
          <ul className="search-recent">
            {recent.map((entry) => (
              <li key={entry.term ? `t-${entry.term}` : `${entry.type}-${entry.id}`}>
                <button
                  className={entry.type === 'artist' ? 'search-recent-item round' : 'search-recent-item'}
                  onClick={() => (entry.term ? onTerm(entry.term) : open({ type: entry.type, id: entry.id, name: entry.name, imageId: entry.imageId }))}
                >
                  {entry.term ? (
                    <span className="search-recent-icon">
                      <Icon name="search" size={18} />
                    </span>
                  ) : (
                    <Cover id={entry.imageId} size={120} />
                  )}
                  <span className="track-title">
                    <strong>{entry.term || entry.name}</strong>
                    <small>{entry.term ? 'Suche' : RECENT_TYPES[entry.type]}</small>
                  </span>
                </button>
                <button className="icon-btn" onClick={() => drop(entry)} aria-label={`${entry.term || entry.name} aus der Liste entfernen`}>
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {/* Ohne Genres in Jellyfin keine Überschrift über leerer Fläche */}
      {genres.data?.Items.length === 0 ? null : (
        <>
          <h2 className="section-title">Alle durchsuchen</h2>
          {genres.data ? <GenreTiles genres={genres.data.Items} open={open} /> : <Status error={genres.error} shape="grid" />}
        </>
      )}
    </>
  );
}

// Zuletzt gehört (aus dem Seitenmenü am Handy): die letzten Titel, der neueste zuerst
function History() {
  const { data, error } = useLoad(() => jf('Items', { ...PLAYED, sortBy: 'DatePlayed', limit: 150 }), []);
  return (
    <>
      <header className="detail plain dd-head">
        <div>
          <h1>Zuletzt gehört</h1>
          <p className="detail-meta">{data ? `${data.Items.length} Titel` : 'Titel'}</p>
          {data && <p className="dd-meta">{data.Items.length} Titel</p>}
          <PlayButtons items={data?.Items || []} from={{ label: 'Aus deinem Verlauf', name: 'Zuletzt gehört' }} />
        </div>
      </header>
      {data ? data.Items.length ? <TrackList items={data.Items} showAlbum from={{ label: 'Aus deinem Verlauf', name: 'Zuletzt gehört' }} /> : <Status empty="Du hast noch nichts gehört." /> : <Status error={error} />}
    </>
  );
}

// Suche (Handy und PC): oben Filter-Chips, in "Alle" das Top-Ergebnis, vier Songs und je eine Reihe zum Wischen
const SEARCH_CHIPS = [
  ['songs', 'Songs'],
  ['albums', 'Alben'],
  ['artists', 'Künstler'],
  ['playlists', 'Playlists'],
];

// Bester Treffer: ein exakter Namenstreffer zuerst (Künstler vor Album vor Song vor Playlist), dann ein Name, der
// mit dem Suchbegriff beginnt, sonst der erste Song
function topResult(term, { artists, albums, songs, playlists }) {
  const q = term.trim().toLowerCase();
  const same = (item) => item.Name?.trim().toLowerCase() === q;
  const exact = [
    ['artist', artists.find(same)],
    ['album', albums.find(same)],
    ['song', songs.find(same)],
    ['playlist', playlists.find(same)],
  ].find(([, item]) => item);
  if (exact) return { kind: exact[0], item: exact[1] };
  // Wie bei Spotify: Name beginnt mit dem Suchbegriff ("bonez" → Bonez MC), Künstler vor Album vor Song
  const starts = (item) => item.Name?.trim().toLowerCase().startsWith(q);
  const prefix = [
    ['artist', artists.find(starts)],
    ['album', albums.find(starts)],
    ['song', songs.find(starts)],
  ].find(([, item]) => item);
  if (prefix) return { kind: prefix[0], item: prefix[1] };
  // Ein Künstler, dessen Name den Suchbegriff enthält, schlägt den ersten Song (artists sind nur Einzelkünstler)
  const inside = artists.find((item) => item.Name?.trim().toLowerCase().includes(q));
  if (inside) return { kind: 'artist', item: inside };
  if (songs.length) return { kind: 'song', item: songs[0] };
  if (artists.length) return { kind: 'artist', item: artists[0] };
  if (albums.length) return { kind: 'album', item: albums[0] };
  if (playlists.length) return { kind: 'playlist', item: playlists[0] };
  return null;
}

// Das große Top-Ergebnis: Antippen öffnet, der grüne Knopf rechts unten spielt (wie die Abspielknöpfe sonst)
function TopResult({ hit, term, songs, open }) {
  const player = usePlayerActions();
  const [state, setState] = useState(null);
  const { kind, item } = hit;
  useEffect(() => setState(null), [item.Id]);
  const track = kind === 'song' ? toTrack(item) : null;
  const imageId = kind === 'song' ? track.imageId : imageOf(item);
  const sub = {
    artist: 'Künstler',
    album: ['Album', item.AlbumArtist].filter(Boolean).join(' · '),
    song: ['Song', track?.artist].filter(Boolean).join(' · '),
    playlist: 'Playlist',
  }[kind];
  const onOpen = (e) => {
    const from = e.currentTarget.querySelector('.cover');
    if (kind === 'artist' || kind === 'album' || kind === 'playlist') open({ type: kind, id: item.Id, name: item.Name, imageId }, from);
    else if (track.albumId) open({ type: 'album', id: track.albumId, name: item.Album, imageId }, from);
  };
  const play = async () => {
    setState('busy');
    try {
      if (kind === 'song') {
        player.playTracks(songs.map(toTrack), Math.max(0, songs.indexOf(item)), { from: { label: 'Aus der Suche', name: term } });
      } else {
        const data =
          kind === 'artist'
            ? await jf('Items', { albumArtistIds: item.Id, includeItemTypes: 'Audio', recursive: true, sortBy: 'Album,' + TRACK_SORT, limit: 500 })
            : kind === 'album'
              ? await jf('Items', { parentId: item.Id, includeItemTypes: 'Audio', sortBy: TRACK_SORT })
              : await jf(`Playlists/${item.Id}/Items`, { limit: 5000 });
        player.playTracks(data.Items.map(toTrack), 0, { from: fromEntry({ type: kind, id: item.Id, name: item.Name }) });
      }
      setState(null);
    } catch {
      setState('failed');
    }
  };
  return (
    <div
      className={kind === 'artist' ? 'top-result round' : 'top-result'}
      onContextMenu={track ? (e) => openContextMenu(e, { atPointer: true }) : undefined}
    >
      {track && <TrackContextMenu track={track} />}
      <button className="top-result-main" onClick={onOpen}>
        <Cover id={imageId} size={240} />
        <strong>{item.Name}</strong>
        <small>{sub}</small>
      </button>
      <button
        className={state ? `top-result-play ${state}` : 'top-result-play'}
        onClick={play}
        disabled={state === 'busy'}
        aria-label={state === 'failed' ? `${item.Name}: Abspielen hat nicht geklappt, erneut versuchen` : `${item.Name} abspielen`}
      >
        <Icon name="play" size={22} />
      </button>
    </div>
  );
}

// Reihe mit runden Künstlerbildern zum seitlichen Wischen (auch auf der Künstlerseite: Ähnliche Künstler)
function ArtistRow({ artists, open }) {
  return (
    <div className="grid round swipe">
      {artists.map((artist) => (
        <button key={artist.Id} className="card" onClick={(e) => open({ type: 'artist', id: artist.Id, name: artist.Name, imageId: imageOf(artist) }, e.currentTarget.querySelector('.cover'))}>
          <Cover id={imageOf(artist)} size={360} />
          <strong>{artist.Name}</strong>
          {artist.oftWith && <small>Oft mit {artist.oftWith}</small>}
        </button>
      ))}
    </div>
  );
}

function PlaylistRow({ lists, open }) {
  return (
    <div className="grid swipe">
      {lists.map((list) => (
        <button key={list.Id} className="card" onClick={(e) => open({ type: 'playlist', id: list.Id, name: list.Name, imageId: imageOf(list) }, e.currentTarget.querySelector('.cover'))}>
          <PlaylistArt id={list.Id} imageId={imageOf(list)} size={360} />
          <strong>{list.Name}</strong>
          {list.ChildCount != null && <small>{list.ChildCount} Titel</small>}
        </button>
      ))}
    </div>
  );
}

// In "Alle" ein Regal mit Überschrift, in einer gewählten Art nur die Liste
const Block = ({ all, title, children }) => (all ? <Shelf title={title}>{children}</Shelf> : children);

// Alles, was die Suche zu einem Begriff zeigt: Alben, Songs, Künstler, Playlists, Vorschläge
async function searchAll(term) {
  const [albums, songs, albumArtists, playlists, guests] = await Promise.all([
    jf('Items', { searchTerm: term, includeItemTypes: 'MusicAlbum', recursive: true, limit: 12 }),
    jf('Items', { searchTerm: term, includeItemTypes: 'Audio', recursive: true, limit: 30 }),
    jf('Artists/AlbumArtists', { searchTerm: term, limit: 12 }),
    jf('Items', { searchTerm: term, includeItemTypes: 'Playlist', recursive: true, fields: 'ChildCount', limit: 12 }).catch(() => ({ Items: [] })),
    // Alle Künstler mit dem Namen, auch ohne eigenes Album: damit sind Sammeleinträge ("A, B") sicher erkennbar
    jf('Items', { searchTerm: term, includeItemTypes: 'MusicArtist', recursive: true, limit: 60 }).catch(() => ({ Items: [] })),
  ]);
  // Nie ein Sammeleintrag ("Kanye West, Ty Dolla $ign"): nur Einzelkünstler, dazu Vorschläge (oft zusammen)
  const { artists, suggested } = await singleArtists({ term, artists: [...albumArtists.Items, ...guests.Items], songs: songs.Items, lookup: jf }).catch(() => ({ artists: albumArtists.Items.filter((a) => artistParts(a.Name).length < 2), suggested: [] }));
  // Jellyfin sucht Titel nur nach ihrem Namen: "kanye" fand nur "… (feat. Kanye West)". Ist das Top-Ergebnis ein
  // Künstler, kommen wie bei Spotify seine meistgehörten Songs zuerst und seine Alben dazu
  const hit = topResult(term, { artists, albums: albums.Items, songs: songs.Items, playlists: playlists.Items });
  if (hit?.kind === 'artist') {
    const [own, ownAlbums] = await Promise.all([
      jf('Items', { artistIds: hit.item.Id, includeItemTypes: 'Audio', recursive: true, sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: 10 }).catch(() => ({ Items: [] })),
      jf('Items', { albumArtistIds: hit.item.Id, includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending', limit: 12 }).catch(() => ({ Items: [] })),
    ]);
    const merge = (first, rest) => [...first, ...rest.filter((item) => !first.some((f) => f.Id === item.Id))];
    return [{ Items: merge(albums.Items, ownAlbums.Items) }, { Items: merge(own.Items, songs.Items) }, { Items: artists.slice(0, 16) }, playlists, { Items: suggested }];
  }
  return [albums, songs, { Items: artists.slice(0, 16) }, playlists, { Items: suggested }];
}

// Die letzten Suchen mit Ergebnis und gewähltem Chip: Wer einen Treffer öffnet und zurückgeht, sieht sofort
// dieselben Ergebnisse am selben Chip (die Ebene scrollt dann an ihre alte Stelle), statt 1,6 s Platzhalter und "Alle"
const searchSeen = new Map();
const SEARCH_SEEN = 6;
function seeSearch(term, change) {
  const entry = { ...searchSeen.get(term), ...change };
  searchSeen.delete(term);
  searchSeen.set(term, entry);
  if (searchSeen.size > SEARCH_SEEN) searchSeen.delete(searchSeen.keys().next().value);
}

function Search({ term, open, onRequest, spotifyFirst }) {
  const { data, error } = useLoad(
    async () => {
      const result = await searchAll(term);
      seeSearch(term, { data: result });
      return result;
    },
    [term],
    undefined,
    0,
    () => searchSeen.get(term)?.data
  );
  const [chip, setChipNow] = useState(() => searchSeen.get(term)?.chip || 'all');
  const setChip = (id) => {
    setChipNow(id);
    seeSearch(term, { chip: id });
  };
  const first = useRef(true);
  useEffect(() => {
    // Beim ersten Zeichnen gilt der gemerkte Chip; erst ein neuer Suchbegriff setzt zurück
    if (first.current) first.current = false;
    else setChipNow(searchSeen.get(term)?.chip || 'all');
  }, [term]);
  const fromSpotify = (
    <Suspense fallback={null}>
      <SpotifySearch term={term} open={open} ui={SPOTIFY_UI} first={spotifyFirst} />
    </Suspense>
  );
  if (!data) {
    return (
      <>
        {spotifyFirst && fromSpotify}
        <Status error={error} />
      </>
    );
  }
  const [albums, songs, found0, playlists, suggested] = data.map((d) => d.Items);
  // Die Künstler-Reihe: erst die Treffer, dann Vorschläge; das Top-Ergebnis kommt nur aus den Treffern
  const artists = [...found0, ...suggested];
  if (!albums.length && !songs.length && !artists.length && !playlists.length) {
    return (
      <>
        {spotifyFirst && fromSpotify}
        <Status empty={`In deiner Bibliothek gibt es nichts zu „${term}“.`} />
        {!spotifyFirst && fromSpotify}
        <RequestHint onRequest={onRequest} />
      </>
    );
  }
  const found = { songs, albums, artists, playlists };
  const chips = SEARCH_CHIPS.filter(([id]) => found[id].length > 0);
  // Ein Chip, für den es nach einer neuen Suche nichts mehr gibt, zählt als "Alle"
  const shown = chips.some(([id]) => id === chip) ? chip : 'all';
  const all = shown === 'all';
  const hit = all ? topResult(term, { ...found, artists: found0 }) : null;
  const from = { label: 'Aus der Suche', name: term };
  return (
    <>
      {chips.length > 1 && (
        <div className="tabs shelf search-chips" role="group" aria-label="Suchergebnisse filtern">
          {[['all', 'Alle'], ...chips].map(([id, label]) => (
            <button key={id} aria-pressed={shown === id} onClick={() => setChip(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {all && spotifyFirst && fromSpotify}
      {all && spotifyFirst && <h2 className="section-title">In deiner Bibliothek</h2>}
      {/* PC: Top-Ergebnis und Songs nebeneinander (pages-polish.css); auf Handy und Tablet ist die Hülle unsichtbar */}
      <div className={hit && songs.length > 0 ? 'search-top has-songs' : 'search-top'}>
        {hit && (
          <>
            <h2 className="section-title">Top-Ergebnis</h2>
            <TopResult hit={hit} term={term} songs={songs} open={open} />
          </>
        )}
        {(all || shown === 'songs') && songs.length > 0 && (
          <>
            <h2 className="section-title">Songs</h2>
            <TrackList items={all ? songs.slice(0, 4) : songs} context={all ? songs : undefined} showAlbum from={from} />
          </>
        )}
      </div>
      {(all || shown === 'artists') && artists.length > 0 && (
        <Block all={all} title="Künstler">
          {all ? <ArtistRow artists={artists} open={open} /> : <ArtistGrid artists={artists} open={open} />}
        </Block>
      )}
      {(all || shown === 'albums') && albums.length > 0 && (
        <Block all={all} title="Alben">
          <AlbumGrid albums={albums} open={open} swipe={all} />
        </Block>
      )}
      {(all || shown === 'playlists') && playlists.length > 0 && (
        <Block all={all} title="Playlists">
          <PlaylistRow lists={playlists} open={open} />
        </Block>
      )}
      {all && !spotifyFirst && fromSpotify}
      <RequestHint onRequest={onRequest} />
    </>
  );
}

// Ein öffentliches Cover (Spotify, Apple Music) für ein Album, das in Jellyfin keins hat
function usePublicCover(artist, album, wanted) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    setUrl(null);
    if (!wanted || isNative || !artist || !album) return undefined;
    let alive = true;
    api(`/covers/find?${new URLSearchParams({ artist, album, title: '' })}`)
      .then((data) => alive && setUrl(data?.url || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [artist, album, wanted]);
  return url;
}

function AlbumDetail({ id, open, preview }) {
  const { data, error } = useLoad(
    () => loadAlbum(id),
    [id],
    () => peekAlbum(id)
  );
  const artistId = data?.[0].AlbumArtists?.[0]?.Id;
  const more = useLoad(
    () => (artistId ? jf('Items', { albumArtistIds: artistId, includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending', limit: 13 }) : Promise.resolve({ Items: [] })),
    [artistId]
  );
  // Vor jedem frühen return: Hooks laufen bei jedem Aufruf in derselben Reihenfolge
  const head = data?.[0];
  const publicCover = usePublicCover(head?.AlbumArtists?.[0]?.Name || head?.AlbumArtist, head?.Name, Boolean(head) && !imageOf(head));
  // Farbverlauf oben wie bei Spotify (am Handy, siehe phone.css)
  const tint = useTint(head ? imageOf(head) : preview?.imageId);
  const [headRef, past] = useHeadPast();
  // Spalte „Wiedergaben“: gezählt wie die Statistik (server/music.js /plays), nicht Jellyfins doppelt zählendes PlayCount
  const trackIds = data ? data[1].Items.map((t) => t.Id).join(',') : '';
  // Nach jedem zu Ende gehörten Titel steigt die Zahl sofort (heardPlays.js)
  const heard = useHeardPlays(trackIds);
  // Aus dem Raster geöffnet sind Bild und Name schon bekannt: Der Kopf steht sofort, der Rest lädt nach
  if (!data && (error || !preview?.name)) return <Status error={error} />;
  const [album, tracks] = data ? [data[0], data[1].Items] : [{ Name: preview.name }, []];
  const minutes = Math.round(tracks.reduce((sum, t) => sum + (t.RunTimeTicks || 0), 0) / 600000000);
  const artist = album.AlbumArtists?.[0];
  const discs = [...new Set(tracks.map((t) => t.ParentIndexNumber ?? 1))];
  const others = (more.data?.Items || []).filter((a) => a.Id !== id).slice(0, 12);
  // Abgespielt wird die Datei, wie sie auf dem Server liegt; haben alle Titel dasselbe Format, steht es im Kopf
  const formats = [...new Set(tracks.map((t) => sourceLine(t, false)).filter(Boolean))];
  return (
    <>
      <DetailBar title={album.Name} tint={tint} past={past} items={tracks} from={fromAlbum(id, album.Name)} />
      <div className="album-main" style={tintStyle(tint)}>
      {/* Der Kopf als Plattenhülle: großes Cover, der Titel in voller Display-Größe, der Künstler kursiv darunter
          und die Fakten in der Schrift für Daten (siehe .album-head in app.css) */}
      <header ref={headRef} className="detail album-head dd-head" style={ddStyle(tint, head ? imageOf(head) : preview?.imageId)}>
        {/* Am Touch-Tablet 480: Bei dichtem Bildschirm (2,25) wird so ein 640-px-Bild für die 232 CSS-px des Kopfes angefragt, nicht eins mit 960 px (pixels() in api.js) */}
        {/* Klick aufs Cover zeigt es groß (CoverZoom.jsx) */}
        <ZoomableCover id={data ? imageOf(album) || publicCover : preview.imageId} size={data ? (touchWide() ? 480 : 640) : 360} label={`Cover von ${album.Name || 'diesem Album'} groß anzeigen`} />
        <div>
          <p className="dd-kind">Album</p>
          <h1 className={[album.Name?.length > 34 && 'long', titleStep(album.Name)].filter(Boolean).join(' ') || undefined}>{album.Name}</h1>
          {/* PC: Meta-Zeile wie bei Spotify (Künstler • Jahr • Titel, Dauer); .album-by und .album-facts gelten am Handy */}
          <p className="dd-meta">
            {artist ? (
              <button className="link" onClick={() => open({ type: 'artist', id: artist.Id, name: artist.Name })}>{artist.Name}</button>
            ) : (
              album.AlbumArtist && <span>{album.AlbumArtist}</span>
            )}
            {data && album.ProductionYear && <> • {album.ProductionYear}</>}
            {data && <> • {tracks.length} Titel, {lengthText(tracks)}</>}
          </p>
          {(artist || album.AlbumArtist) && (
            <p className="album-by">
              von{' '}
              {artist ? (
                <button className="link" onClick={() => open({ type: 'artist', id: artist.Id, name: artist.Name })}>
                  <em>{artist.Name}</em>
                </button>
              ) : (
                <em>{album.AlbumArtist}</em>
              )}
            </p>
          )}
          <p className="album-facts mono">{['Album', data && album.ProductionYear, data && `${tracks.length} Titel`, data && `${minutes} Min.`].filter(Boolean).join(' · ')}</p>
          {formats.length === 1 && <p className="detail-source mono">Originaldatei · {formats[0]}</p>}
          <PlayButtons
            items={tracks}
            radioId={id}
            from={fromAlbum(id, album.Name)}
            pin={data && { type: 'album', id, name: album.Name, imageId: imageOf(album) || null, sub: ['Album', artist?.Name || album.AlbumArtist].filter(Boolean).join(' · ') }}
            download={data && { type: 'album', id, name: album.Name, imageId: imageOf(album) || null, sub: ['Album', artist?.Name || album.AlbumArtist].filter(Boolean).join(' · ') }}
            extra={<TrackViewMenu />}
          />
        </div>
      </header>
      {!data && <Status />}
      {discs.length > 1 ? (
        discs.map((disc) => (
          <section key={disc}>
            <h2 className="disc-title">CD {disc}</h2>
            <TrackList items={tracks.filter((t) => (t.ParentIndexNumber ?? 1) === disc)} context={tracks} numbered table view plays={heard} from={fromAlbum(id, album.Name)} />
          </section>
        ))
      ) : (
        data && (tracks.length ? <TrackList items={tracks} numbered table view plays={heard} from={fromAlbum(id, album.Name)} /> : <p className="widget-note">In diesem Album sind keine Titel.</p>)
      )}
      </div>
      {others.length > 0 && (
        <>
          <h2 className="section-title">Mehr von {artist.Name}</h2>
          <AlbumGrid albums={others} open={open} swipe />
        </>
      )}
    </>
  );
}

// Zählzeile im Künstlerkopf, z. B. „3 Alben · 1 Single oder EP“. Liefert die Teile als Liste; die Aufrufer fügen sie
// mit ihrem Trennzeichen zusammen. Eine leere Liste heißt: keine Zeile zeigen.
function artistCounts(albums, singles) {
  // Nullen fallen weg; bei reinen Gastauftritten (beides 0) gibt es keine Zeile
  return [
    albums > 0 && `${albums} ${albums === 1 ? 'Album' : 'Alben'}`,
    singles > 0 && (singles === 1 ? '1 Single oder EP' : `${singles} Singles und EPs`),
  ].filter(Boolean);
}

function ArtistDetail({ id, name, open, preview }) {
  const player = usePlayerActions();
  const narrow = useNarrow();
  const { data, error } = useLoad(
    () =>
      Promise.all([
        jf(`Items/${id}`),
        jf('Items', { artistIds: id, includeItemTypes: 'Audio', recursive: true, sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: 10 }),
        jf('Items', { albumArtistIds: id, includeItemTypes: 'MusicAlbum', recursive: true, fields: 'ChildCount', sortBy: 'ProductionYear,SortName', sortOrder: 'Descending' }),
        jf(`Artists/${id}/Similar`, { limit: 10 }).catch(() => ({ Items: [] })),
      ]).then(async (all) => {
        // Kennt Jellyfin keine Ähnlichen, gelten Künstler aus denselben Genres der Bibliothek
        const genres = (all[0].GenreItems || []).slice(0, 3).map((g) => g.Id);
        if (!all[3].Items.some((a) => a.Id !== id && a.Name !== all[0].Name) && genres.length) {
          all[3] = await jf('Artists/AlbumArtists', { genreIds: genres.join(','), limit: 14 }).catch(() => ({ Items: [] }));
        }
        return all;
      }),
    [id]
  );
  // Handy: gewählte Art der Diskografie, aufgeklappte Beliebt-Liste und aufgeklappte Biografie
  const [disco, setDisco] = useState(null);
  const [moreTop, setMoreTop] = useState(false);
  const [bioOpen, setBioOpen] = useState(false);
  // Ohne eigenes Bild steht das Cover des neuesten Albums im Kopf
  const art = data ? (imageOf(data[0]) ? { id: data[0].Id, round: true } : { id: data[2].Items.map(imageOf).find(Boolean) || null, round: false }) : { id: preview?.imageId || null, round: true };
  const tint = useTint(art.id);
  const [headRef, past] = useHeadPast();
  const [problem, setProblem] = useState(null);
  const [shuffle, toggleShuffle] = useShuffle();
  const playAll = async () => {
    setProblem(null);
    try {
      const songs = await jf('Items', { albumArtistIds: id, includeItemTypes: 'Audio', recursive: true, sortBy: 'Album,' + TRACK_SORT, limit: 500 });
      player.playTracks(songs.Items.map(toTrack), 0, { shuffle, from: fromArtist(id, artist.Name || name) });
    } catch (err) {
      setProblem(err.message);
    }
  };
  if (!data && (error || !preview?.name)) return <Status error={error} />;
  const [artist, top, albumData, similar] = data || [{ Name: preview.name }, { Items: [] }, { Items: [] }, { Items: [] }];
  // Jellyfin unterscheidet Alben und Singles nicht – bis drei Titel gilt hier als Single oder EP
  const albums = albumData.Items.filter((a) => (a.ChildCount ?? 99) > 3);
  const singles = albumData.Items.filter((a) => (a.ChildCount ?? 99) <= 3);
  const played = top.Items.filter((t) => t.UserData?.PlayCount > 0).slice(0, 5);
  // Jellyfin führt manche Künstler doppelt – auch der Namensvetter gehört nicht in die eigene Liste
  const others = similar.Items.filter((a) => a.Id !== id && a.Name !== artist.Name).slice(0, narrow ? 10 : 8);
  // Handy: Beliebt (5, aufklappbar auf 10), Diskografie mit Chips, Biografie
  const popular = top.Items.slice(0, moreTop ? 10 : 5);
  const kinds = [
    ['albums', 'Alben', albums],
    ['singles', 'Singles und EPs', singles],
  ].filter(([, , list]) => list.length);
  const kind = kinds.find(([key]) => key === disco) || kinds[0];
  const bio = String(artist.Overview || '').replace(/<[^>]*>/g, '').trim();
  const photo = data ? imageOf(artist) : art.id;
  const pin = data && { type: 'artist', id, name: artist.Name || name, imageId: imageOf(artist) || null, sub: 'Künstler' };
  return (
    <>
      <DetailBar title={artist.Name || name} tint={tint} past={past} from={fromArtist(id, artist.Name || name)} onPlay={playAll} />
      <header ref={headRef} className={(art.id ? (art.round ? 'detail tinted artist' : 'detail tinted') : 'detail tinted plain') + ' dd-head' + (data && !photo ? ' no-photo' : '')} style={ddStyle(tint, art.id)}>
        {/* Immer dieselbe Größe: Mit 360 beim Laden und 520 danach war es eine neue Adresse, das Bild lud neu und
            der Kreis stand kurz leer */}
        {art.id && <Cover id={art.id} size={520} eager />}
        <div>
          <p className="dd-kind">Künstler</p>
          <h1 className={titleStep(artist.Name || name)}>{artist.Name || name}</h1>
          {data && artistCounts(albums.length, singles.length).length > 0 && (
            <p className="dd-meta">
              {artistCounts(albums.length, singles.length).join(' • ')}
            </p>
          )}
          <p className="detail-meta">
            {['Künstler', ...(data ? artistCounts(albums.length, singles.length) : [])].join(' · ')}
          </p>
          <div className="actions">
            <PlayButton from={fromArtist(id, artist.Name || name)} start={playAll} text="Alles abspielen" />
            <ShuffleButton on={shuffle} onClick={toggleShuffle} />
            {/* Wie Folgen bei Spotify: der Künstler kommt in die Bibliothek */}
            {pin && <LibraryButton entry={pin} />}
            <button className="secondary" onClick={() => player.startRadio(id)} title="Ähnliche Titel abspielen" aria-label="Radio">
              <Icon name="radio" size={16} /> <span className="btn-text">Radio</span>
            </button>
          </div>
          {problem && <p className="error" role="alert">{problem}</p>}
        </div>
      </header>
      {!data && <Status />}
      {narrow && popular.length > 0 && (
        <>
          <h2 className="section-title">Beliebt</h2>
          <TrackList items={popular} showAlbum showPlays={popular.some((t) => t.UserData?.PlayCount > 0)} from={fromArtist(id, artist.Name || name)} />
          {top.Items.length > 5 && (
            <button className="ghost artist-more" onClick={() => setMoreTop(!moreTop)} aria-expanded={moreTop}>
              {moreTop ? 'Weniger anzeigen' : 'Mehr anzeigen'}
            </button>
          )}
        </>
      )}
      {!narrow && played.length > 0 && (
        <>
          <h2 className="section-title">Von dir am meisten gehört</h2>
          <TrackList items={played} showAlbum showPlays table from={fromArtist(id, artist.Name || name)} />
        </>
      )}
      {narrow && kind && (
        <>
          <h2 className="section-title">Diskografie</h2>
          {kinds.length > 1 && (
            <div className="tabs shelf" role="group" aria-label="Diskografie filtern">
              {kinds.map(([key, label]) => (
                <button key={key} aria-pressed={kind[0] === key} onClick={() => setDisco(key)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <AlbumGrid key={kind[0]} albums={kind[2]} open={open} swipe />
        </>
      )}
      {!narrow && albums.length > 0 && (
        <>
          <h2 className="section-title">Alben</h2>
          <AlbumGrid albums={albums} open={open} />
        </>
      )}
      {!narrow && singles.length > 0 && (
        <>
          <h2 className="section-title">Singles und EPs</h2>
          <AlbumGrid albums={singles} open={open} />
        </>
      )}
      {data && (
        <Suspense fallback={null}>
          <MissingAlbums key={id} artist={artist.Name || name} have={albumData.Items.map((a) => a.Name)} />
        </Suspense>
      )}
      {others.length > 0 && (
        <>
          <h2 className="section-title">{narrow ? 'Fans mögen auch' : 'Ähnliche Künstler'}</h2>
          {narrow ? <ArtistRow artists={others} open={open} /> : <ArtistGrid artists={others} open={open} />}
        </>
      )}
      {narrow && bio && (
        <>
          <h2 className="section-title">Über</h2>
          <div className={bioOpen ? 'artist-about open' : 'artist-about'}>
            {imageOf(artist) && <Cover id={artist.Id} size={520} />}
            <p>{bio}</p>
            {bio.length > 180 && (
              <button className="ghost" onClick={() => setBioOpen(!bioOpen)} aria-expanded={bioOpen}>
                {bioOpen ? 'Weniger anzeigen' : 'Mehr anzeigen'}
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}

// Importierte Playlist in ihrer ursprünglichen Reihenfolge: was in der Bibliothek fehlt, steht als Platzhalter
// an seinem Platz; was später in Jellyfin dazukam, hängt am Ende.
function withMissing(tracks, wanted) {
  if (!wanted.length) return tracks;
  const waiting = new Map();
  for (const track of tracks) {
    if (waiting.has(track.Id)) waiting.get(track.Id).push(track);
    else waiting.set(track.Id, [track]);
  }
  const rows = [];
  const used = new Set();
  for (const entry of wanted) {
    const track = entry.id ? waiting.get(entry.id)?.shift() : null;
    if (track) {
      rows.push(track);
      used.add(track);
    } else if (!entry.id) rows.push({ Missing: true, Name: entry.title, Artist: entry.artist });
  }
  return rows.concat(tracks.filter((track) => !used.has(track)));
}

// Umbenennen und Löschen einer Playlist, jeweils mit eigener Rückfrage
function PlaylistEdit({ id, name, mode, onRenamed, onDeleted, onClose }) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (work) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const rename = (e) => {
    e.preventDefault();
    run(async () => {
      const result = await api(`/music/playlists/${id}/rename`, { method: 'POST', body: { name: value } });
      playlistsChanged({ id, name: result.name });
      onRenamed(result.name);
    });
  };
  const remove = () =>
    run(async () => {
      await api(`/music/playlists/${id}`, { method: 'DELETE' });
      playlistsChanged({ id, deleted: true });
      onDeleted();
    });

  return (
    <Dialog className="picker" label={mode === 'rename' ? 'Playlist umbenennen' : 'Playlist löschen'} onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        {mode === 'rename' ? (
          <>
            <h2>Playlist umbenennen</h2>
            <form onSubmit={rename}>
              <label>
                Name
                <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} autoFocus required />
              </label>
              <button className="secondary" disabled={busy || !value.trim() || value.trim() === name}>
                Umbenennen
              </button>
            </form>
          </>
        ) : (
          <>
            <h2>„{name}“ löschen?</h2>
            <p className="dim">Die Playlist verschwindet aus Jellyfin. Die Titel selbst bleiben in deiner Bibliothek. Das lässt sich nicht rückgängig machen.</p>
            <button className="secondary danger" onClick={remove} disabled={busy}>
              Playlist löschen
            </button>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="ghost" onClick={onClose}>
          Abbrechen
        </button>
      </div>
    </Dialog>
  );
}

// Sortierung der Playlist-Ansicht (nur die Anzeige; die Playlist selbst in Jellyfin bleibt, wie sie ist).
// Jellyfin liefert für Playlist-Einträge kein Datum, wann ein Titel zur Playlist kam (DateCreated wäre das Datum
// in der Bibliothek), darum gibt es "Hinzugefügt" hier nicht. Gemerkt pro Playlist: musikapp.playlistSort.<id>
const PLAYLIST_SORTS = {
  custom: { label: 'Eigene Reihenfolge' },
  title: { label: 'Titel', get: (t) => t.Name || '' },
  artist: { label: 'Künstler', get: (t) => t.Artists?.[0] || t.AlbumArtist || '' },
  album: { label: 'Album', get: (t) => t.Album || '' },
  duration: { label: 'Dauer', get: (t) => t.RunTimeTicks || 0 },
};
const playlistSortKey = (id) => `musikapp.playlistSort.${id}`;
function readPlaylistSort(id) {
  try {
    const saved = JSON.parse(localStorage.getItem(playlistSortKey(id)) || 'null');
    if (saved && saved.by in PLAYLIST_SORTS && saved.by !== 'custom') return { id, by: saved.by, desc: Boolean(saved.desc) };
  } catch {
    // Kein Speicher oder kaputter Wert: Eigene Reihenfolge
  }
  return { id, by: 'custom', desc: false };
}
function sortPlaylistRows(rows, { by, desc }) {
  const sort = PLAYLIST_SORTS[by];
  if (by === 'custom' || !sort?.get) return rows;
  const present = rows.filter((item) => !item.Missing);
  const key = sort.get;
  const text = (t) => `${t.Name || ''}`;
  const sorted = present
    .map((item, n) => ({ item, n }))
    .sort((a, b) => {
      const x = key(a.item);
      const y = key(b.item);
      let c = typeof x === 'number' ? x - y : DE.compare(x, y);
      // Bei Gleichstand (außer beim Titel selbst): nach Titel, am Ende die bisherige Reihenfolge
      if (!c && by !== 'title') c = DE.compare(text(a.item), text(b.item));
      if (!c) return a.n - b.n;
      return desc ? -c : c;
    })
    .map((entry) => entry.item);
  // Fehlende Titel (nicht in der Bibliothek) stehen immer am Ende
  return sorted.concat(rows.filter((item) => item.Missing));
}

const sameJson = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
// Gleicher Titel wie zuvor? (flach, bei verschachtelten Werten per JSON)
function sameItem(a, b) {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => Object.is(a[k], b[k]) || (typeof a[k] === 'object' && a[k] && typeof b[k] === 'object' && JSON.stringify(a[k]) === JSON.stringify(b[k])));
}
// Neue Antwort der Playlist: unveränderte Einträge behalten ihr altes Objekt, und ändert sich gar nichts, bleibt das
// ganze alte Ergebnis. So zeichnen sich nach einem stillen Neuladen weder die gemerkten Zeilen noch die Sortierung neu.
function settlePlaylist(prev, list, wanted) {
  if (!prev) return { ...list, wanted };
  const before = prev.Items || [];
  const old = new Map(before.map((item) => [item.PlaylistItemId || item.Id, item]));
  const Items = (list.Items || []).map((item) => {
    const hit = old.get(item.PlaylistItemId || item.Id);
    return hit && sameItem(hit, item) ? hit : item;
  });
  const others = Object.keys(list).filter((k) => k !== 'Items');
  const same =
    wanted === prev.wanted &&
    Items.length === before.length &&
    Items.every((item, n) => item === before[n]) &&
    others.length === Object.keys(prev).length - 2 &&
    others.every((k) => Object.is(list[k], prev[k]));
  return same ? prev : { ...list, Items, wanted };
}

// imageId: das eigene Bild der Playlist aus dem Raster; ohne eines setzt sich der Kopf aus Covern der Titel zusammen
function PlaylistDetail({ id, name: initialName, imageId }) {
  const [name, setName] = useState(initialName);
  const [editing, setEditing] = useState(null); // 'rename' | 'delete'
  const [problem, setProblem] = useState(null);
  const [note, setNote] = useState(null);
  const [searching, setSearching] = useState(false);
  // Anfragen bei Lidarr: wie weit (done von total), null wenn nichts läuft
  const [asking, setAsking] = useState(null);
  // Änderungen von außen (Bearbeiten, Titel hinzufügen, Auswahl): Name übernehmen, bei Löschen zurück, sonst gebündelt
  // still neu laden (nur wenn es diese Playlist trifft). Die Wunschliste des Imports (/import/lists) holt nur ein
  // Ereignis ohne Kennung (etwa der Import) oder "Fehlende suchen" neu; wantedStale zählt das hoch.
  const wantedCache = useRef(null); // { id, items, token }
  const wantedStale = useRef(0);
  const version = usePlaylistsVersion((e) => {
    const d = e.detail;
    if (d?.id && d.id !== id) return false;
    if (d?.deleted) {
      window.history.back();
      return false;
    }
    if (d?.name) setName(d.name);
    if (!d?.id) wantedStale.current += 1;
    return true;
  });
  // Die Playlist selbst: Beschreibung und eigenes Bild (kann sich im Bearbeiten ändern)
  const info = useLoad(() => playlistInfo(id), [id], () => peekPlaylistInfo(id), version, () => peekPlaylistInfoSync(id));
  const description = info.data?.Overview?.trim();
  const ownImage = info.data ? (info.data.ImageTags?.Primary ? id : null) : imageId;
  const last = useRef(null); // { id, data }
  const { data, error } = useLoad(
    () => {
      const token = wantedStale.current;
      const known = wantedCache.current;
      const reuse = known && known.id === id && known.token === token;
      return Promise.all([loadPlaylist(id), reuse ? known : api(`/import/lists/${id}`).catch(() => null)]).then(([list, wanted]) => {
        // Scheitert die Abfrage der Wunschliste, gilt die zuletzt bekannte
        let items = wanted ? wanted.items || [] : knownWanted(id);
        if (!reuse && wanted) {
          const prev = wantedCache.current;
          if (prev && prev.id === id && sameJson(prev.items, items)) items = prev.items;
          wantedCache.current = { id, items, token };
          noteAccess(id, wanted);
        }
        items = steadyWanted(id, items);
        return settlePlaylist(last.current?.id === id ? last.current.data : null, list, items);
      });
    },
    [id],
    () =>
      peekPlaylist(id).then(
        (list) =>
          list &&
          api(`/import/lists/${id}`)
            .catch(() => ({ items: [] }))
            .then((wanted) => {
              noteAccess(id, wanted);
              return { ...list, wanted: steadyWanted(id, wanted.items || []) };
            })
      ),
    version,
    // Im Arbeitsspeicher (api.js, vorgeladen von warmPlaylists.js): die Zeilen stehen schon im ersten Zeichnen
    () => {
      const list = peekPlaylistSync(id);
      return list && { ...list, wanted: knownWanted(id) };
    }
  );
  if (data) last.current = { id, data };
  // Beim Neuladen nach einer Änderung bleibt die bisherige Liste stehen, statt kurz zu verschwinden
  const shown = data || (last.current?.id === id ? last.current.data : null);
  const art = useMemo(() => artOf(shown?.Items), [shown]);
  const tint = useTint(ownImage || art);
  const [headRef, past] = useHeadPast();
  // Spalte „Wiedergaben“ (nur wenn eingeschaltet, trackView.jsx): gezählt wie die Statistik, wie auf Albumseiten.
  // Der Server nimmt höchstens 300 Titel; bei längeren Playlists bleiben die Zellen danach leer.
  const playlistColumns = useTrackView('playlist');
  const narrowPage = useNarrow();
  const playsShown = playlistColumns.plays && !narrowPage;
  const playIds = playsShown && shown ? shown.Items.filter((item) => item.Type === 'Audio').slice(0, 300).map((item) => item.Id).join(',') : '';
  const heard = useHeardPlays(playIds);
  const [query, setQuery] = useState('');
  // Sortierung: wechselt die Playlist, wird die gemerkte der neuen gelesen
  const [sortState, setSortState] = useState(() => readPlaylistSort(id));
  const sort = sortState.id === id ? sortState : readPlaylistSort(id);
  const chooseSort = (by) => {
    // Dieselbe Sortierung noch einmal: Richtung drehen
    const next = by === 'custom' ? { id, by, desc: false } : { id, by, desc: sort.by === by ? !sort.desc : false };
    setSortState(next);
    try {
      if (next.by === 'custom') localStorage.removeItem(playlistSortKey(id));
      else localStorage.setItem(playlistSortKey(id), JSON.stringify({ by: next.by, desc: next.desc }));
    } catch {
      // Ohne Speicher gilt die Wahl nur, bis die Seite schließt
    }
  };
  // Sortieren und Platzhalter einfügen kostet bei 5000 Titeln: nur neu, wenn sich Daten oder Sortierung ändern
  const view = useMemo(() => {
    if (!shown) return null;
    const rows = sortPlaylistRows(withMissing(shown.Items.filter((item) => item.Type === 'Audio'), shown.wanted), { by: sort.by, desc: sort.desc });
    const tracks = rows.filter((item) => !item.Missing);
    return { rows, tracks, missing: rows.length - tracks.length };
  }, [shown, sort.by, sort.desc]);
  const listItems = useMemo(() => (view ? (query ? view.rows.filter((item) => matchesQuery(item, query)) : view.rows) : null), [view, query]);
  if (!shown) return <Status error={error} />;
  // Angezeigte Reihenfolge: Abspielen (Knopf oben und ab einer Zeile) und Suche folgen ihr. Entfernen trifft den
  // Eintrag über item.PlaylistItemId und bleibt deshalb bei jeder Sortierung richtig; Umsortieren per Ziehen gibt es
  // in dieser Ansicht nicht.
  const { rows, tracks, missing } = view;
  // Sucht die fehlenden Titel noch einmal in der Bibliothek und ergänzt, was inzwischen da ist
  const retry = async () => {
    setProblem(null);
    setNote(null);
    setSearching(true);
    try {
      const find = matcher(await loadLibrary(true));
      const present = new Set(tracks.map((item) => item.Id));
      const wanted = shown.wanted.map((entry) => {
        const hit = entry.id ? null : find(entry);
        return hit?.exact && !present.has(hit.track.id) ? { ...entry, id: hit.track.id } : entry;
      });
      const ids = [...new Set(wanted.filter((entry, i) => entry.id && !shown.wanted[i].id).map((entry) => entry.id))];
      if (ids.length) {
        for (let i = 0; i < ids.length; i += 200) await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: ids.slice(i, i + 200) } });
        await api(`/import/lists/${id}`, { method: 'PUT', body: { items: wanted } });
        wantedStale.current += 1;
        playlistsChanged({ id });
      }
      setNote(ids.length ? (ids.length === 1 ? '1 Titel ist jetzt da und wurde ergänzt.' : `${ids.length} Titel sind jetzt da und wurden ergänzt.`) : 'Von den fehlenden Titeln ist noch keiner in der Bibliothek.');
    } catch (err) {
      setProblem(err.message);
    }
    setSearching(false);
  };
  // Alle fehlenden Titel bei Lidarr anfragen: Der Server findet je Titel das Album und fragt es an (requests.js);
  // dasselbe Album nur einmal. Was Lidarr lädt, kommt nach und nach; dann ergänzt "Fehlende erneut suchen".
  const requestMissing = async () => {
    setProblem(null);
    setNote(null);
    const list = shown.wanted.filter((entry) => !entry.id);
    const albums = new Set();
    let missed = 0;
    setAsking({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      try {
        const answer = await api('/requests/track', { method: 'POST', body: { artist: entry.artist, title: entry.title, album: entry.album || '' } });
        if (answer.ok) albums.add(answer.album);
        else missed += 1;
      } catch (err) {
        if (err.status === 409) {
          setProblem('Lidarr ist nicht eingerichtet. Verbinden geht unter Anfragen.');
          break;
        }
        missed += 1;
      }
      setAsking({ done: i + 1, total: list.length });
    }
    setAsking(null);
    const asked = albums.size === 1 ? '1 Album bei Lidarr angefragt' : `${albums.size} Alben bei Lidarr angefragt`;
    setNote(`${asked}${missed ? `, zu ${missed} Titeln kennt Lidarr kein Album` : ''}. Was geladen ist, holt „Fehlende erneut suchen“ in die Playlist.`);
  };
  const remove = async (item) => {
    setProblem(null);
    try {
      await api(`/music/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: [item.PlaylistItemId] } });
      playlistsChanged({ id });
      // Rückgängig legt den Titel wieder an, allerdings am Ende der Playlist
      noticeAction(`„${item.Name}“ entfernt`, 'Rückgängig', async () => {
        try {
          await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: [item.Id] } });
          playlistsChanged({ id });
        } catch (err) {
          notice(err.message);
        }
      });
    } catch (err) {
      setProblem(err.message);
    }
  };
  return (
    <>
      <DetailBar title={name} tint={tint} past={past} items={tracks} from={fromPlaylist(id, name)} />
      <header ref={headRef} className="detail tinted dd-head" style={{ ...tintStyle(tint), ...ddStyle(tint, ownImage || art) }}>
        {/* Wie bei Spotify: Suche in der Playlist über dem Cover (nur am Handy, siehe phone.css) */}
        {rows.length > 8 && (
          <label className="list-filter">
            <Icon name="search" size={18} />
            <input className="bare" type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="In Playlist suchen" aria-label="In Playlist suchen" />
          </label>
        )}
        {ownImage ? <ZoomableCover id={ownImage} size={520} label={`Cover von ${name} groß anzeigen`} /> : art.length > 0 ? <ListArt ids={art} /> : <span className="mix-art list-art pm-art empty pm-art-head"><Icon name="musik" size={48} /></span>}
        <div>
          <p className="dd-kind">Playlist</p>
          <h1 className={titleStep(name)}>{name}</h1>
          {description && <p className="pm-desc">{description}</p>}
          <p className="dd-meta">
            {tracks.length} Titel{tracks.length > 0 && `, ${lengthText(tracks)}`}{missing > 0 && ` • ${missing} nicht vorhanden`}
          </p>
          <p className="detail-meta">
            Playlist · {tracks.length} Titel{tracks.length > 0 && ` · ${lengthText(tracks)}`}{missing > 0 && ` · ${missing} nicht vorhanden`}
          </p>
          <PlayButtons
            items={tracks}
            from={fromPlaylist(id, name)}
            pin={{ type: 'playlist', id, name, imageId: ownImage || null, sub: `Playlist · ${tracks.length} Titel` }}
            download={{ type: 'playlist', id, name, imageId: ownImage || null, sub: `Playlist · ${tracks.length} Titel` }}
            extra={
              <>
                <button className="secondary pm-act" onClick={() => editPlaylist({ id, name, imageId: ownImage || null })} aria-label="Bearbeiten" title="Bearbeiten">
                  <Icon name="edit" size={16} /> <span className="btn-text">Bearbeiten</span>
                </button>
                <button className="secondary pm-act" onClick={() => addSongs({ id, name })} aria-label="Titel hinzufügen" title="Titel hinzufügen">
                  <Icon name="plus" size={16} /> <span className="btn-text">Titel hinzufügen</span>
                </button>
                <TrackViewMenu kind="playlist" />
              </>
            }
            more={
              <>
                <ShareItem target={{ type: 'playlist', id, name }} />
                <button role="menuitem" onClick={() => setEditing('rename')}>Playlist umbenennen</button>
                <button role="menuitem" onClick={() => setEditing('delete')}>Playlist löschen</button>
              </>
            }
          />
          {editing && (
            <PlaylistEdit
              id={id}
              name={name}
              mode={editing}
              onClose={() => setEditing(null)}
              onRenamed={(next) => {
                setName(next);
                setEditing(null);
              }}
              onDeleted={() => {
                setEditing(null);
                window.history.back();
              }}
            />
          )}
          {/* Knopfreihe wie bei Spotify (Hinzufügen, Mixen …), hier mit den Aktionen der Playlist */}
          <div className="chip-actions">
            {missing > 0 && (
              <>
                <button className="chip-action" onClick={requestMissing} disabled={searching || Boolean(asking)}>
                  <Icon name="rdt" size={16} /> {asking ? `Frage an … ${asking.done}/${asking.total}` : 'Fehlende anfragen'}
                </button>
                {mayEdit(id) && (
                  <button className="chip-action" onClick={retry} disabled={searching || Boolean(asking)}>
                    <Icon name="search" size={16} /> {searching ? 'Suche …' : 'Fehlende suchen'}
                  </button>
                )}
              </>
            )}
            {rows.length > 1 && (
              <div className="pl-sort">
                <Menu label="Sortieren" icon="sort" text={`Sortieren: ${PLAYLIST_SORTS[sort.by].label}`} className="chip-action">
                  {Object.entries(PLAYLIST_SORTS).map(([by, { label }]) => (
                    <button key={by} role="menuitem" className={sort.by === by ? 'pl-sort-on' : undefined} aria-current={sort.by === by || undefined} onClick={() => chooseSort(by)}>
                      <span>{label}</span>
                      {sort.by === by && by !== 'custom' && (
                        <Icon name={sort.desc ? 'chevron-down' : 'chevron-up'} size={14} />
                      )}
                    </button>
                  ))}
                </Menu>
                {sort.by !== 'custom' && (
                  <button className="ghost pl-sort-dir" onClick={() => chooseSort(sort.by)} aria-label={sort.desc ? 'Absteigend, Richtung ändern' : 'Aufsteigend, Richtung ändern'} title="Richtung ändern">
                    <Icon name={sort.desc ? 'chevron-down' : 'chevron-up'} size={16} />
                  </button>
                )}
              </div>
            )}
          </div>
          {note && <p className="dim playlist-note" role="status">{note}</p>}
          {problem && <p className="error" role="alert">{problem}</p>}
        </div>
      </header>
      {rows.length === 0 ? (
        <div className="pm-empty">
          <button className="primary pm-round pm-empty-btn" onClick={() => addSongs({ id, name })}>
            <Icon name="plus" size={20} /> Titel hinzufügen
          </button>
        </div>
      ) : (
        <>
          <TrackList items={listItems} showAlbum table view="playlist" plays={heard} onRemove={remove} from={fromPlaylist(id, name)} />
        </>
      )}
      {tracks.length > 0 && !query && <PlaylistSuggestions key={id} id={id} have={tracks} />}
    </>
  );
}

// Die Favoriten als Playlist: eigene Seite mit Verlauf, Suche, Sortierung und Herunterladen wie jede andere. Nur was an
// einer Playlist selbst hängt (umbenennen, löschen, teilen, Titel hinzufügen), gibt es nicht: Der Inhalt sind die Herzen.
const FAVORITES_ENTRY = { type: 'favorites', id: 'favorites', name: 'Favoriten' };
const FAVORITES_DOWNLOAD = { type: 'favorites', id: null, name: 'Favoriten', sub: 'Favoriten' };
function FavoritesDetail() {
  const { toggleFavorite } = usePlayerActions();
  // Die Seite lädt bei jedem Öffnen; geändert wird sie auch durch jedes Herz und durch andere Geräte
  const changes = usePlaylistsVersion((e) => Boolean(e.detail?.favorites));
  const returns = useReturns(true);
  const { data, error } = useLoad(loadFavorites, [], peekFavorites, changes + returns);
  const [headRef, past] = useHeadPast();
  const [query, setQuery] = useState('');
  // Jellyfin merkt sich nicht, wann ein Herz dazukam: Statt einer eigenen Reihenfolge gilt „Titel“
  const [stored, setSort] = useState(() => readPlaylistSort('favorites'));
  const sort = stored.by === 'custom' ? { by: 'title', desc: false } : stored;
  const chooseSort = (by) => {
    const next = { id: 'favorites', by, desc: sort.by === by ? !sort.desc : false };
    setSort(next);
    try {
      localStorage.setItem(playlistSortKey('favorites'), JSON.stringify({ by: next.by, desc: next.desc }));
    } catch {
      // Ohne Speicher gilt die Wahl nur, bis die Seite schließt
    }
  };
  const rows = useMemo(() => (data ? sortPlaylistRows(data.Items, { by: sort.by, desc: sort.desc }) : null), [data, sort.by, sort.desc]);
  // Mosaik aus den Titeln, die oben in der Liste stehen: Jellyfins Reihenfolge (sortBy=SortName) ist nicht die
  // angezeigte, sonst zeigt das Bild Alben, die weiter unten liegen
  const art = useMemo(() => artOf(rows), [rows]);
  const tint = useTint(art);
  const listItems = useMemo(() => (rows ? (query ? rows.filter((item) => matchesQuery(item, query)) : rows) : null), [rows, query]);
  if (!rows) return <Status error={error} />;
  const remove = async (item) => {
    const track = toTrack(item);
    await toggleFavorite(track, false);
    noticeAction(`„${item.Name}“ entfernt`, 'Rückgängig', () => toggleFavorite(track, true));
  };
  return (
    <>
      <DetailBar title="Favoriten" tint={tint} past={past} items={rows} from={FAVORITES_FROM} />
      <header ref={headRef} className="detail tinted dd-head" style={{ ...tintStyle(tint), ...ddStyle(tint, art) }}>
        {rows.length > 8 && (
          <label className="list-filter">
            <Icon name="search" size={18} />
            <input className="bare" type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="In Playlist suchen" aria-label="In Playlist suchen" />
          </label>
        )}
        {art.length > 0 ? <ListArt ids={art} /> : <span className="mix-art list-art liked-art"><Icon name="heart-full" size={64} /></span>}
        <div>
          <p className="dd-kind">Playlist</p>
          <h1 className={titleStep('Favoriten')}>Favoriten</h1>
          <p className="dd-meta">
            {rows.length} Titel{rows.length > 0 && `, ${lengthText(rows)}`}
          </p>
          <p className="detail-meta">
            Playlist · {rows.length} Titel{rows.length > 0 && ` · ${lengthText(rows)}`}
          </p>
          <PlayButtons items={rows} from={FAVORITES_FROM} download={FAVORITES_DOWNLOAD} />
          {rows.length > 1 && (
            <div className="chip-actions">
              <div className="pl-sort">
                <Menu label="Sortieren" icon="sort" text={`Sortieren: ${PLAYLIST_SORTS[sort.by].label}`} className="chip-action">
                  {Object.entries(PLAYLIST_SORTS)
                    .filter(([by]) => by !== 'custom')
                    .map(([by, { label }]) => (
                      <button key={by} role="menuitem" className={sort.by === by ? 'pl-sort-on' : undefined} aria-current={sort.by === by || undefined} onClick={() => chooseSort(by)}>
                        <span>{label}</span>
                        {sort.by === by && <Icon name={sort.desc ? 'chevron-down' : 'chevron-up'} size={14} />}
                      </button>
                    ))}
                </Menu>
              </div>
            </div>
          )}
        </div>
      </header>
      {rows.length === 0 ? <Status empty="Noch keine Favoriten. Das Herz neben einem Titel merkt ihn hier vor." /> : <TrackList items={listItems} showAlbum table onRemove={remove} from={FAVORITES_FROM} />}
    </>
  );
}

// "Empfohlene Titel" unter der Playlist: zehn Titel aus Jellyfins Mix zur Playlist, ohne was schon drin ist
function PlaylistSuggestions({ id, have }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(() => new Set());
  const seen = useRef(new Set());
  const inList = useRef(new Set());
  inList.current = new Set(have.map((item) => item.Id));

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const mix = await jf(`Items/${id}/InstantMix`, { limit: 60 });
      const fit = mix.Items.filter((item) => item.Type === 'Audio' && !inList.current.has(item.Id));
      // Erst Neues; ist der Mix durch, darf sich etwas wiederholen
      const fresh = fit.filter((item) => !seen.current.has(item.Id));
      const pick = (fresh.length >= 10 ? fresh : fit).slice(0, 10);
      for (const item of pick) seen.current.add(item.Id);
      setRows(pick);
    } catch {
      setRows((now) => now || []);
    }
    setBusy(false);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const add = async (item) => {
    if (adding.has(item.Id)) return;
    tap();
    setAdding((now) => new Set(now).add(item.Id));
    try {
      await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: [item.Id] } });
      setRows((now) => now.filter((row) => row.Id !== item.Id));
      notice(`„${item.Name}“ hinzugefügt`);
      playlistsChanged({ id });
    } catch (err) {
      notice(err.message);
    }
    setAdding((now) => {
      const next = new Set(now);
      next.delete(item.Id);
      return next;
    });
  };

  const shown = rows?.filter((item) => !inList.current.has(item.Id));
  if (rows && !shown.length && !busy) return null;
  return (
    <section className="pm-sug" aria-label="Empfohlene Titel">
      <div className="pm-sug-head">
        <h2>Empfohlene Titel</h2>
        <button className="ghost pm-round" onClick={load} disabled={busy}>
          Aktualisieren
        </button>
      </div>
      {!rows ? (
        <p className="widget-note">Lädt …</p>
      ) : (
        <ul className={busy ? 'pm-sug-list busy' : 'pm-sug-list'}>
          {shown.map((item) => {
            const track = toTrack(item);
            return (
              <li key={item.Id}>
                <Cover id={track.imageId} size={96} />
                <span className="pm-sug-text">
                  <strong>{item.Name}</strong>
                  <small>{[track.artist, track.album].filter(Boolean).join(' · ')}</small>
                </span>
                <button className="pm-add" onClick={() => add(item)} disabled={adding.has(item.Id)} aria-label={`${item.Name} zur Playlist hinzufügen`} title="Hinzufügen">
                  <Icon name="plus" size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Ein Album, das nicht in der Bibliothek liegt (aus der Statistik, wenn nur Last.fm einen Titel kennt): Cover,
// Jahr und Titelliste aus dem Katalog von Apple Music (requests.js /lookup), darunter „Bei Lidarr anfragen“.
// Liegt das Album doch schon da, führt ein Knopf hin.
function WantedAlbum({ artist, title, album, open }) {
  const { data, error } = useLoad(() => api(`/requests/lookup?${new URLSearchParams({ artist: artist || '', title: title || '', album: album || '' })}`), [artist, title, album]);
  const name = data?.album || album;
  const owned = useLoad(
    () => (name ? jf('Items', { searchTerm: name, includeItemTypes: 'MusicAlbum', recursive: true, limit: 5 }) : Promise.resolve({ Items: [] })),
    [name]
  );
  const mine = owned.data?.Items.find((item) => item.Name.toLowerCase() === String(name).toLowerCase());
  const [asked, setAsked] = useState(null); // null | 'busy' | { ok, text }
  const ask = async () => {
    setAsked('busy');
    try {
      const answer = await api('/requests/track', { method: 'POST', body: { artist: data?.artist || artist, title: title || '', album: name || '' } });
      setAsked(
        answer.ok
          ? { ok: true, text: `„${answer.album}“ ist bei Lidarr angefragt. Es kommt in die Bibliothek, sobald Lidarr eine Quelle findet.` }
          : { ok: false, text: `${answer.reason || 'Lidarr kennt das Album nicht'}.` }
      );
    } catch (err) {
      setAsked({ ok: false, text: err.status === 409 ? 'Lidarr ist nicht eingerichtet.' : err.message });
    }
  };
  if (!data) return <Status error={error} />;
  if (!data.found) {
    return (
      <header className="detail plain">
        <div>
          <h1>{title || album}</h1>
          <p className="detail-meta">{artist}</p>
          <p className="widget-note">Zu diesem Titel ließ sich kein Album finden. Unter „Anfragen“ kannst du selbst bei Lidarr suchen.</p>
        </div>
      </header>
    );
  }
  const minutes = Math.round(data.tracks.reduce((sum, t) => sum + t.ms, 0) / 60000);
  return (
    <>
      <header className="detail album-head">
        {data.cover ? <img className="cover" src={data.cover} alt="" /> : <Cover id={null} size={360} />}
        <div>
          <h1 className={data.album.length > 34 ? 'long' : undefined}>{data.album}</h1>
          <p className="album-by">
            von <em>{data.artist}</em>
          </p>
          <p className="album-facts mono">{['Album', data.year, `${data.tracks.length} Titel`, `${minutes} Min.`].filter(Boolean).join(' · ')}</p>
          <p className="detail-source">Nicht in deiner Bibliothek</p>
          <div className="actions">
            {mine ? (
              <button className="primary" onClick={() => open({ type: 'album', id: mine.Id })}>
                <Icon name="album" size={16} /> <span className="btn-text">In deiner Bibliothek</span>
              </button>
            ) : (
              <button className="primary wanted-ask" onClick={ask} disabled={asked === 'busy' || asked?.ok}>
                <Icon name="rdt" size={16} /> <span className="btn-text">{asked === 'busy' ? 'Frage an …' : asked?.ok ? 'Angefragt' : 'Bei Lidarr anfragen'}</span>
              </button>
            )}
          </div>
          {asked && asked !== 'busy' && (
            <p className={asked.ok ? 'dim' : 'error'} role="status">
              {asked.text}
            </p>
          )}
        </div>
      </header>
      <ol className="tracks wanted-tracks">
        {data.tracks.map((track) => (
          <li key={`${track.disc}-${track.no}`} className={title && track.name.toLowerCase().startsWith(String(title).toLowerCase()) ? 'on' : undefined}>
            <div className="track">
              <span className="track-no mono">{track.no}</span>
              <span className="track-title">
                <strong>{track.name}</strong>
              </span>
              <span className="mono dim">{clock(track.ms / 1000)}</span>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

const SHORTCUTS = [
  ['Doppelklick', 'Titel abspielen (ein Klick wählt ihn aus)'],
  ['Strg / Umschalt + Klick', 'Mehrere Titel auswählen'],
  ['Strg + A', 'Alle Titel der Liste auswählen (Esc hebt die Auswahl auf)'],
  ['↑ / ↓ in einer Titelliste', 'Zum vorigen / nächsten Titel (mit Umschalt: Auswahl erweitern)'],
  ['Leertaste', 'Wiedergabe / Pause'],
  ['← / →', '10 Sekunden zurück / vor'],
  ['N / P', 'Nächster / vorheriger Titel'],
  ['Strg + ↑ / ↓', 'Lauter / leiser'],
  ['M', 'Stumm'],
  ['F', 'Laufenden Titel zu den Favoriten'],
  ['/', 'Suche'],
  ['Alt + ←', 'Eine Ebene zurück (auch die Zurück-Taste der Maus)'],
  ['Strg + K', 'Schnellsuche'],
  ['Strg + ,', 'Einstellungen'],
  ['Strg + 1 … 9', 'Bereich wechseln (Entdecken bis Spotify)'],
  ['Strg + F', 'Suche'],
  ['Strg + B', 'Seitenleiste ein- und ausblenden'],
  ['Strg + Plus / Minus / 0', 'Größer / kleiner / Originalgröße'],
  ['F11', 'Vollbild'],
];

function Shortcuts({ onClose }) {
  return (
    <Dialog className="picker" label="Tastenkürzel" onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        <h2>Tastenkürzel</h2>
        <dl className="shortcuts">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <p className="dim">Die Medientasten der Tastatur funktionieren ebenfalls.</p>
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}

const TABS = [
  ['discover', 'Entdecken'],
  ['library', 'Bibliothek'],
  ['stats', 'Statistik'],
  ['requests', 'Anfragen'],
];
// Die Leiste unten auf dem Handy, wie bei Spotify mit drei Bereichen; Statistik und Anfragen stehen im Menü oben
const PHONE_TABS = [
  ['discover', 'Start', 'start'],
  ['search', 'Suche', 'search'],
  ['library', 'Bibliothek', 'musik'],
];
// Überschrift oben auf dem Handy, solange keine Ebene geöffnet ist
const PHONE_TITLES = { discover: 'Start', library: 'Bibliothek', stats: 'Statistik', requests: 'Anfragen', friends: 'Freunde' };
const SHELVES = [
  ['albums', 'Alben'],
  ['artists', 'Künstler'],
  ['playlists', 'Playlists'],
  ['genres', 'Genres'],
];
// Chips über der Bibliothek am Handy, wie bei Spotify; ohne Chip ("all") und bei den ersten drei zeigt
// YourLibrary die Liste, Genres haben eine eigene Ansicht; die Favoriten öffnen sich als Playlist
const PHONE_SHELVES = [...LIB_FILTERS, ['genres', 'Genres']];
const LIST_SHELVES = ['all', 'playlists', 'albums', 'artists'];
// Seitenleiste am PC: Reiter und Regale als eine Liste, in der Reihenfolge von Strg+1 bis Strg+9.
// Spotify spielt nur das Programm am PC ab (siehe spotify.js).
const NAV = [
  [null, [['discover', 'Entdecken', 'compass']]],
  ['Bibliothek', [['albums', 'Alben', 'album'], ['artists', 'Künstler', 'artist'], ['playlists', 'Playlists', 'queue'], ['favorites', 'Favoriten', 'heart'], ['genres', 'Genres', 'tag']]],
  ['Gemeinsam', [['stats', 'Statistik', 'stats'], ['requests', 'Anfragen', 'rdt']]],
  ...(isNative ? [] : [['Streaming', [['spotify', 'Spotify', 'stream']]]]),
];
const AREAS = NAV.flatMap(([, areas]) => areas);
// Im Menü oben rechts heißen die Regale der Bibliothek nach ihrer großen Ansicht
const LIBRARY_PAGES = { albums: 'Alle Alben', artists: 'Alle Künstler', playlists: 'Alle Playlists', genres: 'Genres' };

// Seitenleiste am PC: "shown" breit mit Namen, "hidden" schmal wie die eingeklappte Bibliothek bei Spotify
// (nur Symbole und Cover). Der alte Name "hidden" bleibt, damit die gespeicherte Wahl gilt.
const SIDEBAR = [['shown'], ['hidden']];


function remembered(key, choices, fallback) {
  try {
    const value = localStorage.getItem(key);
    return choices.some(([id]) => id === value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ohne Speicher beginnt die App beim nächsten Mal auf dem ersten Reiter
  }
}

// Die Ansichten sind gemerkt: Tippen im Suchfeld, ein geöffnetes Menü oder ein Wechsel des Bereichs zeichnet nur
// den Rahmen neu, nicht jede einmal geöffnete Seite samt ihren Listen. Dafür bekommen sie von Music nur Werte
// und Funktionen, die zwischen zwei Durchläufen dieselben bleiben.
const DiscoverPane = memo(Discover);
const SearchHomePane = memo(SearchHome);
const LibraryPane = memo(YourLibrary);
const AlbumsPane = memo(Albums);
const ArtistsPane = memo(Artists);
const PlaylistsPane = memo(Playlists);
const GenresPane = memo(Genres);
// Selten geöffnete Seiten laden erst bei Bedarf und kurz nach dem Start im Leerlauf, damit der erste Klick sofort reagiert
const loadStats = () => import('./Stats.jsx');
const loadSettings = () => import('./Settings.jsx');
const loadSocial = () => import('./Social.jsx');
const Settings = lazy(loadSettings);
const Social = lazy(loadSocial);
const StatsPane = memo(lazy(loadStats));
// Ebenso selten gebrauchte Teile (je eigene Datei statt im Hauptchunk): Spotify-Ansichten, Anfragen, Last.fm-Vorschläge,
// Freunde, Import. Der große Player lädt in PlayerBar.jsx, die Fenster in App.jsx.
const loadSpotify = () => import('./Spotify.jsx');
const loadRequests = () => import('./Requests.jsx');
const loadLastfm = () => import('./Lastfm.jsx');
const loadImport = () => import('./Import.jsx');
const named = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })));
const SpotifyAlbum = named(loadSpotify, 'SpotifyAlbum');
const SpotifyHome = named(loadSpotify, 'SpotifyHome');
const SpotifyLiked = named(loadSpotify, 'SpotifyLiked');
const SpotifyPlaylist = named(loadSpotify, 'SpotifyPlaylist');
const SpotifySearch = named(loadSpotify, 'SpotifySearch');
const Requests = lazy(loadRequests);
const MissingAlbums = named(loadRequests, 'MissingAlbums');
const Recommendations = named(loadLastfm, 'Recommendations');
const ImportHost = lazy(loadImport);
const IMPORT_EVENTS = ['app:import-open'];
// Wie in Import.jsx: Das Fenster hört auf dieses Ereignis (Deferred reicht es nach dem Laden noch einmal weiter)
const openImport = () => window.dispatchEvent(new Event('app:import-open'));
const loadLibrary = (fresh) => loadImport().then((module) => module.loadLibrary(fresh));
// Gleiche Beschreibung wie sourceLine in NowPlaying.jsx, hier eine Kopie, damit Music nicht den ganzen großen Player in die Hauptdatei zieht
function sourceLine(item, withBitrate = true) {
  const source = item.MediaSources?.[0];
  const stream = source?.MediaStreams?.find((s) => s.Type === 'Audio');
  if (!source || !stream) return null;
  return [
    (stream.Codec || source.Container || '').toUpperCase(),
    stream.SampleRate && `${(stream.SampleRate / 1000).toLocaleString('de')} kHz`,
    stream.BitDepth && `${stream.BitDepth} Bit`,
    withBitrate && source.Bitrate && `${Math.round(source.Bitrate / 1000)} kbit/s`,
  ]
    .filter(Boolean)
    .join(' · ');
}
// Nach dem Start einzeln nacheinander im Leerlauf, damit der Start nicht blockiert und der erste Klick sofort reagiert
function preloadPages() {
  const timers = [];
  [loadStats, loadSettings, loadSocial, loadSpotify, loadRequests, loadImport].forEach((load, i) => {
    const run = () => load().catch(() => {});
    timers.push(setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 3000 }) : run()), 2500 + i * 400));
  });
  return () => timers.forEach(clearTimeout);
}
const SpotifyHomePane = memo(SpotifyHome);
const SearchPane = memo(Search);
const AlbumPane = memo(AlbumDetail);
const ArtistPane = memo(ArtistDetail);
const GenrePane = memo(GenreDetail);
const PlaylistPane = memo(PlaylistDetail);
const FavoritesPane = memo(FavoritesDetail);

// Touch-Tablet: Beim Antippen einer Karte (Album, Playlist, Künstler) die Farbe ihres Covers schon holen, bevor die
// Seite aufgeht (tint.js). Die Kennung steht in der Adresse des Cover-Bildes der Karte.
function warmFromCard(e) {
  if (!touchWide()) return;
  const image = e.target.closest?.('button, a')?.querySelector('img.cover');
  const id = image?.src.match(/\/Items\/([^/?]+)\/Images\/Primary/)?.[1];
  if (id) warmTint(id);
}

export default function Music() {
  const [status, setStatus] = useState(null);
  // Reiter und Regal vom letzten Mal
  const mayUpload = useMayUpload();
  const [tab, setTab] = useState(() => remembered('musikapp.tab', isNative ? [...TABS, ['search']] : [...TABS, ['spotify'], ['search']], 'discover'));
  // Auf Handy und Tablet beginnt die Bibliothek wie bei Spotify ohne gewählten Chip ("all"); am PC beim letzten Regal
  const [shelf, setShelf] = useState(() => (window.matchMedia('(max-width: 760px)').matches || touchWide() ? 'all' : remembered('musikapp.shelf', SHELVES, 'albums')));
  // Auf dem Handy kürzere Texte, wo der Platz knapp ist
  const narrow = useNarrow();
  // Die Seite „Bibliothek“ zeigt am Handy und am Tablet die eigene Bibliothek mit Chips (wie Spotify), am PC die große
  const ownLibrary = narrow || touchWide();
  useEffect(preloadPages, []);
  useEffect(() => remember('musikapp.tab', tab), [tab]);
  // Den Bereich Suche gibt es nur auf dem Handy; am PC steht das Suchfeld immer oben
  useEffect(() => {
    if (!narrow && tab === 'search') setTab('discover');
  }, [narrow, tab]);
  useEffect(() => {
    if (shelf !== 'all') remember('musikapp.shelf', shelf);
  }, [shelf]);
  // Die gemischte Ansicht gibt es nur auf Handy und Tablet
  useEffect(() => {
    if (!ownLibrary && shelf === 'all') setShelf(remembered('musikapp.shelf', SHELVES, 'albums'));
  }, [ownLibrary, shelf]);
  // Einmal geöffnete Ansichten bleiben geladen: beim Zurückkommen stehen Liste und Sortierung noch da
  const [seen, setSeen] = useState(() => new Set([tab, shelf]));
  const [stack, setStack] = useState([]);
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState(null);
  // Das Seitenmenü am Handy (Profilzeichen oben links)
  const [menuOpen, setMenuOpen] = useState(false);
  const [lidarrReady, setLidarrReady] = useState(false);
  const [sidebar, setSidebar] = useState(() => remembered('musikapp.sidebar', SIDEBAR, 'shown'));
  useEffect(() => remember('musikapp.sidebar', sidebar), [sidebar]);
  const [side, setSide] = useState(null);
  useEffect(() => setSide(document.getElementById('side')), []);
  // Tablet (Touch, ab 761 px): Die Bibliothek steht dauerhaft ausgeklappt als feste Spalte; einklappen gibt es dort nicht
  // (SideGrip.jsx ändert nur die Breite). Der gemerkte Zustand (sidebar) gilt nur am PC.
  const locked = !narrow && touchWide();
  // Platz für die Leiste über allem am PC (App.jsx)
  const [topbar, setTopbar] = useState(null);
  useEffect(() => setTopbar(document.getElementById('topbar')), []);
  // Windows-App: Leiste und Fensterknöpfe in einer Zeile (TitleBar.jsx)
  useWindowFrame();
  // Was Menüleiste und Tastenkürzel auslösen können; ohne Verbindung zu Jellyfin bleibt die Liste leer
  const commands = useRef({});
  commands.current = {};
  const root = useRef(null);
  const search = useRef(null);
  const scrolls = useRef([]);
  const restore = useRef(null);
  // Zurück-Taste des Handys ganz oben (native/android.js): Suche leeren, Chip zurücknehmen, dann zum Start.
  // Erst wenn nichts mehr zu tun ist, geht die App in den Hintergrund.
  const backRoot = useRef(() => false);
  useEffect(() => {
    const onBack = (e) => {
      if (backRoot.current()) e.preventDefault();
    };
    window.addEventListener('app:back-root', onBack);
    return () => window.removeEventListener('app:back-root', onBack);
  }, []);

  // Feste Funktionen für die gemerkten Ansichten; was sie tun, steht weiter unten und wird hier nur nachgeschlagen
  const handlers = useRef({});
  const onRequest = useCallback((text) => handlers.current.request(text), []);
  const onRequestTerm = useCallback(() => handlers.current.request(termNow.current), []);
  const onTerm = useCallback((text) => {
    setQuery(text);
    setTerm(text);
  }, []);

  const loadStatus = useCallback(() => {
    api('/music/status').then(setStatus).catch((err) => setStatus({ error: err.message }));
  }, []);
  useEffect(loadStatus, [loadStatus]);
  // Nach der Anmeldung gleich nachsehen, was auf den anderen Geräten des Kontos läuft (devices.js)
  const linked = Boolean(status?.connected);
  // Freunde und Chat: erst nach der Anmeldung starten, sonst bremsen die Fehler vor dem Login die erste Prüfung aus
  useEffect(() => (linked ? startSocial() : undefined), [linked]);
  const social = useSocialAvailable();
  const unreadTotal = useUnread().total;
  useEffect(() => {
    if (social === false && tab === 'friends') setTab('discover');
  }, [social, tab]);
  useEffect(() => {
    if (linked) refreshDevices();
  }, [linked]);
  // Lehnt Jellyfin den gespeicherten Zugang ab, zeigt der Bereich wieder das Anmeldeformular
  useEffect(() => {
    window.addEventListener('app:jellyfin-rejected', loadStatus);
    return () => window.removeEventListener('app:jellyfin-rejected', loadStatus);
  }, [loadStatus]);

  const scroller = () => root.current?.closest('.page-wrap');

  // Eine Ebene tiefer: Scrollstand merken und einen Eintrag im Browser-Verlauf anlegen,
  // damit auch die Zurück-Taste von Browser und Maus eine Ebene zurückführt
  const depth = useRef(0);
  depth.current = stack.length;
  // Scrollstelle je Bereich, und wohin ein Wechsel aus einer geöffneten Ebene heraus führt
  const tabScroll = useRef(new Map());
  const tabTo = useRef(null);
  // from: das angeklickte Cover; es wandert in den Kopf der neuen Seite und beim Zurückgehen wieder an seinen Platz
  const origins = useRef([]);
  const plain = useRef(false);
  // Suchbegriff je Ebene: Wer einen Treffer öffnet und zurückgeht, steht wieder in seiner Suche
  const terms = useRef([]);
  const termNow = useRef('');
  termNow.current = term;
  const open = useCallback((view, from) => {
    if (termNow.current) rememberSearch(termNow.current, view);
    scrolls.current[depth.current] = scroller()?.scrollTop || 0;
    origins.current[depth.current] = from || null;
    terms.current[depth.current] = termNow.current;
    window.history.pushState({ musicDepth: depth.current + 1 }, '');
    restore.current = 0;
    depth.current += 1;
    morph(
      () => {
        setQuery('');
        setTerm('');
        setStack((current) => [...current, view]);
      },
      { name: 'cover', from, target: HEAD_COVER }
    );
  }, []);

  // Handy: Jeder Bereich der Leiste (Start, Suche, Bibliothek, auch Statistik und Freunde aus dem Menü) behält seine
  // geöffneten Ebenen und seinen Suchbegriff, wie bei Spotify. Beim Wechsel wird der Stand des alten Bereichs gemerkt
  // (stashed), beim Zurückkommen steht er wieder da. trail sind die Bereiche davor: Zurück ganz oben in einem Bereich
  // führt in den vorigen statt immer zum Start. arriving ist der Stand, der nach dem Verlassen der Ebenen (popstate)
  // wiederhergestellt wird.
  const stashed = useRef(new Map());
  const trail = useRef([]);
  const arriving = useRef(null);
  const revive = useCallback((entry) => {
    const levels = entry.stack.length;
    for (let level = 1; level <= levels; level += 1) window.history.pushState({ musicDepth: level }, '');
    scrolls.current = entry.scrolls.slice();
    origins.current = entry.origins.slice();
    terms.current = entry.terms.slice();
    depth.current = levels;
    restore.current = levels ? entry.scrolls[levels] || 0 : null;
    setStack(entry.stack);
    if (entry.term) {
      setQuery(entry.term);
      setTerm(entry.term);
    }
  }, []);

  // Nach dem Neuladen mit geöffnetem Album steht dessen Ebene noch im Verlauf, obwohl die App wieder oben beginnt
  useEffect(() => {
    if (window.history.state?.musicDepth) window.history.replaceState(null, '');
  }, []);

  useEffect(() => {
    const onPop = (e) => {
      const target = e.state?.musicDepth || 0;
      // Jemand ist vorwärts gegangen (Vor-Taste, Wischgeste), ohne dass es eine Ebene dort gibt: sofort wieder zurück,
      // sonst stünde der Verlauf eine Ebene weiter als die Ansicht und Zurück wirkte erst beim zweiten Druck
      if (target > depth.current && (isNative || touchWide())) {
        window.history.back();
        return;
      }
      if (target === depth.current) return;
      restore.current = scrolls.current[target] || 0;
      // Über die Leiste in einen anderen Bereich: dessen eigene Stelle, nicht die des verlassenen
      if (plain.current && tabTo.current !== null) restore.current = tabScroll.current.get(tabTo.current) || 0;
      tabTo.current = null;
      const searched = plain.current ? '' : terms.current[target];
      const update = () => {
        setStack((current) => current.slice(0, target));
        if (searched) {
          setQuery(searched);
          setTerm(searched);
        }
      };
      // Beim Wechsel des Bereichs blendet schon die neue Ansicht ein; nur der Weg zurück führt das Cover heim
      if (plain.current) {
        update();
        // Wechsel in einen Bereich mit gemerkten Ebenen (Handy): erst raus aus den alten, dann die neuen wieder öffnen
        const entry = arriving.current;
        arriving.current = null;
        if (entry) revive(entry);
      } else {
        morph(update, { name: 'cover', to: () => origins.current[target], target: HEAD_COVER });
        // Der Fokus kehrt auf die Karte zurück, von der man kam (sonst fiele er auf die Seite)
        setTimeout(() => {
          const from = origins.current[target]?.closest('button, a');
          if (from?.offsetParent && (!document.activeElement || document.activeElement === document.body)) from.focus({ preventScroll: true });
        }, 80);
      }
      plain.current = false;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [revive]);

  // Nach dem Wechsel der Ebene an die gemerkte Stelle scrollen. Hängt am Stapel selbst, nicht an seiner Länge:
  // Beim Wechsel des Bereichs kann der neue Stapel gleich tief sein wie der alte.
  useLayoutEffect(() => {
    if (restore.current === null) return;
    const target = restore.current;
    restore.current = null;
    const element = scroller();
    if (element) element.scrollTop = target;
  }, [stack]);

  // Jeder Bereich (Start, Suche, Bibliothek …) behält beim Wechseln seine eigene Stelle
  useLayoutEffect(() => {
    if (depth.current) return;
    const element = scroller();
    if (element) element.scrollTop = tabScroll.current.get(tab) || 0;
  }, [tab]);

  // Ein anderer Chip der Bibliothek beginnt oben (nur, wenn der Bereich gerade zu sehen ist)
  const shelfBefore = useRef(shelf);
  useLayoutEffect(() => {
    if (shelfBefore.current === shelf) return;
    shelfBefore.current = shelf;
    const element = scroller();
    if (element && !depth.current && tab === 'library') element.scrollTop = 0;
  }, [shelf, tab]);

  useEffect(() => {
    const onOpen = () => {
      const next = takeMusicView();
      if (next) open(next);
    };
    onOpen();
    window.addEventListener('app:music-open', onOpen);
    return () => window.removeEventListener('app:music-open', onOpen);
  }, [open]);

  // Ein Tipp auf einen Freund in Vergleich oder Menü (showProfile in social.js): in den Bereich Freunde wechseln,
  // der das Profil dann zeigt
  const goRef = useRef(null);
  useEffect(() => {
    const show = () => goRef.current?.('friends');
    window.addEventListener('app:friend-profile', show);
    return () => window.removeEventListener('app:friend-profile', show);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Befehle aus der Menüleiste des Programmfensters (siehe main.js)
  useEffect(() => {
    const onCommand = (e) => {
      if (!document.querySelector('dialog[open]')) commands.current[e.detail.name]?.(e.detail.arg);
    };
    window.addEventListener('app:command', onCommand);
    return () => window.removeEventListener('app:command', onCommand);
  }, []);

  // "/" springt ins Suchfeld, solange der Musikbereich zu sehen ist; Alt+Pfeil links geht eine Ebene zurück
  useEffect(() => {
    const onKey = (e) => {
      // Strg+Komma öffnet die Einstellungen, wie in den meisten Programmen
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
        return;
      }
      // Strg+1 bis Strg+7 wechseln den Bereich, Strg+F sucht, Strg+B blendet die Seitenleiste aus
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !document.querySelector('dialog[open]')) {
        const key = e.key.toLowerCase();
        const area = AREAS[Number(key) - 1];
        const name = area ? 'go' : key === 'f' ? 'search' : key === 'b' ? 'sidebar' : null;
        if (name && commands.current[name]) {
          e.preventDefault();
          commands.current[name](area?.[0]);
          return;
        }
      }
      if (e.altKey && e.key === 'ArrowLeft' && depth.current > 0 && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        window.history.back();
        return;
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!root.current?.offsetParent || e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Hinweis „Deine Woche als Platte“ auf der Startseite führt in die Statistik (fest, damit die Startseite nicht neu zeichnet)
  const chooseNow = useRef(null);
  const openWeek = useCallback(() => chooseNow.current?.('stats'), []);
  if (!status) return null;
  if (status.error) return <div className="page"><Status error={status.error} /></div>;
  if (!status.connected) return <Connect server={status.server} onConnected={loadStatus} />;

  const view = stack[stack.length - 1];
  const back = () => window.history.back();
  // Alle geöffneten Ebenen auf einmal verlassen, ohne das Cover zurückwandern zu lassen
  const leave = () => {
    plain.current = true;
    window.history.go(-stack.length);
  };
  // Vor dem Wechsel des Bereichs: Stelle des alten merken (aus einer Ebene heraus gilt die Stelle darunter)
  const keepScroll = (next) => {
    if (next === tab) return;
    // Stand dort gerade die Suche, gehört die Stelle zu ihr und nicht zum Bereich
    if (stack.length) tabScroll.current.set(tab, terms.current[0] ? 0 : scrolls.current[0] || 0);
    else tabScroll.current.set(tab, termNow.current ? 0 : scroller()?.scrollTop || 0);
    if (stack.length) tabTo.current = next;
  };
  const choose = (id) => {
    keepScroll(id);
    setTab(id);
    setSeen((current) => (current.has(id) ? current : new Set(current).add(id)));
    setQuery('');
    setTerm('');
  };
  chooseNow.current = choose;
  // Auf dem Handy hebt ein zweites Antippen des gewählten Chips die Auswahl wieder auf
  const chooseShelf = (id) => {
    if (ownLibrary && id === shelf) id = 'all';
    setShelf(id);
    setSeen((current) => (current.has(id) ? current : new Set(current).add(id)));
  };
  // Ein Bereich der Seitenleiste: verlässt geöffnete Alben, Künstler und Playlists
  const go = (id) => {
    if (id !== 'friends' && !AREAS.some(([area]) => area === id)) return;
    // Die Favoriten sind eine Playlist und öffnen sich als Ebene, kein eigener Bereich
    if (id === 'favorites') {
      if (view?.type !== 'favorites') open(FAVORITES_ENTRY);
      return;
    }
    const inLibrary = SHELVES.some(([shelfId]) => shelfId === id);
    // Handy (Tipp auf einen Freund, Anfragen aus den Einstellungen): Stand des alten Bereichs merken, damit Zurück
    // dorthin führt. Der neue beginnt frisch, sonst läge eine alte Ebene über dem gewünschten Profil.
    if (narrow && !inLibrary && id !== tab) {
      stash();
      follow(id);
      stashed.current.delete(id);
    }
    if (stack.length) leave();
    keepScroll(inLibrary ? 'library' : id);
    if (inLibrary) setShelf(id);
    setTab(inLibrary ? 'library' : id);
    setSeen((current) => new Set(current).add(id).add(inLibrary ? 'library' : id));
    setQuery('');
    setTerm('');
  };
  goRef.current = go;
  // Die Leiste unten auf dem Handy führt aus jeder Ebene zurück in den gewählten Bereich
  // Ein zweiter Tipp auf den gewählten Bereich scrollt nach oben; steht man schon oben, hebt er in der
  // Bibliothek den gewählten Chip auf (wie bei Spotify)
  // Handy: Stand des gerade sichtbaren Bereichs merken (Ebenen, Scrollstellen, Suchbegriff)
  function stash() {
    if (!stack.length && !termNow.current) {
      stashed.current.delete(tab);
      return;
    }
    const levels = stack.length;
    const kept = scrolls.current.slice(0, levels);
    kept[levels] = scroller()?.scrollTop || 0;
    stashed.current.set(tab, {
      stack: stack.slice(),
      scrolls: kept,
      origins: origins.current.slice(0, levels),
      terms: terms.current.slice(0, levels),
      term: levels ? '' : termNow.current,
    });
  }
  // Den verlassenen Bereich in den Verlauf der Bereiche legen (jeder Bereich nur einmal, der jüngste zuletzt)
  function follow(id) {
    trail.current = [...trail.current.filter((area) => area !== id && area !== tab), tab].slice(-8);
  }
  // Handy: in einen anderen Bereich wechseln und dort weitermachen, wo man ihn verlassen hat
  const switchTab = (id) => {
    stash();
    const entry = stashed.current.get(id) || null;
    stashed.current.delete(id);
    if (stack.length) {
      arriving.current = entry;
      leave();
      choose(id);
    } else {
      choose(id);
      if (entry) revive(entry);
    }
  };
  const chooseFromNav = (id) => {
    if (narrow && id !== tab) {
      follow(id);
      switchTab(id);
      return;
    }
    if (stack.length) leave();
    else if (tab === id && !searching) {
      const element = scroller();
      if (element?.scrollTop > 0) element.scrollTo({ top: 0, behavior: 'smooth' });
      else if (id === 'library' && shelf !== 'all') setShelf('all');
    }
    choose(id);
  };
  backRoot.current = () => {
    if (stack.length) return false;
    if (query) {
      setQuery('');
      setTerm('');
      return true;
    }
    if (tab === 'library' && shelf !== 'all') {
      setShelf('all');
      return true;
    }
    // Handy: zurück in den Bereich, aus dem man kam, mit seinen offenen Ebenen
    const previous = narrow ? trail.current.pop() : null;
    if (previous && previous !== tab) {
      switchTab(previous);
      return true;
    }
    if (tab !== 'discover') {
      choose('discover');
      return true;
    }
    return false;
  };
  // Von einer Empfehlung direkt in die Lidarr-Suche
  const request = (text) => {
    if (stack.length) leave();
    choose('requests');
    setQuery(text);
  };
  const disconnect = async () => {
    await api('/music/disconnect', { method: 'POST' });
    loadStatus();
  };

  handlers.current = { request };
  const toggleSidebar = () => !locked && setSidebar((current) => (current === 'shown' ? 'hidden' : 'shown'));
  commands.current = {
    go,
    back: () => stack.length && back(),
    search: () => search.current?.focus(),
    sidebar: toggleSidebar,
    settings: () => setSettingsOpen(true),
    shortcuts: () => setShortcutsOpen(true),
    import: openImport,
    palette: () => window.dispatchEvent(new Event('app:palette')),
  };

  // Am PC steht der Kopf als Leiste über allen drei Flächen, am Handy oben im Inhalt
  const headSlot = (head) => (narrow ? head : topbar ? createPortal(head, topbar) : null);
  const here = tab === 'library' ? shelf : tab;
  const friendsTab = tab === 'friends' && social === true;
  const requesting = tab === 'requests' && !view && lidarrReady;
  const searching = Boolean(term) && !requesting;
  // Auf dem Handy: Suchfeld oben nur in der Suche und bei den Anfragen
  const phoneSearch = tab === 'search' || tab === 'requests';
  // In einer geöffneten Ebene steht dort nur der Zurück-Knopf, wie bei Spotify
  const showSearch = !narrow || (phoneSearch && (!view || searching));
  // Steht am Handy gerade die Liste der Bibliothek da, durchsucht die Lupe im Kopf diese Liste
  const inShelf = tab === 'library' && !view && !searching && LIST_SHELVES.includes(shelf);
  // Was über der Reiteransicht liegt: Suche oder eine geöffnete Ebene
  let top = null;
  if (searching) top = <SearchPane term={term} open={open} onRequest={onRequestTerm} spotifyFirst={tab === 'spotify'} />;
  else if (view?.type === 'album') top = <AlbumPane key={view.id} id={view.id} open={open} preview={view} />;
  else if (view?.type === 'artist') top = <ArtistPane key={view.id} id={view.id} name={view.name} open={open} preview={view} />;
  else if (view?.type === 'genre') top = <GenrePane key={view.id} id={view.id} name={view.name} open={open} />;
  else if (view?.type === 'playlist') top = <PlaylistPane key={view.id} id={view.id} name={view.name} imageId={view.imageId} />;
  else if (view?.type === 'spotify-playlist') top = <SpotifyPlaylist key={view.id} id={view.id} name={view.name} imageId={view.imageId} ui={SPOTIFY_UI} />;
  else if (view?.type === 'spotify-album') top = <SpotifyAlbum key={view.id} id={view.id} name={view.name} imageId={view.imageId} ui={SPOTIFY_UI} />;
  else if (view?.type === 'spotify-liked') top = <SpotifyLiked ui={SPOTIFY_UI} />;
  else if (view?.type === 'favorites') top = <FavoritesPane />;
  else if (view?.type === 'history') top = <History />;
  else if (view?.type === 'wanted') top = <WantedAlbum key={view.id} artist={view.artist} title={view.title} album={view.album} open={open} />;
  else if (view?.type === 'downloads')
    top = <Downloads open={open} />;
  else if (view?.type === 'local') top = <LocalPane />;
  else if (view?.type === 'dna-song') top = <DnaSongPane key={view.id} id={view.songId} name={view.name} imageId={view.imageId} tintId={view.tintId} open={open} />;
  else if (view?.type === 'dna-person') top = <DnaPersonPane key={view.id} keyName={view.key} name={view.name} imageId={view.imageId} tintId={view.tintId} open={open} />;
  else if (view?.type === 'dna-pair') top = <DnaPairPane key={view.id} a={view.a} b={view.b} names={view.names} tintId={view.tintId} open={open} />;

  // Die Klasse "pane" blendet eine Ansicht beim Erscheinen sanft ein. Die Bibliothek trägt sie nicht selbst,
  // weil dort schon das gewählte Regal einblendet.
  const pane = (id, children) => (seen.has(id) || tab === id ? <div className={id === 'library' ? undefined : 'pane'} hidden={Boolean(top) || tab !== id}><ErrorBoundary name="Ansicht">{children}</ErrorBoundary></div> : null);
  const shelfPane = (id, children) => (seen.has(id) || shelf === id ? <div className="pane" hidden={shelf !== id}><ErrorBoundary name="Ansicht">{children}</ErrorBoundary></div> : null);

  return (
    <div ref={root} className="page music" onPointerDownCapture={warmFromCard}>
      {(searching || !view) && <h1 className="sr-only">{requesting ? 'Musik anfragen' : searching ? `Musiksuche: ${term}` : (here === 'friends' ? 'Freunde' : AREAS.find(([id]) => id === here)?.[1]) || 'Musik'}</h1>}
      {side &&
        !narrow &&
        createPortal(
          <>
          <nav
            className={sidebar === 'hidden' && !locked ? 'side-nav collapsed' : 'side-nav'}
            aria-label="Bereiche"
          >
            {/* Wie bei Spotify: oben Start, darunter die ganze Bibliothek als Liste. Statistik, Anfragen und die
                großen Ansichten stehen im Menü oben rechts (Strg+1 … 9 gehen weiter). */}
            {/* Am Tablet öffnet dieser Eintrag die Seite „Bibliothek“ mit den Filtern (eigene Bibliothek, wie am Handy) */}
            {locked && (
              <button className="side-link" aria-current={tab === 'library' && !view && !searching ? 'page' : undefined} onClick={() => chooseFromNav('library')}>
                <Icon name="musik" size={22} />
                <span>Bibliothek</span>
              </button>
            )}
            <section className="side-library" aria-label="Deine Bibliothek">
              <header className="side-library-head">
                {/* Am PC klappt der Titel der Bibliothek die Leiste ein und aus (Strg+B); am Tablet ist sie fest ausgeklappt */}
                {locked ? (
                  <div className="side-library-title">
                    <h2>Deine Bibliothek</h2>
                  </div>
                ) : (
                  <button
                    className="side-library-title"
                    onClick={toggleSidebar}
                    aria-pressed={sidebar === 'shown'}
                    aria-label={sidebar === 'shown' ? 'Bibliothek einklappen' : 'Bibliothek ausklappen'}
                    title={sidebar === 'shown' ? 'Bibliothek einklappen (Strg+B)' : 'Bibliothek ausklappen (Strg+B)'}
                  >
                    <Icon name="sidebar" size={20} />
                    <h2>Deine Bibliothek</h2>
                  </button>
                )}
                <Menu label="Playlist erstellen oder importieren" icon="plus" text="Erstellen" className="create-btn">
                  <button role="menuitem" onClick={() => newPlaylist()}>
                    Neue Playlist
                  </button>
                  <button role="menuitem" onClick={openImport}>
                    Playlist importieren
                  </button>
                  {mayUpload && (
                    <button role="menuitem" onClick={openUpload}>
                      Songs hochladen
                    </button>
                  )}
                </Menu>
              </header>
              <ErrorBoundary name="Bibliothek">
              <LibraryPane side open={open} current={view ? (view.type === 'downloads' || view.type === 'local' ? view.type : view.id) : undefined} />
              </ErrorBoundary>
            </section>
          </nav>
          </>,
          side
        )}
      {side && !narrow && (
        <SideGrip
          side={side}
          locked={locked}
          collapsed={sidebar === 'hidden'}
          onExpand={() => setSidebar('shown')}
          onCollapse={() => setSidebar('hidden')}
        />
      )}
      {headSlot(
      <header className={narrow ? 'music-head' : 'music-head top-head'}>
        {/* Am PC wie bei Spotify: links zurück und vor, in der Mitte Start und die Suche */}
        {!narrow && (
          <div className="top-arrows">
            <button
              className="icon-btn"
              onClick={() => {
                // Aus der Suche führt der Pfeil zurück zur Ansicht davor, sonst eine Ebene hinaus
                if (searching) {
                  setQuery('');
                  setTerm('');
                } else back();
              }}
              disabled={!stack.length && !searching}
              aria-label="Zurück"
              title="Zurück"
            >
              <Icon name="back" size={20} />
            </button>
            {/* Am Touch-Tablet und in der App gibt es kein Vor: Der Verlauf kennt dort nur Zurück (siehe popstate oben) */}
            {!(isNative || touchWide()) && (
              <button className="icon-btn top-forward" onClick={() => window.history.forward()} aria-label="Vor" title="Vor">
                <Icon name="back" size={20} />
              </button>
            )}
          </div>
        )}
        {!narrow && (
          <button className="icon-btn top-home" onClick={() => go('discover')} aria-current={here === 'discover' && !searching && !view ? 'page' : undefined} aria-label="Start" title="Start">
            <Icon name="start" size={22} />
          </button>
        )}
        {narrow && !(view && !searching) && <ProfileButton name={status.userName} onClick={() => setMenuOpen(true)} />}
        {narrow && view && !searching && (
          <button className="secondary" onClick={back} aria-label="Zurück">
            <Icon name="back" size={16} /> <span className="back-label">Zurück</span>
          </button>
        )}
        {/* Auf dem Handy steht das Suchfeld nur in der Suche und bei den Anfragen, sonst der Name des Bereichs */}
        {narrow && !showSearch && (view && !searching ? <span className="head-space" /> : <span className="head-title" aria-hidden="true">{PHONE_TITLES[tab]}</span>)}
        {showSearch && (
        <label className="search">
          <Icon name="search" size={narrow ? 18 : 22} />
          <input
            ref={search}
            className="bare"
            type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('');
                e.currentTarget.blur();
              }
            }}
            placeholder={narrow ? (requesting ? 'Zum Anfragen suchen' : 'Suchen') : requesting ? 'Künstler oder Album zum Anfragen suchen' : tab === 'spotify' ? 'Bei Spotify suchen' : 'Alben, Künstler, Titel suchen'}
            aria-label={requesting ? 'Musik zum Anfragen suchen' : 'Musik durchsuchen'}
          />
          <kbd className="wide-only">/</kbd>
        </label>
        )}
        {/* Am PC oben rechts das Konto: Profil, Freunde, Statistik, Einstellungen und die große Bibliothek */}
        {!narrow && (
          <AccountMenu
            name={status.userName}
            social={social === true}
            unread={unreadTotal}
            go={go}
            // Ohne Vergleichsdienst gibt es keine Profilseite, dann der Bereich Profil in den Einstellungen
            profile={() => {
              if (social === true) {
                wantOwnProfile();
                go('friends');
              } else {
                setSettingsSection('profile');
                setSettingsOpen(true);
              }
            }}
            settings={() => {
              setSettingsSection(null);
              setSettingsOpen(true);
            }}
          />
        )}
        {/* Auf dem Handy gibt es keine Seitenleiste: Einstellungen und Menü stehen neben der Suche */}
        {narrow && (
          <>
            {!showSearch && !(view && !searching) && (
              <button className="icon-btn" onClick={() => window.dispatchEvent(new Event(inShelf ? 'app:lib-search' : 'app:palette'))} aria-label={inShelf ? 'In Bibliothek suchen' : 'Schnellsuche'}>
                <Icon name="search" size={22} />
              </button>
            )}
            {tab === 'library' && !view && !searching && (
              <Menu label="Neu" icon="plus">
                <button
                  role="menuitem"
                  onClick={() => newPlaylist()}
                >
                  Neue Playlist
                </button>
                <button role="menuitem" onClick={openImport}>
                  Playlist importieren
                </button>
                {mayUpload && (
                  <button role="menuitem" onClick={openUpload}>
                    Songs hochladen
                  </button>
                )}
              </Menu>
            )}
          </>
        )}
      </header>
      )}

      <nav className="bottom-nav" aria-label="Bereiche">
        {PHONE_TABS.map(([id, label, icon]) => (
          // Der Bereich bleibt markiert, auch wenn darin ein Album oder Künstler offen ist (wie bei Spotify)
          <button key={id} aria-pressed={tab === id && (id === 'search' || !searching)} onClick={() => chooseFromNav(id)}>
            <Icon name={icon} size={22} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {top && (
        <div className={searching ? 'pane' : `view-${view.type.replace('spotify-', '')}`} key={searching ? 'search' : `${view.type}-${view.id}`}>
          {/* Fällt eine Ansicht aus, bleiben Seitenleiste, Suche und Zurück bedienbar; die nächste Ansicht beginnt frisch (key oben) */}
          <ErrorBoundary name="Ansicht">
            <Suspense fallback={null}>{top}</Suspense>
          </ErrorBoundary>
        </div>
      )}
      {pane('discover', <DiscoverPane open={open} onRequest={onRequest} onWeek={openWeek} />)}
      {narrow && pane('search', <SearchHomePane open={open} onTerm={onTerm} />)}
      {pane(
        'library',
        <>
          {ownLibrary && (
            <div className="tabs shelf" role="group" aria-label="Bibliothek">
              {shelf !== 'all' && (
                <button className="shelf-clear" onClick={() => chooseShelf(shelf)} aria-label="Auswahl aufheben">
                  <Icon name="close" size={16} />
                </button>
              )}
              {PHONE_SHELVES.map(([id, label]) => (
                <button key={id} aria-pressed={shelf === id} onClick={() => chooseShelf(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {/* Am Handy eine Liste für alles (wie Spotify) */}
          {ownLibrary && LIST_SHELVES.includes(shelf) && <LibraryPane open={open} filter={shelf} compact={narrow} />}
          {/* Am PC: eine große Bibliothek, in der man zwischen Alben, Künstlern, Playlists, Favoriten und Genres wechselt */}
          {!ownLibrary && (
            <div className="tabs shelf lib-switch" role="group" aria-label="Bibliothek">
              {SHELVES.map(([id]) => (
                <button key={id} aria-pressed={shelf === id} onClick={() => go(id)}>
                  {LIBRARY_PAGES[id]}
                </button>
              ))}
            </div>
          )}
          {!ownLibrary && shelfPane('albums', <AlbumsPane open={open} />)}
          {!ownLibrary && shelfPane('artists', <ArtistsPane open={open} />)}
          {!ownLibrary && shelfPane('playlists', <PlaylistsPane open={open} />)}
          {shelfPane('genres', <GenresPane open={open} />)}
        </>
      )}
      {pane('stats', <Suspense fallback={null}><StatsPane open={open} TrackList={TrackList} onSearch={setQuery} active={tab === 'stats'} shown={tab === 'stats' && !top} /></Suspense>)}
      {pane('spotify', <Suspense fallback={null}><SpotifyHomePane open={open} ui={SPOTIFY_UI} /></Suspense>)}
      {friendsTab && !top && (
        <div className="pane">
          <Suspense fallback={null}>
            <Social open={open} />
          </Suspense>
        </div>
      )}
      {tab === 'requests' && !top && (
        <div className="pane">
          <Suspense fallback={null}>
            <Requests term={term} onReady={setLidarrReady} />
          </Suspense>
        </div>
      )}
      <PlaylistPicker />
      <ShareSheet Frame={PlaylistSheet} />
      <PlaylistCreate open={open} />
      <UploadHost />
      <CreditsHost />
      <Deferred load={loadImport} events={IMPORT_EVENTS}>
        <ImportHost />
      </Deferred>
      {shortcutsOpen && <Shortcuts onClose={() => setShortcutsOpen(false)} />}
      {menuOpen && (
        <PhoneMenu
          account={status}
          onClose={() => setMenuOpen(false)}
          go={(target) => (target === 'history' ? open({ type: target, id: target }) : chooseFromNav(target))}
          settings={(section = null) => {
            setSettingsSection(section);
            setSettingsOpen(true);
          }}
          open={open}
          Frame={PlaylistSheet}
        />
      )}
      {settingsOpen && (
        <Suspense fallback={null}>
          <Settings
            initialSection={settingsSection}
            account={status}
            onClose={() => {
              setSettingsOpen(false);
              setSettingsSection(null);
            }}
            onDisconnect={() => {
              setSettingsOpen(false);
              disconnect();
            }}
            onShortcuts={() => {
              setSettingsOpen(false);
              setShortcutsOpen(true);
            }}
            onRequests={() => {
              setSettingsOpen(false);
              go('requests');
            }}
            onImport={() => {
              setSettingsOpen(false);
              openImport();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
