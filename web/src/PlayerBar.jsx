import { useCallback, useEffect, useRef, useState } from 'react';
import { Cover } from './Cover.jsx';
import NowPlaying, { Lyrics } from './NowPlaying.jsx';
import { clock } from './format.js';
import { Icon } from './icons.jsx';
import { swipe } from './swipe.js';
import { tap } from './haptics.js';
import { useQueueGestures } from './queueGestures.js';
import { morph } from './morph.js';
import { REPEAT_LABEL, REPEAT_NEXT, usePlayer, useProgress } from './player.jsx';
import NowPanel from './NowPanel.jsx';
import { useNarrow } from './narrow.js';
import { isTablet, useTablet } from './tablet.js';
import { DevicesButton } from './Devices.jsx';

// docked: als rechte Spalte neben dem Inhalt (PC) statt als schwebendes Fenster
function Queue({ onClose, docked = false }) {
  const { queue, index, jumpTo, removeFromQueue, clearUpcoming, moveInQueue, origin } = usePlayer();
  const ref = useRef(null);
  // Rechte Spalte am PC wie bei Spotify: Reiter „Warteschlange“ und „Zuletzt gespielt“
  const [tab, setTab] = useState('queue');
  // Ziehen zum Umsortieren: welcher Titel gezogen wird und vor welchem er gerade schwebt
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const endDrag = () => {
    setDragging(null);
    setOver(null);
  };
  // Am Handy gibt es kein HTML-Ziehen: Der Griff rechts (≡) zieht die Zeile mit dem Finger, nach links wischen entfernt sie
  const narrow = useNarrow();
  // Das Tablet (PC-Layout mit Finger) nutzt dieselben Fingergesten: HTML-Ziehen taugt dort nicht
  const fingers = useTablet() || narrow;
  const touch = useQueueGestures({ move: moveInQueue, remove: removeFromQueue, setDragging, setOver });

  useEffect(() => {
    if (!docked) ref.current.focus();
    ref.current.querySelector('.on')?.scrollIntoView({ block: 'start' });
  }, [docked]);

  // Eine Zeile der Liste; i ist immer der Platz in der ganzen Warteschlange, auch wenn nur ein Teil gezeigt wird
  const row = (t, i) => (
          <li
            key={`${t.id}-${i}`}
            className={[i === index ? 'on' : i < index ? 'past' : '', dragging === i && 'dragging', over === i && dragging !== null && dragging !== i && (dragging < i ? 'drop-after' : 'drop-before')].filter(Boolean).join(' ')}
            draggable={i !== index && !fingers}
            {...(fingers && i !== index ? touch.row(i) : {})}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', t.name);
              setDragging(i);
            }}
            onDragOver={(e) => {
              if (dragging === null) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (over !== i) setOver(i);
            }}
            onDrop={(e) => {
              if (dragging === null) return;
              e.preventDefault();
              moveInQueue(dragging, i);
              endDrag();
            }}
            onDragEnd={endDrag}
            title={i !== index ? 'Ziehen zum Umsortieren' : undefined}
          >
            <button className="queue-track" onClick={() => jumpTo(i)} aria-current={i === index ? 'true' : undefined}>
              <Cover id={t.imageId} size={80} />
              <span>
                <strong>{t.name}</strong>
                <small>{t.artist}</small>
              </span>
            </button>
            {i !== index && (
              <button className="icon-btn" onClick={() => removeFromQueue(i)} aria-label={`${t.name} entfernen`}>
                <Icon name="close" size={14} />
              </button>
            )}
            {fingers && i !== index && (
              <button className="icon-btn queue-grip" aria-label={`${t.name} verschieben`} {...touch.grip(i)}>
                <Icon name="menu" size={18} />
              </button>
            )}
          </li>
  );

  const hasNext = index < queue.length - 1;
  const escape = (e) => {
    if (e.key === 'Escape') onClose();
  };

  // Am PC als Spalte: oben die Reiter, darunter „Aktueller Titel“ und „Als Nächstes aus …“ getrennt
  if (docked) {
    const past = queue.map((t, i) => [t, i]).slice(0, index).reverse();
    return (
      <aside ref={ref} className="queue docked" aria-label="Warteschlange" tabIndex={-1} onKeyDown={escape}>
        <header>
          <div className="queue-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'queue'} onClick={() => setTab('queue')}>
              Warteschlange
            </button>
            <button role="tab" aria-selected={tab === 'past'} onClick={() => setTab('past')}>
              Zuletzt gespielt
            </button>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Warteschlange schließen">
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="queue-body">
          {tab === 'queue' ? (
            <>
              <h3>Aktueller Titel</h3>
              <ol>{queue[index] && row(queue[index], index)}</ol>
              {hasNext && (
                <>
                  <div className="queue-sub">
                    <h3>{origin?.name ? `Als Nächstes aus: ${origin.name}` : 'Als Nächstes'}</h3>
                    <button className="link" onClick={clearUpcoming}>
                      Leeren
                    </button>
                  </div>
                  <ol>{queue.map((t, i) => (i > index ? row(t, i) : null))}</ol>
                </>
              )}
            </>
          ) : past.length ? (
            <ol>{past.map(([t, i]) => row(t, i))}</ol>
          ) : (
            <p className="queue-empty">Hier steht, was in dieser Warteschlange schon lief.</p>
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside ref={ref} className="queue" aria-label="Warteschlange" tabIndex={-1} onKeyDown={escape}>
      <header>
        <h2>Warteschlange</h2>
        {hasNext && (
          <button className="ghost" onClick={clearUpcoming}>
            Leeren
          </button>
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

function Seek() {
  const { seek } = usePlayer();
  const { position, duration } = useProgress();
  return (
    <div className="player-seek">
      <span className="mono">{clock(position)}</span>
      <input
        type="range"
        min={0}
        max={duration || 0}
        step={0.5}
        value={Math.min(position, duration || 0)}
        onChange={(e) => seek(Number(e.target.value))}
        style={{ '--fill': `${duration ? (position / duration) * 100 : 0}%` }}
        aria-label="Position im Titel"
      />
      <span className="mono">{clock(duration)}</span>
    </div>
  );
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
const overlayArea = () => isTablet() && window.matchMedia('(min-width: 761px) and (max-width: 1180px)').matches;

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
      <Lyrics track={track} key={track.id} />
    </aside>
  );
}

export default function PlayerBar() {
  const p = usePlayer();
  const [queueOpen, setQueueOpen] = useState(false);
  const [nowOpen, setNowOpen] = useState(false);
  const [nowView, setNowView] = useState('lyrics');
  // Das kleine Cover der Leiste wächst zum großen Player und kehrt beim Schließen zurück
  const barCover = () => document.querySelector('.player-now > .cover');
  const openNow = (view = 'lyrics') => {
    morph(
      () => {
        setNowView(view);
        setNowOpen(true);
      },
      { name: 'np', from: barCover() }
    );
  };
  const closeNow = (how) => {
    // Per Ziehen ist der Player schon hinausgeglitten (NowPlaying, swipe.js): gleich schließen
    if (how === 'drag') {
      setNowOpen(false);
      return;
    }
    // Am Handy gleitet der große Player nach unten hinaus (phone.css), erst danach schließt er
    const sheet = window.matchMedia('(max-width: 760px)').matches && document.querySelector('dialog.np[open]');
    if (sheet && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sheet.classList.add('closing');
      setTimeout(() => setNowOpen(false), 225);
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
  // Ein Knopf der Leiste zeigt seine Ansicht rechts an; nochmal drücken schließt die Spalte
  const togglePanel = (name) => setPanel((current) => (current === name ? 'none' : name));
  const queueButton = useRef(null);
  const { track } = p;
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
      if (!s || s.id !== e.pointerId || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10 || e.timeStamp - s.t > 600) return;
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
  const favorite = p.isFavorite(track);
  // Die rechte Spalte gibt es nur am PC; solange der große Player offen ist, tritt sie zurück
  const docked = !narrow && !nowOpen ? panel : 'none';

  return (
    <>
      {queueOpen && narrow && <Queue onClose={closeQueue} />}
      {nowOpen && <NowPlaying key={nowView} view={nowView} onClose={closeNow} />}
      {docked === 'now' && <NowPanel onBig={() => openNow()} onQueue={() => setPanel('queue')} onClose={closePanel} />}
      {docked === 'lyrics' && <LyricsDock track={track} onClose={closePanel} />}
      {docked === 'queue' && <Queue docked onClose={closePanel} />}
      <footer className="player">
        <span className="sr-only" aria-live="polite">
          {p.playing ? `Jetzt läuft ${track.name} von ${track.artist}` : ''}
        </span>
        <ProgressLine />
        <div className="player-left">
          {/* Auf dem Handy: nach links wischen springt weiter, nach rechts zurück */}
          <button
            className="player-now"
            onClick={() => openNow()}
            aria-label={`${track.name} von ${track.artist} groß anzeigen`}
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
            <Cover key={track.id} id={track.imageId} size={120} />
            {/* Neuer Titel: Text blendet kurz über (player-motion.css) */}
            <span key={`text-${track.id}`} className="player-text">
              <strong>{track.name}</strong>
              <small role={p.error ? 'alert' : undefined}>{p.error || track.artist}</small>
            </span>
          </button>
          <button
            className={favorite ? 'icon-btn lit' : 'icon-btn'}
            onClick={() => {
              tap();
              p.toggleFavorite(track);
            }}
            aria-pressed={favorite}
            aria-label={favorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
            title={favorite ? 'Aus den Favoriten entfernen (F)' : 'Zu den Favoriten (F)'}
          >
            <Icon name={favorite ? 'heart-full' : 'heart'} />
          </button>
        </div>

        <button className="icon-btn narrow-only" onClick={() => openNow()} aria-label="Songtext anzeigen">
          <Icon name="lyrics" />
        </button>

        <div className="player-mid">
          <div className="player-buttons">
            <button className={p.shuffle ? 'icon-btn lit wide-only' : 'icon-btn wide-only'} onClick={p.toggleShuffle} aria-pressed={p.shuffle} aria-label="Zufällige Reihenfolge" title="Zufällige Reihenfolge">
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
              aria-label={p.playing ? 'Pause' : 'Abspielen'}
            >
              <Icon name={p.playing ? 'pause' : 'play'} size={22} />
            </button>
            <button className="icon-btn player-next" onClick={() => p.next()} aria-label="Weiter" title="Weiter (N)">
              <Icon name="next" />
            </button>
            <button
              className={p.repeat === 'off' ? 'icon-btn wide-only' : 'icon-btn lit wide-only'}
              onClick={() => p.setRepeat(REPEAT_NEXT[p.repeat])}
              aria-label={REPEAT_LABEL[p.repeat]}
              title={REPEAT_LABEL[p.repeat]}
            >
              <Icon name="repeat" />
              {p.repeat === 'one' && <span className="badge">1</span>}
            </button>
          </div>
          <Seek />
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
            <button className="icon-btn" onClick={p.toggleMute} aria-label={p.volume > 0 ? 'Stumm schalten' : 'Ton einschalten'} title="Stumm (M)">
              <Icon name={p.volume > 0 ? 'volume' : 'mute'} />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={p.volume}
              onChange={(e) => p.setVolume(Number(e.target.value))}
              onWheel={(e) => p.setVolume(Math.max(0, Math.min(1, Math.round((p.volume + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100)))}
              title="Lautstärke (Mausrad oder Strg + Pfeil hoch/runter)"
              style={{ '--fill': `${p.volume * 100}%` }}
              aria-label="Lautstärke"
            />
          </div>
        </div>
      </footer>
    </>
  );
}
