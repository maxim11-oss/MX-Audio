import { RootClass } from './useRootClass.js';
import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cover } from './Cover.jsx';
import { CoverSwap } from './CoverSwap.jsx';
// Die Stylesheets des großen Players bleiben an ihrer bisherigen Stelle in der Hauptdatei: Würden sie erst mit der
// NowPlaying-Datei nachladen, kämen sie in der Kaskade nach player-polish.css & Co. und könnten deren Regeln überstimmen
import './track-menu.css';
import './tablet-player.css';
import './queue-actions.css';
import { Icon } from './icons.jsx';
import { slideOut, swipe } from './swipe.js';
import { tap } from './haptics.js';
import { useQueueGestures, useQueueSheet } from './queueGestures.js';
import { queueKeys } from './queueKeys.js';
import { rovingKeys } from './rovingKeys.js';
import { morph } from './morph.js';
import { REPEAT_LABEL, REPEAT_NEXT, usePlayerActions, usePlayerValue, useProgress } from './player.jsx';
import { notice } from './toast.js';
import { Seek } from './nowplaying/Seek.jsx';
import { canSaveQueue, saveQueueAsPlaylist } from './nowplaying/queueSave.js';
import { sliderKey, volumeText } from './nowplaying/sliderKeys.js';
import { useNarrow } from './narrow.js';
import { drawPieces, useRowWindow } from './useRowWindow.jsx';
import { isTablet, touchWide, useTablet } from './tablet.js';
import { DeviceLine, DevicesButton, openDevices } from './Devices.jsx';
import { openInMusic } from './musicNav.js';
import ArtistLinks from './ArtistLinks.jsx';
import Menu, { openContextMenu } from './Menu.jsx';
import { openAddToPlaylist } from './AddToPlaylist.jsx';
import { TrackContextMenu, TrackMenuItems } from './TrackMenu.jsx';
import { useDnaPrefetch } from './dna.jsx';
import './player-bar-desktop.css';
import './player-polish.css';
import { Heart } from './konzept/Heart.jsx';
import Farbfeld from './konzept/Farbfeld.jsx';
import { useCoverColorsOn } from './konzept/useCoverColorsOn.js';

// Farbfeld im Mini-Player: deckend, ohne Auslauf nach unten
const LEISTE = [[0, 1], [1, 1]];

// Der große Player (NowPlaying) ist groß und öffnet sich erst auf Klick: Er liegt in einer eigenen Datei, die kurz nach
// dem Start im Leerlauf vorgeladen wird. Er hängt nicht an React.lazy, sondern an `NowPlaying`, das erst nach dem
// Laden gesetzt ist: morph() (View Transition) und das Hereingleiten brauchen ihn im selben Durchlauf wie den Klick.
// Geöffnet wird erst, wenn er da ist (sofort, sobald vorgeladen).
let NowPlaying = null;
const loadNow = () =>
  import('./NowPlaying.jsx').then((module) => {
    NowPlaying = module.default;
    return module;
  });
const NowPanel = lazy(() => import('./NowPanel.jsx'));
const Lyrics = lazy(() => loadNow().then((module) => ({ default: module.Lyrics })));

// Die Spalte rechts zeigt zuerst so viele Titel; „Weitere N Titel“ holt jeweils MORE nach. Das Zeichnen von
// Hunderten Zeilen mit Cover ließ das Tablet beim Öffnen der Spalte und bei jedem Titelwechsel ruckeln.
const FIRST = 60;
const MORE = 100;

// Eine Zeile der Warteschlange; i ist immer der Platz in der ganzen Warteschlange, auch wenn nur ein Teil gezeigt
// wird. Die Zeile zeichnet nur neu, wenn sich ihr eigener Zustand ändert (state: on/past/leer, mark: Ziehklasse),
// nicht bei jedem Titelwechsel für die ganze Liste. Alles andere kommt als feste Funktion oder aus einer Ablage.
const QueueRow = memo(function QueueRow({ t, i, state, mark, fingers, touch, drag, setDragging, setOver, endDrag, grab }) {
  const { jumpTo, removeFromQueue, moveInQueue } = usePlayerActions();
  const current = state === 'on';
  return (
    <li
      className={[state, mark].filter(Boolean).join(' ')}
      data-q={i}
      draggable={!current && !fingers}
      {...(fingers && !current ? touch.row(i) : {})}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', t.name);
        setDragging(i);
      }}
      onDragOver={(e) => {
        if (drag.current.dragging === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (drag.current.over !== i) setOver(i);
      }}
      onDrop={(e) => {
        if (drag.current.dragging === null) return;
        e.preventDefault();
        moveInQueue(drag.current.dragging, i);
        endDrag();
      }}
      onDragEnd={endDrag}
      title={!current ? 'Ziehen zum Umsortieren' : undefined}
      onContextMenu={(e) => {
        if (!openContextMenu(e, { atPointer: true })) e.preventDefault();
      }}
    >
      <button className="queue-track" onClick={() => jumpTo(i)} aria-current={current ? 'true' : undefined}>
        <Cover id={t.imageId} size={80} />
        <span>
          <strong title={t.name}>{t.name}</strong>
          <small title={t.artist}>{t.radioFrom ? `${t.artist} · Radio zu ${t.radioFrom}` : t.jamBy ? `${t.artist} · von ${t.jamBy}` : t.suggested ? `${t.artist} · Empfohlen` : t.artist}</small>
        </span>
      </button>
      <Menu label={`${t.name}: mehr`} head={{ imageId: t.imageId, title: t.name, subtitle: t.artist }}>
        <QueueMenuItems t={t} i={i} />
      </Menu>
      {/* Mit der Maus bleibt das Kreuz zum schnellen Entfernen; am Finger entfernt das Wischen nach links */}
      {!current && !fingers && (
        <button className="icon-btn" onClick={() => removeFromQueue(i)} aria-label={`${t.name} entfernen`}>
          <Icon name="close" size={14} />
        </button>
      )}
      {fingers && !current && grab && (
        <button className="icon-btn queue-grip" data-queue-edit aria-label={`${t.name} verschieben`} {...touch.grip()}>
          <Icon name="menu" size={18} />
        </button>
      )}
    </li>
  );
});

// Menü einer Zeile der Warteschlange. Ein kommender Titel wird als Nächstes nach vorn geschoben statt ein zweites
// Mal eingereiht; ein schon gelaufener wird neu eingereiht.
function QueueMenuItems({ t, i }) {
  const { removeFromQueue, moveInQueue, playNext } = usePlayerActions();
  const index = usePlayerValue((p) => p.index);
  const next = i > index + 1 ? () => moveInQueue(i, index + 1) : i < index ? () => playNext([t]) : null;
  return (
    <TrackMenuItems track={t} onNext={next} queue={i < index}>
      {i !== index && (
        <button role="menuitem" onClick={() => removeFromQueue(i)}>
          Aus der Warteschlange entfernen
        </button>
      )}
    </TrackMenuItems>
  );
}

// Eine der beiden Listen in der Spalte. Mit der Maus stehen nur die Zeilen im und um das Bild im Dokument; am Tablet (off)
// alle gezeigten, weil das Ziehen mit dem Finger die Plätze aller Zeilen braucht (queueGestures.js).
// at: Platz der n-ten Zeile in der ganzen Warteschlange; nth: umgekehrt
function QueueList({ count, at, nth, draw, dragging, off }) {
  const { list, long, style, pieces } = useRowWindow({ total: count, kind: 'queue', scroller: '.queue-body', off, hold: dragging === null ? null : nth(dragging), rowOf: (row) => nth(Number(row.dataset.q)) });
  return <ol ref={list} className={long.trim() || undefined} style={style}>{drawPieces(pieces, (n) => draw(at(n)))}</ol>;
}

// docked: als rechte Spalte neben dem Inhalt (PC) statt als schwebendes Fenster
function Queue({ onClose, docked = false }) {
  // Nur die Ausschnitte, die die Liste braucht: Lautstärke, Pause oder Fortschritt zeichnen sie nicht neu
  const queue = usePlayerValue((p) => p.queue);
  const keys = useMemo(() => queueKeys(queue), [queue]);
  const index = usePlayerValue((p) => p.index);
  const origin = usePlayerValue((p) => p.origin);
  const { removeFromQueue, clearQueue, moveInQueue } = usePlayerActions();
  const ref = useRef(null);
  // Rechte Spalte am PC wie bei Spotify: Reiter „Warteschlange“ und „Zuletzt gespielt“
  const [tab, setTab] = useState('queue');
  // Wie viele Titel je Reiter gezeigt werden (nur in der Spalte, siehe FIRST)
  // Gekürzt wird nur am Touch-Tablet; am PC mit Maus bleibt die Spalte vollständig wie bisher
  const [shown, setShown] = useState(() => (touchWide() ? { queue: FIRST, past: FIRST } : { queue: Infinity, past: Infinity }));
  const more = (key) => setShown((now) => ({ ...now, [key]: now[key] + MORE }));
  // Ziehen zum Umsortieren: welcher Titel gezogen wird und vor welchem er gerade schwebt. Die Zeilen lesen den
  // Stand aus drag (eine Ablage), damit nicht jede Zeile bei jedem Zeiger-Schritt neu zeichnet.
  const [dragging, setDraggingState] = useState(null);
  const [over, setOverState] = useState(null);
  const drag = useRef({ dragging: null, over: null });
  const setDragging = useCallback((value) => {
    drag.current.dragging = value;
    setDraggingState(value);
  }, []);
  const setOver = useCallback((value) => {
    drag.current.over = value;
    setOverState(value);
  }, []);
  const endDrag = useCallback(() => {
    setDragging(null);
    setOver(null);
  }, [setDragging, setOver]);
  // Am Handy gibt es kein HTML-Ziehen: Der Griff rechts (≡) zieht die Zeile mit dem Finger, nach links wischen entfernt sie
  const narrow = useNarrow();
  // Das Tablet (PC-Layout mit Finger) nutzt dieselben Fingergesten: HTML-Ziehen taugt dort nicht
  const fingers = useTablet() || narrow;
  const gestures = useQueueGestures({ move: moveInQueue, remove: removeFromQueue, setDragging });
  // Die Gesten hängen am Element (swipe.js) und lesen ihren Stand selbst; für die Zeilen genügt eine feste Hülle
  const gesturesNow = useRef(gestures);
  gesturesNow.current = gestures;
  const touch = useMemo(() => ({ row: (i) => gesturesNow.current.row(i), grip: () => gesturesNow.current.grip() }), []);

  // Am Handy ein Bottom-Sheet mit zwei Rastpunkten (halbe Höhe und Vollbild, siehe queueSheet in queueGestures.js)
  const sheetMode = narrow && !docked;
  const scrim = useRef(null);
  const sheet = useQueueSheet({ active: sheetMode, sheetRef: ref, scrimRef: scrim, scroller: 'ol', head: '.queue-handle, header', onClose });

  useEffect(() => {
    if (!docked) ref.current.focus({ preventScroll: true });
    const on = ref.current.querySelector('.on');
    const list = on?.closest('ol');
    // Im Sheet liegt die Liste außerhalb des Bildes: Nur die Liste scrollen, nicht die Seite
    if (sheetMode && list) list.scrollTop = on.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    // In der Spalte steht der laufende Titel immer ganz oben: Scrollen schöbe nur „Aktueller Titel“ aus dem Bild
    else if (!docked) on?.scrollIntoView({ block: 'start' });
  }, [docked, sheetMode]);

  const mark = (i) => {
    if (dragging === null) return '';
    if (dragging === i) return 'dragging';
    return over === i ? (dragging < i ? 'drop-after' : 'drop-before') : '';
  };
  const row = (t, i) => (
    <QueueRow
      key={keys[i]}
      t={t}
      i={i}
      state={i === index ? 'on' : i < index ? 'past' : ''}
      mark={mark(i)}
      fingers={fingers}
      touch={touch}
      drag={drag}
      setDragging={setDragging}
      setOver={setOver}
      endDrag={endDrag}
      grab={!(docked && tab === 'past')}
    />
  );

  const hasNext = index < queue.length - 1;
  // Speichern geht nur mit Titeln aus Jellyfin; Spotify-Titel und lokale Dateien fallen heraus. Ohne einen davon kein Knopf.
  const savable = hasNext && canSaveQueue(queue, index);
  const escape = (e) => {
    if (e.key === 'Escape') (sheetMode ? sheet.dismiss() : onClose());
  };

  // Am PC als Spalte: oben die Reiter, darunter „Aktueller Titel“ und „Als Nächstes aus …“ getrennt
  if (docked) {
    const upcoming = queue.length - index - 1;
    const upcomingShown = Math.min(upcoming, shown.queue);
    const pastShown = Math.min(index, shown.past);
    const draw = (i) => row(queue[i], i);
    const after = (n) => index + 1 + n;
    const before = (n) => index - 1 - n;
    return (
      <aside ref={ref} className="queue docked" aria-label="Warteschlange" tabIndex={-1} onKeyDown={escape}>
        <header>
          <div className="queue-tabs" role="tablist" aria-label="Warteschlange" onKeyDown={rovingKeys}>
            <button role="tab" aria-selected={tab === 'queue'} tabIndex={tab === 'queue' ? 0 : -1} onClick={() => setTab('queue')}>
              Warteschlange
            </button>
            <button role="tab" aria-selected={tab === 'past'} tabIndex={tab === 'past' ? 0 : -1} onClick={() => setTab('past')}>
              Zuletzt gespielt
            </button>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Warteschlange schließen">
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="queue-body" role="tabpanel" aria-label={tab === 'queue' ? 'Warteschlange' : 'Zuletzt gespielt'}>
          {tab === 'queue' ? (
            <>
              <h3>Läuft gerade</h3>
              <ol>{queue[index] && row(queue[index], index)}</ol>
              {hasNext && (
                <>
                  <div className="queue-sub">
                    <h3>{origin?.name ? `Als Nächstes aus: ${origin.name}` : 'Als Nächstes'}</h3>
                    <span className="queue-sub-actions">
                      {savable && (
                        <button className="link" onClick={() => saveQueueAsPlaylist(queue, index)}>
                          Als Playlist speichern
                        </button>
                      )}
                      <button className="link" onClick={clearQueue} data-queue-edit>
                        Leeren
                      </button>
                    </span>
                  </div>
                  <QueueList key="queue" count={upcomingShown} at={after} nth={(i) => i - index - 1} draw={draw} dragging={dragging} off={fingers} />
                  {upcoming > upcomingShown && (
                    <button className="link queue-more" onClick={() => more('queue')}>
                      Weitere {upcoming - upcomingShown} Titel
                    </button>
                  )}
                </>
              )}
            </>
          ) : index > 0 ? (
            <>
              <QueueList key="past" count={pastShown} at={before} nth={(i) => index - 1 - i} draw={draw} dragging={dragging} off={fingers} />
              {index > pastShown && (
                <button className="link queue-more" onClick={() => more('past')}>
                  Weitere {index - pastShown} Titel
                </button>
              )}
            </>
          ) : (
            <p className="queue-empty">Hier steht, was in dieser Warteschlange schon lief.</p>
          )}
        </div>
      </aside>
    );
  }

  if (sheetMode) {
    return (
      <>
        <div ref={scrim} className="queue-scrim" onClick={sheet.dismiss} aria-hidden="true" />
        <aside ref={ref} className="queue queue-sheet" aria-label="Warteschlange" tabIndex={-1} onKeyDown={escape}>
          <button type="button" className="queue-handle" onClick={sheet.toggle} aria-label="Warteschlange vergrößern oder verkleinern">
            <span aria-hidden="true" />
          </button>
          <header>
            <h2>Warteschlange</h2>
            {hasNext && (
              <>
                {savable && (
                  <button className="ghost" onClick={() => saveQueueAsPlaylist(queue, index)}>
                    Als Playlist speichern
                  </button>
                )}
                <button className="ghost" onClick={clearQueue} data-queue-edit>
                  Leeren
                </button>
              </>
            )}
            <button className="icon-btn" onClick={sheet.dismiss} aria-label="Warteschlange schließen">
              <Icon name="close" size={18} />
            </button>
          </header>
          <ol>{queue.map(row)}</ol>
        </aside>
      </>
    );
  }

  return (
    <aside ref={ref} className="queue" aria-label="Warteschlange" tabIndex={-1} onKeyDown={escape}>
      <header>
        <h2>Warteschlange</h2>
        {hasNext && (
          <>
            {savable && (
              <button className="ghost" onClick={() => saveQueueAsPlaylist(queue, index)}>
                Als Playlist speichern
              </button>
            )}
            <button className="ghost" onClick={clearQueue} data-queue-edit>
              Leeren
            </button>
          </>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Warteschlange schließen">
          <Icon name="close" size={18} />
        </button>
      </header>
      <ol>{queue.map(row)}</ol>
    </aside>
  );
}

// Eigene Bausteine für alles, was sich mehrmals pro Sekunde ändert – der Rest der Leiste bleibt ruhig
function ProgressLine() {
  const { position, duration } = useProgress();
  const ratio = duration ? Math.min(1, position / duration) : 0;
  return <span className="player-progress" style={{ '--fill': `${ratio * 100}%`, '--fill-ratio': ratio }} />;
}

// Was in der rechten Spalte am PC steht: „Läuft gerade“, Songtext, Warteschlange oder nichts.
// Ohne gespeicherte Wahl gilt die alte Einstellung des Songtexts, sonst wie bei Spotify „Läuft gerade“.
const PANELS = ['now', 'lyrics', 'queue', 'none'];
function rememberedPanel() {
  try {
    const saved = localStorage.getItem('musikapp.panel');
    if (PANELS.includes(saved)) return saved;
    return localStorage.getItem('musikapp.lyrics') === 'true' ? 'lyrics' : 'now';
  } catch {
    return 'now';
  }
}

// Schmaler Tablet-Bereich (tablet.css): Die rechte Fläche liegt dort als Overlay über dem Inhalt
const OVERLAY = '(min-width: 761px) and (max-width: 1180px)';
const overlayArea = () => isTablet() && window.matchMedia(OVERLAY).matches;

// Songtext als Spalte neben dem Inhalt: bleibt offen, während man in der App unterwegs ist
function LyricsDock({ track, onClose }) {
  return (
    <aside className="lyrics-dock" aria-label="Songtext">
      <header className="panel-head">
        <div>
          <h2>Songtext</h2>
          <p>
            {track.name} · {track.artist}
          </p>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Songtext schließen">
          <Icon name="close" size={18} />
        </button>
      </header>
      <Suspense fallback={null}>
        <Lyrics track={track} key={track.id} />
      </Suspense>
    </aside>
  );
}

export default function PlayerBar() {
  // Nur die Werte, die die Leiste selbst zeigt; die Funktionen kommen aus einer Ablage, die sich nie ändert
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  const error = usePlayerValue((p) => p.error);
  const shuffle = usePlayerValue((p) => p.shuffle);
  const repeat = usePlayerValue((p) => p.repeat);
  const volume = usePlayerValue((p) => p.volume);
  const favorite = usePlayerValue((p) => (p.track ? p.isFavorite(p.track) : false));
  // MX Connect: Zeigt die Leiste ein anderes Gerät, steht hier dessen Name (siehe RemotePlayer.jsx), sonst null
  const remote = usePlayerValue((p) => p.remote) || null;
  // SongDNA vorladen: laufender und nächster Titel, damit die Karte im Player sofort voll ist (dna.jsx)
  const upNext = usePlayerValue((p) => p.queue?.[p.index + 1] || null);
  useDnaPrefetch(remote ? null : track, remote ? null : upNext);
  const p = usePlayerActions();
  const [queueOpen, setQueueOpen] = useState(false);
  const [nowOpen, setNowOpen] = useState(false);
  const [nowView, setNowView] = useState('lyrics');
  // Liegt der große Player über allem, halten Seiten darunter ihre Endlos-Bewegung an (SongDNA-Netz, dna.css)
  useEffect(() => {
    document.documentElement.classList.toggle('np-open', nowOpen);
    return () => document.documentElement.classList.remove('np-open');
  }, [nowOpen]);
  // Das kleine Cover der Leiste wächst zum großen Player und kehrt beim Schließen zurück
  const barCover = () => document.querySelector('.player-now .cover');
  const openNow = (view = 'lyrics') => {
    const show = () =>
      morph(
        () => {
          setNowView(view);
          setNowOpen(true);
        },
        { name: 'np', from: barCover() }
      );
    if (NowPlaying) show();
    // Lädt die Datei nicht (kein Netz, App wurde gerade aktualisiert), soll der Klick nicht still verpuffen
    else loadNow().then(show).catch(() => notice('Der Player lässt sich gerade nicht öffnen. Versuch es gleich noch einmal.', 3000));
  };
  // Der große Player wird nach dem ersten Zeichnen im Leerlauf vorgeladen, damit er beim ersten Öffnen ohne Pause erscheint
  useEffect(() => {
    const run = () => loadNow().catch(() => {});
    const timer = setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 2000 }) : run()), 1000);
    return () => clearTimeout(timer);
  }, []);
  const closeNow = (how) => {
    // Per Ziehen ist der Player schon hinausgeglitten (NowPlaying, swipe.js): gleich schließen
    if (how === 'drag') {
      setNowOpen(false);
      return;
    }
    // Am Handy gleitet der große Player nach unten hinaus (phone.css), erst danach schließt er. Am Touch-Tablet
    // genauso, dort über slideOut (swipe.js), denn die Klasse „closing“ hat dort kein eigenes Stylesheet.
    const phone = window.matchMedia('(max-width: 760px)').matches;
    const sheet = (phone || touchWide()) && document.querySelector('dialog.np[open]');
    if (sheet && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sheet.classList.add('closing');
      if (phone) setTimeout(() => setNowOpen(false), 225);
      else slideOut(sheet, () => setNowOpen(false));
      return;
    }
    morph(() => setNowOpen(false), { name: 'np', to: barCover });
  };
  // Menüleiste: großer Player und Klangregler
  useEffect(() => {
    const onCommand = (e) => {
      if (e.detail.name === 'now') openNow(e.detail.arg || 'lyrics');
    };
    window.addEventListener('app:command', onCommand);
    return () => window.removeEventListener('app:command', onCommand);
  }, []);
  const narrow = useNarrow();
  const coverColors = useCoverColorsOn();
  // Im schmalen Tablet-Bereich (Hochformat) startet die App ohne offene Fläche; der gemerkte Wert bleibt dabei
  // stehen und wird erst überschrieben, wenn man selbst eine Fläche öffnet oder schließt
  const startClosed = useRef(overlayArea());
  const [panel, setPanelState] = useState(() => (startClosed.current ? 'none' : rememberedPanel()));
  const setPanel = useCallback((value) => {
    startClosed.current = false;
    setPanelState(value);
  }, []);
  useEffect(() => {
    if (startClosed.current) return;
    try {
      localStorage.setItem('musikapp.panel', panel);
    } catch {
      // Ohne Speicher bleibt die Wahl nur bis zum Neuladen
    }
  }, [panel]);
  // Fläche schließen, ohne die gemerkte Wahl zu überschreiben (Drehen, Zurück-Taste): startClosed hält den
  // Speicher-Effekt an, bis man selbst wieder eine Fläche öffnet oder schließt
  const dropPanel = useCallback(() => {
    startClosed.current = true;
    setPanelState('none');
  }, []);
  const panelNow = useRef(panel);
  panelNow.current = panel;
  // Drehen ins Hochformat: Die Fläche läge nun als Overlay über dem Inhalt und würde ihn verdecken, also schließt
  // sie. Zurück ins Querformat kommt die gemerkte Wahl wieder, solange man in der Zwischenzeit nichts selbst geöffnet hat.
  useEffect(() => {
    const list = window.matchMedia(OVERLAY);
    const onChange = () => {
      if (!isTablet()) return;
      if (list.matches) dropPanel();
      else if (startClosed.current) setPanelState(rememberedPanel());
    };
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [dropPanel]);
  // Zurück-Taste der Android-App (native/android.js): schließt eine offene Fläche rechts, die als Overlay liegt.
  // Wer etwas geschlossen hat, ruft preventDefault: Dann navigiert die App nicht auch noch zurück.
  useEffect(() => {
    const onClosePanel = (e) => {
      if (e.defaultPrevented || !overlayArea() || panelNow.current === 'none') return;
      dropPanel();
      e.preventDefault();
    };
    window.addEventListener('app:close-panel', onClosePanel);
    return () => window.removeEventListener('app:close-panel', onClosePanel);
  }, [dropPanel]);
  // Tablet hochkant: Öffnet die Fläche selbst eine Seite (SongDNA „Entdecken“, Album, Künstler), schließt sie, sonst
  // läge sie über der Seite, die gerade aufging
  useEffect(() => {
    const onMusicOpen = () => {
      if (overlayArea() && panelNow.current !== 'none') dropPanel();
    };
    window.addEventListener('app:music-open', onMusicOpen);
    return () => window.removeEventListener('app:music-open', onMusicOpen);
  }, [dropPanel]);
  // Ein Knopf der Leiste zeigt seine Ansicht rechts an; nochmal drücken schließt die Spalte
  const togglePanel = (name) => setPanel((current) => (current === name ? 'none' : name));
  const queueButton = useRef(null);
  // Tablet, schmal: Tippen in den Inhalt neben der Fläche schließt sie. Der Tipp zählt erst beim Loslassen (wer
  // scrollt, schließt nichts) und löst nichts im Inhalt aus: Das folgende click wird einmal verschluckt.
  const open = panel !== 'none';
  useEffect(() => {
    if (!open || narrow) return undefined;
    const inside = '.queue.docked, .now-panel, .lyrics-dock, footer.player, dialog, [popover], .menu, .notice-toast';
    let start = null;
    const down = (e) => {
      start = null;
      if (e.pointerType === 'mouse' || !overlayArea() || e.target.closest?.(inside)) return;
      start = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
    };
    const up = (e) => {
      const s = start;
      start = null;
      if (!s || s.id !== e.pointerId || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 16 || e.timeStamp - s.t > 800) return;
      setPanel('none');
      const swallow = (click) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 400);
    };
    const cancel = () => {
      start = null;
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', cancel, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', cancel, true);
    };
  }, [open, narrow, setPanel]);

  if (!track) return null;

  const closeQueue = () => {
    setQueueOpen(false);
    queueButton.current?.focus();
  };
  const closePanel = () => setPanel('none');
  // Die rechte Spalte gibt es nur am PC; solange der große Player offen ist, tritt sie zurück
  const docked = !narrow && !nowOpen ? panel : 'none';

  return (
    <>
      {queueOpen && narrow && <Queue onClose={closeQueue} />}
      {nowOpen && NowPlaying && <NowPlaying key={nowView} view={nowView} onClose={closeNow} />}
      {docked === 'now' && (
        <Suspense fallback={null}>
          <NowPanel onBig={() => openNow()} onQueue={() => setPanel('queue')} onClose={closePanel} />
        </Suspense>
      )}
      {docked === 'lyrics' && <LyricsDock track={track} onClose={closePanel} />}
      {docked === 'queue' && <Queue docked onClose={closePanel} />}
      <RootClass name="has-player" />
      <footer className="player">
        {/* Handy: Der Mini-Player trägt dasselbe Farbfeld wie der große Player (konzept/licht.css) */}
        {narrow && coverColors && track.imageId && <Farbfeld className="leiste-feld" imageId={track.imageId} fall={LEISTE} />}
        <span className="sr-only" aria-live="polite">
          {playing ? `Jetzt läuft ${track.name} von ${track.artist}` : ''}
        </span>
        {/* Beim Titelwechsel die alte Fortschrittslinie nicht rückwärts laufen lassen. */}
        <ProgressLine key={narrow ? track.id : 'wide'} />
        <div className="player-left">
          {/* Auf dem Handy: nach links wischen springt weiter, nach rechts zurück */}
          {/* Keine verschachtelten Knöpfe: Cover und Titel sind eigene Knöpfe, die Künstlerzeile steht daneben.
              Am Handy (schmal) gilt wie bisher die ganze Fläche als ein Tipp auf „groß anzeigen“. */}
          <div
            className="player-now"
            onClick={narrow ? () => openNow() : undefined}
            onContextMenu={(e) => openContextMenu(e, { atPointer: true })}
            {...swipe({
              onLeft: () => {
                tap();
                p.next();
              },
              onRight: () => {
                tap();
                p.previous();
              },
              exit: true,
            })}
          >
            {/* Rechtsklick auf den laufenden Titel: dasselbe Menü wie in den Listen */}
            <TrackContextMenu track={track} onNext={null} queue={false} />
            <button className="player-cover" onClick={narrow ? undefined : () => openNow()} aria-label={`${track.name} von ${track.artist} groß anzeigen`}>
              <CoverSwap id={track.imageId} size={120} />
            </button>
            {/* Neuer Titel: Text blendet kurz über (player-motion.css) */}
            <span key={`text-${track.id}`} className="player-text">
              <button
                className={!narrow && track.albumId ? 'player-title has-album' : 'player-title'}
                onClick={narrow ? undefined : track.albumId ? () => openInMusic({ type: 'album', id: track.albumId, name: track.album }) : () => openNow()}
                aria-label={!narrow && track.albumId ? `${track.name}, zum Album ${track.album}` : undefined}
              >
                <strong title={track.name}>{track.name}</strong>
              </button>
              {/* Am Handy steht bei einem anderen Gerät wie bei Spotify statt des Künstlers das Gerät in Grün */}
              <small
                className={remote && narrow && !error ? 'player-device' : undefined}
                role={error ? 'alert' : undefined}
                title={error || (remote && narrow ? remote.name : track.artist)}
              >
                {/* Am Handy öffnet die ganze Zeile den großen Player; Künstler bleibt dort Text */}
                {/* Der grüne Gerätename öffnet MX Connect (wie das Symbol rechts), nicht den großen Player */}
                {error ||
                  (remote && narrow ? (
                    <button
                      className="player-device-pick"
                      onClick={(e) => {
                        e.stopPropagation();
                        openDevices();
                      }}
                      aria-label={`Spielt auf ${remote.name}. MX Connect öffnen`}
                    >
                      <DeviceLine name={remote.name} kind={remote.kind} tablet={remote.tablet} />
                    </button>
                  ) : narrow ? (
                    track.artist
                  ) : (
                    <ArtistLinks track={track} inherit />
                  ))}
              </small>
            </span>
          </div>
          {/* Am Handy steht links neben Abspielen MX Connect statt des Herzens (das Herz bleibt im großen Player) */}
          {narrow ? (
            <DevicesButton size={22} />
          ) : (
            !track.local && (
              <button
                className={favorite ? 'icon-btn lit' : 'icon-btn'}
                onClick={(e) => {
                  tap();
                  // Wie bei Spotify: Der erste Klick speichert, danach öffnet das Herz die Auswahl der Playlists
                  if (favorite && !track.spotify) openAddToPlaylist([{ id: track.id, name: track.name }], e.currentTarget);
                  else p.toggleFavorite(track);
                }}
                aria-pressed={favorite}
                aria-haspopup={favorite && !track.spotify ? 'dialog' : undefined}
                aria-label={favorite ? (!track.spotify ? 'Gespeichert, zu Playlist hinzufügen' : 'Aus den Favoriten entfernen') : 'Zu den Favoriten'}
                title={favorite ? (!track.spotify ? 'Zu Playlist hinzufügen' : 'Aus den Favoriten entfernen (F)') : 'Zu den Favoriten (F)'}
              >
                <Heart on={favorite} id={track.id} />
              </button>
            )
          )}
        </div>

        <button className="icon-btn narrow-only" onClick={() => openNow()} aria-label="Songtext anzeigen">
          <Icon name="lyrics" />
        </button>

        <div className="player-mid">
          <div className="player-buttons">
            <button className={shuffle ? 'icon-btn lit wide-only' : 'icon-btn wide-only'} onClick={p.toggleShuffle} aria-pressed={shuffle} aria-label="Zufällige Reihenfolge" title="Zufällige Reihenfolge">
              <Icon name="shuffle" />
            </button>
            <button className="icon-btn player-prev" onClick={p.previous} aria-label="Zurück" title="Zurück (P)">
              <Icon name="previous" />
            </button>
            <button
              className="play-btn"
              onClick={() => {
                tap();
                p.toggle();
              }}
              aria-label={playing ? 'Pause' : 'Abspielen'}
            >
              <Icon name={playing ? 'pause' : 'play'} size={22} />
            </button>
            <button className="icon-btn player-next" onClick={() => p.next()} aria-label="Weiter" title="Weiter (N)">
              <Icon name="next" />
            </button>
            <button
              className={repeat === 'off' ? 'icon-btn wide-only' : 'icon-btn lit wide-only'}
              onClick={() => p.setRepeat(REPEAT_NEXT[repeat])}
              aria-label={REPEAT_LABEL[repeat]}
              title={REPEAT_LABEL[repeat]}
            >
              <Icon name="repeat" />
              {repeat === 'one' && <span className="badge">1</span>}
            </button>
          </div>
          <Seek compact />
        </div>

        <div className="player-side">
          <button className={panel === 'now' ? 'icon-btn lit' : 'icon-btn'} onClick={() => togglePanel('now')} aria-pressed={panel === 'now'} aria-label="Läuft gerade" title="Läuft gerade (rechte Spalte)">
            <Icon name="now" />
          </button>
          <button className={panel === 'lyrics' ? 'icon-btn lit' : 'icon-btn'} onClick={() => togglePanel('lyrics')} aria-pressed={panel === 'lyrics'} aria-label="Songtext" title="Songtext neben dem Inhalt anzeigen">
            <Icon name="lyrics" />
          </button>
          <button
            ref={queueButton}
            className={(narrow ? queueOpen : panel === 'queue') ? 'icon-btn lit' : 'icon-btn'}
            onClick={() => (narrow ? (queueOpen ? closeQueue() : setQueueOpen(true)) : togglePanel('queue'))}
            aria-label="Warteschlange"
            aria-pressed={narrow ? queueOpen : panel === 'queue'}
            title="Warteschlange"
          >
            <Icon name="queue" />
          </button>
          {/* Andere Geräte des Kontos steuern (Devices.jsx) */}
          <DevicesButton />
          <div className="volume">
            <button className="icon-btn" onClick={p.toggleMute} aria-label={volume > 0 ? 'Stumm schalten' : 'Ton einschalten'} title="Stumm (M)">
              <Icon name={volume > 0 ? 'volume' : 'mute'} />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => p.setVolume(Number(e.target.value))}
              onKeyDown={(e) => {
                // Pfeile in 5-%-Schritten statt 1 %, Bild hoch/runter in 20-%-Schritten
                const next = sliderKey(e, { value: volume, min: 0, max: 1, small: 0.05, big: 0.2 });
                if (next === null) return;
                e.preventDefault();
                e.stopPropagation();
                p.setVolume(Math.round(next * 100) / 100);
              }}
              onWheel={(e) => p.setVolume(Math.max(0, Math.min(1, Math.round((volume + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100)))}
              title="Lautstärke (Mausrad oder Strg + Pfeil hoch/runter)"
              style={{ '--fill': `${volume * 100}%` }}
              aria-label="Lautstärke"
              aria-valuetext={volumeText(volume)}
            />
          </div>
        </div>
      </footer>
    </>
  );
}
