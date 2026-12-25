import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
// Die Reihenfolge der folgenden Importe bestimmt die Reihenfolge der Stylesheets in der gebauten Datei (Kaskade):
// Sie ist dieselbe wie früher, als alle diese Module noch in dieser Datei gebraucht wurden. Nicht umsortieren.
import { scheduleWarmPlaylists } from '../warmPlaylists.js';
import { scheduleJetztDa } from '../jetztDaStart.js';
import { firstScreenWhenCoversSettled } from '../startGate.js';
import { reportHome } from '../snapshot.js';
import '../profile-settings.css';
import '../FriendActivity.jsx';
import '../WeekReminder.jsx';
import ErrorBoundary from '../ErrorBoundary.jsx';
import '../AddToPlaylist.jsx';
import { UploadHost, useMayUpload } from '../Upload.jsx';
import '../tablet-nav.css';
import SideGrip from '../SideGrip.jsx';
import '../card-menu.css';
import '../CoverZoom.jsx';
import '../dna.jsx';
import '../trackView.jsx';
import { Icon } from '../icons.jsx';
import Deferred from '../Deferred.jsx';
import PhoneMenu from './PhoneMenu.jsx';
import { useNarrow } from '../narrow.js';
import ShareSheet from '../ShareSheet.jsx';
import { warmTint } from '../tint.js';
import { touchWide } from '../tablet.js';
import { STATS_OPEN, takeStatsWish } from '../statsLink.js';
import { CreditsHost } from '../credits.jsx';
import { Connect } from './music/Connect.jsx';
import { MusicHead } from './music/MusicHead.jsx';
import { SideNav } from './music/SideNav.jsx';
import { Shortcuts } from './music/Shortcuts.jsx';
import { PlaylistCreate, PlaylistPicker, PlaylistSheet } from './music/PlaylistDialogs.jsx';
import { FolderDialogs } from './music/FolderDialogs.jsx';
import { TrackList } from './music/TrackList.jsx';
import { SPOTIFY_UI } from './music/Search.jsx';
import { Status } from './music/shared.jsx';
import { ImportHost, IMPORT_EVENTS, Requests, Settings, Social, StatsPane, loadImport, openImport, preloadPages } from './music/lazy.js';
import { AlbumsPane, ArtistsPane, DiscoverPane, GenresPane, LibraryPane, PlaylistsPane, SearchHomePane, SpotifyHomePane } from './music/panes.js';
import { AREAS, LIBRARY_PAGES, LIST_SHELVES, PHONE_SHELVES, PHONE_TABS, SHELVES } from './music/nav.js';
import { makeNavActions } from './music/navActions.js';
import { topView } from './music/topView.jsx';
import { useBackStack } from './music/useBackStack.js';
import { RootClass } from '../useRootClass.js';
import { useMusicAccount } from './music/useMusicAccount.js';
import { useBackRoot, useMusicKeys } from './music/useMusicKeys.js';
import { useMusicNav, useSidebar } from './music/useMusicNav.js';

// Playlists der Bibliothek im Leerlauf vorladen (einmal pro Start, frühestens nach ein paar Sekunden)
scheduleWarmPlaylists();
// Fehlende Titel importierter Playlists im Hintergrund nachtragen, sobald sie hochgeladen sind (jetztDaStart.js)
scheduleJetztDa();

// Handy und Touch-Tablet: Beim Antippen einer Karte (Album, Playlist, Künstler) die Farbe ihres Covers schon holen, bevor die
// Seite aufgeht (tint.js). Die Kennung steht in der Adresse des Cover-Bildes der Karte.
function warmFromCard(e) {
  if (!touchWide() && !window.matchMedia('(max-width: 760px)').matches) return;
  const images = e.target.closest?.('button, a')?.querySelectorAll('img.cover, .list-art img') || [];
  const ids = [...images].map((image) => image.src.match(/\/Items\/([^/?]+)\/Images\/Primary/)?.[1]).filter(Boolean);
  // Ein Cover, oder die vier eines Mosaiks: So fragt auch der Kopf der Playlist nach der Farbe
  if (ids.length) warmTint(ids);
}

export default function Music() {
  const mayUpload = useMayUpload();
  // Auf dem Handy kürzere Texte, wo der Platz knapp ist
  const narrow = useNarrow();
  // Die Seite „Bibliothek“ zeigt am Handy und am Tablet die eigene Bibliothek mit Chips (wie Spotify), am PC die große
  const ownLibrary = narrow || touchWide();
  useEffect(preloadPages, []);
  const { tab, setTab, shelf, setShelf } = useMusicNav(narrow, ownLibrary);
  // Erster Bildschirm (startGate.js): Startseite und Statistik melden ihn selbst, jeder andere Startreiter gilt als fertig,
  // sobald seine sichtbaren Cover da sind
  const startTab = useRef(tab);
  useEffect(() => (startTab.current === 'discover' || startTab.current === 'stats' ? undefined : firstScreenWhenCoversSettled(700)), []);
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
  const { sidebar, setSidebar, side, locked, topbar } = useSidebar(narrow);
  // Was Menüleiste und Tastenkürzel auslösen können; ohne Verbindung zu Jellyfin bleibt die Liste leer
  const commands = useRef({});
  commands.current = {};
  const root = useRef(null);
  const search = useRef(null);
  const backRoot = useBackRoot();

  // Feste Funktionen für die gemerkten Ansichten; was sie tun, steht in navActions.js und wird hier nur nachgeschlagen
  const handlers = useRef({});

  const { status, loadStatus, social, unreadTotal } = useMusicAccount(tab, setTab);

  const { scrolls, scroller, depth, tabScroll, tabTo, origins, plain, terms, termNow, open, stashed, trail, arriving, revive, peeking } = useBackStack({
    tab, shelf, stack, setStack, setQuery, setTerm, term, root,
  });
  const onRequest = useCallback((text) => handlers.current.request(text), []);
  const onRequestTerm = useCallback(() => handlers.current.request(termNow.current), []);
  const onTerm = useCallback((text) => {
    setQuery(text);
    setTerm(text);
  }, []);

  // Ein Tipp auf einen Freund in Vergleich oder Menü (showProfile in social.js): in den Bereich Freunde wechseln,
  // der das Profil dann zeigt
  const goRef = useRef(null);
  useEffect(() => {
    const show = () => goRef.current?.('friends');
    window.addEventListener('app:friend-profile', show);
    return () => window.removeEventListener('app:friend-profile', show);
  }, []);

  // Antippen des Widgets auf dem Startbildschirm (statsLink.js): in die Statistik, auch wenn die App dafür erst startet
  // und die Verbindung zu Jellyfin noch nicht steht. Erst ab dann gibt es goRef.
  const connected = Boolean(status?.connected) && !status.error;
  useEffect(() => {
    if (!connected) return undefined;
    const show = () => takeStatsWish() && goRef.current?.('stats');
    show();
    window.addEventListener(STATS_OPEN, show);
    return () => window.removeEventListener(STATS_OPEN, show);
  }, [connected]);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useMusicKeys({ commands, root, search, depth, setSettingsOpen });

  // Für das Abbild der Startseite (snapshot.js): nur die Startseite selbst, ohne Detailseite, Suche, Einstellungen oder Menü
  const homeShown = Boolean(status?.connected) && !status.error && tab === 'discover' && !stack.length && !query && !term && !settingsOpen && !shortcutsOpen && !menuOpen;
  useEffect(() => reportHome(homeShown), [homeShown]);

  if (!status) return null;
  if (status.error) return <div className="page"><Status error={status.error} /></div>;
  if (!status.connected) return <Connect server={status.server} onConnected={loadStatus} />;

  // Zurück mit Bewegung (backMotion.js): gezeichnet wird schon die vorige Ebene, die alte (going) liegt darüber
  const going = peeking ? stack[stack.length - 1] : null;
  const view = stack[stack.length - (going ? 2 : 1)];
  const termHere = going ? terms.current[stack.length - 1] || '' : term;
  const requesting = tab === 'requests' && !view && lidarrReady;
  const searching = Boolean(termHere) && !requesting;
  const { back, chooseShelf, go, chooseFromNav, backRoot: onBackRoot, request, disconnect, toggleSidebar, commands: ownCommands } = makeNavActions({
    stack, tab, shelf, query, narrow, ownLibrary, locked, view, searching,
    setTab, setShelf, setSeen, setQuery, setTerm, setSidebar, setSettingsOpen, setShortcutsOpen,
    open, revive, loadStatus, search, scroller,
    scrolls, origins, terms, termNow, tabScroll, tabTo, plain, stashed, trail, arriving,
  });
  goRef.current = go;
  backRoot.current = onBackRoot;
  handlers.current = { request };
  commands.current = ownCommands;

  // Am PC steht der Kopf als Leiste über allen drei Flächen, am Handy oben im Inhalt
  const headSlot = (head) => (narrow ? head : topbar ? createPortal(head, topbar) : null);
  const here = tab === 'library' ? shelf : tab;
  const friendsTab = tab === 'friends' && social === true;
  // Auf dem Handy: Suchfeld oben nur in der Suche und bei den Anfragen
  const phoneSearch = tab === 'search' || tab === 'requests';
  // In einer geöffneten Ebene steht dort nur der Zurück-Knopf, wie bei Spotify
  // Stehen Treffer da, gehört das Feld immer dazu: Wird ein breites Fenster beim Suchen schmal, bleibt der Reiter sonst „Start“
  const showSearch = !narrow || searching || (phoneSearch && !view);
  // Steht am Handy gerade die Liste der Bibliothek da, durchsucht die Lupe im Kopf diese Liste
  const inShelf = tab === 'library' && !view && !searching && LIST_SHELVES.includes(shelf);
  // Was über der Reiteransicht liegt: Suche oder eine geöffnete Ebene
  const top = topView({ view, searching, term: termHere, tab, open, onRequestTerm });
  // Beide Ebenen in einer Liste: So behält jede ihr Element, wenn sie nach oben kommt oder wieder allein dasteht
  const sheets = [
    top && { key: searching ? 'search' : `${view.type}-${view.id}`, name: searching ? 'pane' : `view-${view.type.replace('spotify-', '')}`, body: top },
    going && { key: `${going.type}-${going.id}`, name: `view-${going.type.replace('spotify-', '')} back-page`, body: topView({ view: going, searching: false, term: '', tab, open, onRequestTerm }) },
  ].filter(Boolean);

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
          <SideNav tab={tab} view={view} searching={searching} locked={locked} sidebar={sidebar} toggleSidebar={toggleSidebar} chooseFromNav={chooseFromNav} mayUpload={mayUpload} open={open} />,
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
        <MusicHead
          narrow={narrow} view={view} searching={searching} stack={stack} back={back} setQuery={setQuery} setTerm={setTerm} go={go}
          here={here} status={status} setMenuOpen={setMenuOpen} showSearch={showSearch} searchRef={search} query={going ? termHere : query}
          requesting={requesting} tab={tab} social={social} unreadTotal={unreadTotal} setSettingsSection={setSettingsSection}
          setSettingsOpen={setSettingsOpen} inShelf={inShelf} mayUpload={mayUpload}
        />
      )}

      <RootClass name="has-nav" />
      <nav className="bottom-nav" aria-label="Bereiche">
        {PHONE_TABS.map(([id, label, icon]) => (
          // Der Bereich bleibt markiert, auch wenn darin ein Album oder Künstler offen ist (wie bei Spotify)
          <button key={id} aria-current={tab === id && (id === 'search' || !searching) ? 'page' : undefined} onClick={() => chooseFromNav(id)}>
            <Icon name={icon} size={22} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {sheets.map(({ key, name, body }) => (
        <div className={name} key={key}>
          {/* Fällt eine Ansicht aus, bleiben Seitenleiste, Suche und Zurück bedienbar; die nächste Ansicht beginnt frisch (key oben) */}
          <ErrorBoundary name="Ansicht">
            <Suspense fallback={null}>{body}</Suspense>
          </ErrorBoundary>
        </div>
      ))}
      {pane('discover', <DiscoverPane open={open} onRequest={onRequest} />)}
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
      <FolderDialogs />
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
