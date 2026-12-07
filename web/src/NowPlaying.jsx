import { flushSync } from 'react-dom';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, cover, jf } from './api.js';
import { Cover } from './Cover.jsx';
import { DevicesButton } from './Devices.jsx';
import Dialog from './Dialog.jsx';
import { clock } from './format.js';
import { Icon } from './icons.jsx';
import Menu, { openContextMenu } from './Menu.jsx';
import { TrackMenuItems } from './TrackMenu.jsx';
import ArtistLinks, { openArtist, openArtistTarget } from './ArtistLinks.jsx';
import { artistsOf } from './artistNames.js';
import { localImage } from './offline.js';
import { MS } from './motion.js';
import { EASE_OUT, clearMotion, dragToClose, slideIn, slideOut, swipe as fingerSwipe } from './swipe.js';
import { useNarrow } from './narrow.js';
import { isTablet, touchWide, useTablet } from './tablet.js';
import './tablet-player.css';
import './lyrics-empty.css';
import { tap } from './haptics.js';
import { useQueueGestures, useQueueSheet } from './queueGestures.js';
import { queueKeys } from './queueKeys.js';
import { useActiveLine, useLyricsData } from './lyricsData.js';
import PlayerDepth, { PlayerMiniBar } from './PlayerDepth.jsx';
import VideoSwitch from './VideoSwitch.jsx';
import { Aura, useLive, usePulse } from './live.jsx';
import { CoverFlow } from './CoverFlow.jsx';
import { EQ_BANDS, EQ_PRESETS, REPEAT_LABEL, REPEAT_NEXT, usePlayer, usePlayerActions, usePlayerValue, useProgress } from './player.jsx';
import './queue-actions.css';
import { calm } from './util.js';
import { WindowButtons } from './TitleBar.jsx';

const BARS = 48;

function drawBars(canvas, ctx, levels, color) {
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = color;
  const step = width / (BARS * 2);
  const bar = Math.max(2, step * 0.56);
  for (let i = 0; i < BARS; i++) {
    const h = Math.max(bar, levels[i] * height * 0.95);
    ctx.globalAlpha = 0.35 + levels[i] * 0.65;
    for (const x of [width / 2 + i * step, width / 2 - (i + 1) * step]) {
      ctx.beginPath();
      ctx.roundRect(x + (step - bar) / 2, (height - h) / 2, bar, h, bar / 2);
      ctx.fill();
    }
  }
}

// Frequenzbalken, gespiegelt um die Mitte. Tiefe Töne liegen innen.
function Visualizer() {
  const { analyser, playing, track } = usePlayer();
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const levels = new Float32Array(BARS);
    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * ratio;
      canvas.height = canvas.clientHeight * ratio;
    };
    fit();

    // Wer weniger Bewegung möchte, bekommt ein ruhiges Standbild statt tanzender Balken
    if (calm()) {
      for (let i = 0; i < BARS; i++) levels[i] = playing ? 0.5 * Math.exp(-i / 22) + 0.06 : 0;
      drawBars(canvas, ctx, levels, getComputedStyle(canvas).color);
      return undefined;
    }

    let data = null;
    let frame;
    let tick = 0;
    let color = getComputedStyle(canvas).color;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      // Die Farbe wandert beim Titelwechsel langsam mit – dafür reicht ein Blick alle halbe Sekunde
      if (tick++ % 30 === 0) {
        color = getComputedStyle(canvas).color;
        if (canvas.width !== Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))) fit();
      }
      const node = analyser.current;
      if (node && !data) data = new Uint8Array(node.frequencyBinCount);
      if (node && playing) node.getByteFrequencyData(data);
      let moving = false;
      for (let i = 0; i < BARS; i++) {
        // Tiefe Töne liegen dicht beieinander: nach außen hin größere Schritte, ganz oben ist fast nichts mehr
        const target = node && playing ? data[Math.floor(Math.pow(i / BARS, 1.6) * data.length * 0.7)] / 255 : 0;
        levels[i] += (target - levels[i]) * (target > levels[i] ? 0.5 : 0.12);
        if (levels[i] > 0.004) moving = true;
      }
      drawBars(canvas, ctx, levels, color);
      // Pausiert und ausgeklungen: nichts mehr zu zeichnen
      if (!playing && !moving) cancelAnimationFrame(frame);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser, playing, track?.id]);

  return <canvas ref={canvasRef} className="np-visualizer" aria-hidden="true" />;
}

// Text in einer Zeile. Passt er nicht in die Breite, läuft er hin und her (CSS, player-clean.css); sonst bleibt er stehen.
function Marquee({ children, tall = false }) {
  const box = useRef(null);
  const inner = useRef(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return undefined;
    // Breite des Textes ohne Verschiebung: scrollWidth ändert sich, während die Zeile läuft
    const measure = () => setShift(Math.max(0, Math.round(inner.current.offsetWidth - node.clientWidth)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    document.fonts?.ready.then(measure);
    return () => watch.disconnect();
  }, [children]);
  const run = shift > 1;
  return (
    <span
      ref={box}
      className={run ? 'np-marq run' : 'np-marq'}
      style={{ ...(tall ? { paddingBlock: '0.7rem', marginBlock: '-0.7rem' } : null), ...(run ? { '--shift': `${shift}px`, '--dur': `${Math.max(6, shift / 28 + 3).toFixed(1)}s` } : null) }}
    >
      <span ref={inner}>{children}</span>
    </span>
  );
}

// "Aus dem Album" wird zu "Wiedergabe aus Album" (wie bei Spotify), andere Angaben bleiben
const originLabel = (label) => (/^Aus (dem|der) /.test(label) ? `Wiedergabe aus ${label.replace(/^Aus (dem|der) /, '')}` : label);

const TIME_LEFT = 'musikapp.timeLeft';

// Fortschritt und Zeiten. Beim Ziehen läuft nur die Anzeige mit, gespult wird erst beim Loslassen: So springt
// der Ton nicht bei jedem Zwischenwert. Ein Tipp auf die rechte Zeit wechselt zwischen Länge und Restzeit.
function Seek() {
  const { seek } = usePlayer();
  const { position, duration } = useProgress();
  const [drag, setDrag] = useState(null);
  const held = useRef(false);
  const wanted = useRef(null);
  const [left, setLeft] = useState(() => {
    try {
      return localStorage.getItem(TIME_LEFT) === 'on';
    } catch {
      return false;
    }
  });
  const total = duration || 0;
  const shown = drag ?? Math.min(position, total);
  const release = () => {
    if (!held.current) return;
    held.current = false;
    if (wanted.current !== null) seek(wanted.current);
    wanted.current = null;
    setDrag(null);
  };
  const toggleLeft = () => {
    tap();
    setLeft((on) => {
      try {
        localStorage.setItem(TIME_LEFT, on ? 'off' : 'on');
      } catch {
        // Ohne Speicher gilt die Wahl bis zum Schließen
      }
      return !on;
    });
  };
  return (
    <div className={drag === null ? 'player-seek np-seek' : 'player-seek np-seek scrubbing'}>
      <span className="mono">{clock(shown)}</span>
      <input
        type="range"
        min={0}
        max={total}
        step={0.5}
        value={shown}
        onPointerDown={() => {
          held.current = true;
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onBlur={release}
        onChange={(e) => {
          const value = Number(e.target.value);
          // Mit der Tastatur gibt es kein Loslassen: gleich spulen
          if (!held.current) return seek(value);
          wanted.current = value;
          return setDrag(value);
        }}
        style={{ '--fill': `${total ? (shown / total) * 100 : 0}%` }}
        aria-label="Position im Titel"
      />
      <button className="mono np-time" onClick={toggleLeft} aria-label={left ? 'Restzeit, antippen für die Länge' : 'Länge, antippen für die Restzeit'}>
        {left && total ? `-${clock(Math.max(0, total - shown))}` : clock(total)}
      </button>
    </div>
  );
}

// Eine Zeile des Songtexts: gemerkt, damit beim Weiterrücken nur die beiden Zeilen neu entstehen, die sich ändern,
// statt alle vier Mal pro Sekunde
const LyricLine = memo(function LyricLine({ line, past, current, seek }) {
  return (
    <button className={past ? 'past' : ''} aria-current={current ? 'true' : undefined} onClick={() => seek(line.at)}>
      {line.text || <Icon name="musik" size={22} />}
    </button>
  );
});

// Songtext, der mit der Musik mitläuft. Ein Klick auf eine Zeile springt dorthin.
// fill: Der Songtext hat eine große Fläche für sich (PC und Tablet im großen Player). Gibt es keinen, steht dort
// statt einer leeren Seite ein Hinweis mit der Warteschlange darunter.
export function Lyrics({ track, fill = false, go }) {
  const { seek, queue, index } = usePlayer();
  // Erneut suchen: fragt an der Ablage des Servers vorbei noch einmal bei Jellyfin und LrcLib nach
  const [attempt, setAttempt] = useState(0);
  const boxRef = useRef(null);
  const state = useLyricsData(track, attempt);
  const active = useActiveLine(state);

  useEffect(() => {
    const box = boxRef.current;
    const line = box?.querySelector('[aria-current="true"]');
    if (!line) {
      if (box && active === -1) box.scrollTop = 0;
      return;
    }
    // Immer gleitend, auch bei „weniger Bewegung“: Springt der Text, verliert man die Zeile (lyrics-grow.css)
    box.scrollTo({ top: line.offsetTop - box.clientHeight * 0.4 + line.clientHeight / 2, behavior: 'smooth' });
  }, [active, state.status]);

  if (state.status === 'loading') return <p className="np-empty">Songtext wird geladen …</p>;
  if (state.status === 'none' && fill) {
    const hasNext = index + 1 < queue.length;
    return (
      <div className="np-nolyrics">
        <div className="np-nolyrics-card">
          <span className="np-nolyrics-icon" aria-hidden="true">
            <Icon name="musik" size={30} />
          </span>
          <strong>Kein Songtext für diesen Titel</strong>
          <small>Weder Jellyfin noch LrcLib haben einen.</small>
          <button className="link" onClick={() => setAttempt((n) => n + 1)}>
            Erneut suchen
          </button>
        </div>
        {hasNext && (
          <>
            <h3 className="np-nolyrics-title">Als Nächstes</h3>
            <Upcoming go={go} />
          </>
        )}
      </div>
    );
  }
  if (state.status === 'none') {
    return (
      <p className="np-empty">
        Zu diesem Titel gibt es keinen Songtext, weder in Jellyfin noch bei LrcLib.{' '}
        <button className="link" onClick={() => setAttempt((n) => n + 1)}>
          Erneut suchen
        </button>
      </p>
    );
  }

  return (
    <div ref={boxRef} className={state.synced ? 'np-lyrics synced' : 'np-lyrics'} tabIndex={0} aria-label="Songtext">
      {state.lines.map((line, i) =>
        state.synced ? (
          <LyricLine key={i} line={line} past={i < active} current={i === active} seek={seek} />
        ) : (
          <p key={i}>{line.text || ' '}</p>
        )
      )}
    </div>
  );
}

// Zwei dezente Textknöpfe im Kopf der Warteschlange: leeren (mit Rückgängig) und als Playlist speichern.
// Nur da, wenn Titel folgen. Spotify-Titel und lokale Dateien gehören nicht in Jellyfin-Playlists und fallen heraus.
export function saveQueueAsPlaylist(queue, index) {
  const tracks = queue
    .slice(index)
    .filter((t) => t && !t.spotify && !t.local)
    .map((t) => ({ id: t.id, name: t.name }));
  if (tracks.length) window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: tracks }));
}

export function QueueActions() {
  const upcoming = usePlayerValue((p) => p.queue.length > p.index + 1);
  const queue = usePlayerValue((p) => p.queue);
  const index = usePlayerValue((p) => p.index);
  const { clearQueue } = usePlayerActions();
  if (!upcoming) return null;
  const save = () => saveQueueAsPlaylist(queue, index);
  const savable = queue.slice(index).some((t) => t && !t.spotify && !t.local);
  return (
    <div className="queue-actions">
      {savable && (
        <button type="button" className="link" onClick={save}>
          Als Playlist speichern
        </button>
      )}
      <button type="button" className="link" onClick={clearQueue} data-queue-edit>
        Warteschlange leeren
      </button>
    </div>
  );
}

// Eine Zeile von „Als Nächstes“, gemerkt. host hält Gesten und Befehle mit dem jeweils aktuellen Stand, damit eine Zeile
// nicht neu zeichnet, nur weil sich anderswo etwas ändert. i: Platz in dieser Liste (0 = der nächste Titel)
const UpcomingRow = memo(function UpcomingRow({ t, i, last, mark, host, go }) {
  // Die Geste der Zeile wird nur neu gebaut, wenn die Zeile ihren Platz wechselt
  const gestures = useMemo(() => ({ row: host.current.touch.row(i), grip: host.current.touch.grip(i) }), [host, i]);
  return (
    <li
      className={mark || undefined}
      {...gestures.row}
      onContextMenu={(e) => {
        if (!openContextMenu(e, { atPointer: true })) e.preventDefault();
      }}
    >
      <button className="np-row" onClick={() => host.current.jump(i)}>
        <Cover id={t.imageId} size={80} />
        <span>
          <strong title={t.name}>{t.name}</strong>
          <small title={t.artist}>{t.artist}</small>
        </span>
        <span className="mono">{clock(t.durationMs / 1000)}</span>
      </button>
      {/* Ziehen geht nur mit der Maus; hier lässt sich die Reihenfolge auch mit Finger und Tastatur ändern */}
      <Menu label={`${t.name}: mehr`} head={{ imageId: t.imageId, title: t.name, subtitle: t.artist }}>
        <TrackMenuItems track={t} go={go} queue={false} onNext={i > 0 ? () => host.current.move(i, 0) : null}>
          {i > 0 && (
            <button role="menuitem" data-queue-edit onClick={() => host.current.move(i, i - 1)}>
              Nach oben
            </button>
          )}
          {!last && (
            <button role="menuitem" data-queue-edit onClick={() => host.current.move(i, i + 1)}>
              Nach unten
            </button>
          )}
          <button role="menuitem" onClick={() => host.current.remove(i)}>
            Aus der Warteschlange entfernen
          </button>
        </TrackMenuItems>
      </Menu>
      <button className="icon-btn queue-grip" data-queue-edit aria-label={`${t.name} verschieben`} {...gestures.grip}>
        <Icon name="menu" size={18} />
      </button>
    </li>
  );
});

function Upcoming({ go }) {
  const queue = usePlayerValue((p) => p.queue);
  const index = usePlayerValue((p) => p.index);
  const p = usePlayerActions();
  const upcoming = useMemo(() => queue.slice(index + 1, index + 41), [queue, index]);
  const keys = useMemo(() => queueKeys(upcoming), [upcoming]);
  // Am Handy: nach links wischen entfernt, am Griff (≡) ziehen sortiert um (Stellen sind Plätze in dieser Liste)
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const host = useRef({});
  const move = (from, to) => p.moveInQueue(index + 1 + from, index + 1 + to);
  const remove = (i) => p.removeFromQueue(index + 1 + i);
  const touch = useQueueGestures({ move: (from, to) => host.current.move(from, to), remove: (i) => host.current.remove(i), setDragging, setOver });
  host.current = { touch, move, remove, jump: (i) => p.jumpTo(index + 1 + i) };
  // go kommt bei jedem Zeichnen des Players neu; die Zeilen halten eine feste Hülle
  const goNow = useRef(go);
  goNow.current = go;
  const goTo = useMemo(() => (go ? (target) => goNow.current(target) : undefined), [Boolean(go)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!upcoming.length) return <p className="np-empty">Danach ist die Warteschlange zu Ende.</p>;
  return (
    <div className="np-queue-wrap">
      <QueueActions />
      <ol className="np-queue">
        {upcoming.map((t, i) => (
          <UpcomingRow
            key={keys[i]}
            t={t}
            i={i}
            last={i === upcoming.length - 1}
            mark={dragging === null ? '' : dragging === i ? 'dragging' : over === i ? (dragging < i ? 'drop-after' : 'drop-before') : ''}
            host={host}
            go={goTo}
          />
        ))}
      </ol>
    </div>
  );
}

const hz = (value) => (value >= 1000 ? `${value / 1000} kHz` : `${value} Hz`);

// Woraus der Titel besteht: Format, Abtastrate, Datenrate
export function sourceLine(item, withBitrate = true) {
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

// Format der Datei, die gerade läuft
export function useSource(trackId) {
  const [source, setSource] = useState(null);
  useEffect(() => {
    let alive = true;
    setSource(null);
    if (!trackId) return undefined;
    jf(`Items/${trackId}`)
      .then((item) => alive && setSource(sourceLine(item)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [trackId]);
  return source;
}

function Sound({ track, source }) {
  const { eq, setEq } = usePlayer();

  const preset = EQ_PRESETS.find(([, values]) => values.every((v, i) => v === eq[i]))?.[0];

  return (
    <div className="np-sound">
      <div className="np-presets" role="group" aria-label="Voreinstellungen">
        {EQ_PRESETS.map(([name, values]) => (
          <button key={name} className="secondary" aria-pressed={preset === name} onClick={() => setEq(values)}>
            {name}
          </button>
        ))}
      </div>
      <div className="np-bands">
        {EQ_BANDS.map((band, i) => (
          <label key={band.hz}>
            <span>
              {band.label} <small>{hz(band.hz)}</small>
            </span>
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={eq[i]}
              onChange={(e) => setEq(eq.map((v, n) => (n === i ? Number(e.target.value) : v)))}
              style={{ '--fill': `${((eq[i] + 12) / 24) * 100}%` }}
              aria-valuetext={`${eq[i]} Dezibel`}
            />
            <output className="mono">
              {eq[i] > 0 ? '+' : ''}
              {eq[i]} dB
            </output>
          </label>
        ))}
      </div>
      <p className="np-source">{source ? `Quelle: ${source}` : track.spotify ? 'Der Klangregler wirkt nur auf Titel aus deiner Bibliothek, nicht auf Spotify.' : '\u00a0'}</p>
    </div>
  );
}

const SLEEP_CHOICES = [
  [15, '15 Minuten'],
  [30, '30 Minuten'],
  [60, '1 Stunde'],
  ['track', 'Ende des Titels'],
];

// Schlummern als eine Zeile im Menü; erst ein Tipp zeigt die Zeiten. Die erste Zeile ist bewusst kein
// "menuitem", sonst schlösse das Blatt.
function SleepEntry({ sleep, sleepIn }) {
  const [open, setOpen] = useState(false);
  if (sleep) {
    return (
      <button role="menuitem" onClick={() => sleepIn(null)}>
        Schlummern ausschalten
      </button>
    );
  }
  if (!open) {
    return (
      <button aria-expanded="false" onClick={() => setOpen(true)}>
        Schlummern
      </button>
    );
  }
  return SLEEP_CHOICES.map(([value, label]) => (
    <button key={value} role="menuitem" onClick={() => sleepIn(value)}>
      Schlummern: {label}
    </button>
  ));
}


function SleepButton() {
  const { sleep, sleepIn } = usePlayer();
  const [, tick] = useState(0);

  useEffect(() => {
    if (!sleep?.until) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 20000);
    return () => clearInterval(timer);
  }, [sleep]);

  const left = sleep?.until ? Math.max(1, Math.round((sleep.until - Date.now()) / 60000)) : null;
  const text = sleep ? (left ? `Noch ${left} Min.` : 'Bis zum Titelende') : 'Schlummern';

  return (
    <Menu label="Musik nach einer Weile anhalten" icon="moon" text={text} className={sleep ? 'ghost lit' : 'ghost'}>
      {SLEEP_CHOICES.map(([value, label]) => (
        <button key={value} role="menuitem" onClick={() => sleepIn(value)}>
          {label}
        </button>
      ))}
      {sleep && (
        <button role="menuitem" onClick={() => sleepIn(null)}>
          Ausschalten
        </button>
      )}
    </Menu>
  );
}

export default function NowPlaying({ onClose, view: initialView = 'lyrics' }) {
  const p = usePlayer();
  const { track } = p;
  const [view, setView] = useState(initialView);
  // Beim Öffnen wächst das Cover aus der Player-Leiste; erst der nächste Titel steigt wieder von selbst auf
  const opened = useRef(track?.id);
  // Am Handy und am Touch-Tablet gleitet der Player von unten herein. Damit das flüssig bleibt, entsteht beim Öffnen
  // nur der erste Bildschirm; Karten, Farbfeld, Schein und Bass-Puls kommen erst, wenn er oben steht (settled).
  const [settled, setSettled] = useState(() => !(window.matchMedia('(max-width: 760px)').matches || touchWide()) || calm());
  const source = useSource(track?.spotify || track?.local || !settled ? null : track?.id);
  // Auf dem Handy liegen Songtext, Warteschlange und Klang auf einer eigenen Seite über dem Player
  const narrow = useNarrow();
  // Tablet (PC-Layout mit Finger, tablet.js): behält Cover und Seitenspalte nebeneinander bzw. untereinander, bekommt
  // aber die Gesten des Handys (Herunterziehen, Cover wischen); tablet-player.css regelt die Größen
  const tablet = useTablet() && !narrow;
  const [sheet, setSheet] = useState(false);
  // Lebendiger Player. Handy: Farbfeld im Hintergrund, Schein hinter dem Cover geht mit dem Bass mit (live.jsx).
  // PC mit Maus: das treibende, verwischte Cover als Raum (CoverFlow.jsx). Tablet und Musikvideo: wie bisher.
  const liveWanted = useLive();
  const lively = liveWanted && narrow && settled;
  const flowing = liveWanted && !narrow && !tablet && !p.videoActive && !document.documentElement.classList.contains('touch');
  const coverBox = useRef(null);
  const aura = useRef(null);
  const flowBox = useRef(null);
  usePulse(p.analyser, (lively || flowing) && p.playing && !sheet, [coverBox, flowBox]);
  // Handy, wie bei Finamp: "Songtext" schaltet im Player selbst zwischen großem Cover und kleinem Cover mit dem
  // mitlaufenden Songtext darunter um; die Wahl bleibt gemerkt
  const [inlineLyrics, setInlineLyrics] = useState(() => {
    try {
      return localStorage.getItem('musikapp.npLyrics') === 'on';
    } catch {
      return false;
    }
  });
  // Vor dem Umschalten merken, wo das Cover steht: Es wandert danach von dort an seinen neuen Platz
  const flip = useRef(null);
  const toggleLyrics = () => {
    flip.current = coverBox.current?.getBoundingClientRect() || null;
    setInlineLyrics((on) => {
      try {
        localStorage.setItem('musikapp.npLyrics', on ? 'off' : 'on');
      } catch {
        // Ohne Speicher gilt die Wahl bis zum Schließen
      }
      return !on;
    });
  };
  // Wischen neben dem Cover (Titelblock, Songtext): nach links zeigt den Songtext, nach rechts wieder das große Cover
  const area = useRef(null);
  const areaStart = (e) => {
    area.current = narrow && !e.target.closest('.np-cover, input, [role="menu"], .np-queue, .np-sound, .np-depth, .np-mini') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  const areaEnd = (e) => {
    const start = area.current;
    area.current = null;
    if (!start || sheet) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 === inlineLyrics) return;
    tap();
    toggleLyrics();
  };
  const show = (next) => {
    setView(next);
    if (narrow) setSheet(true);
  };
  // Seite (Warteschlange, Songtext, Klang) schließen: per Knopf gleitet sie nach unten hinaus
  const side = useRef(null);
  const head = useRef(null);
  const stage = useRef(null);
  // Am Handy scrollt der Player senkrecht: oben die Bedienelemente, darunter Karten (PlayerDepth.jsx)
  const scroller = useRef(null);
  const controls = useRef(null);
  const [past, setPast] = useState(false);
  // Erst abräumen, dann den Zustand sofort umschalten, damit die Seite nicht noch einmal aufblitzt
  const dropSheet = () => {
    flushSync(() => setSheet(false));
    if (side.current) clearMotion(side.current);
  };
  // Warteschlange am Handy: Bottom-Sheet mit zwei Rastpunkten (halbe Höhe, Vollbild; queueSheet in queueGestures.js)
  // statt der Vollbild-Seite. Kommt man vom Songtext oder Klang dorthin, steht die Seite schon oben und bleibt es.
  const queueMode = narrow && sheet && view === 'queue';
  const sheetBefore = useRef(false);
  useEffect(() => {
    sheetBefore.current = sheet;
  });
  const scrim = useRef(null);
  const queueSheetCtl = useQueueSheet({
    active: queueMode,
    sheetRef: side,
    scrimRef: scrim,
    scroller: '.np-queue',
    head: '.queue-handle, .np-sheet-head, .tabs',
    snap: sheetBefore.current ? 'full' : 'half',
    animateIn: !sheetBefore.current,
    onClose: () => dropSheet(),
  });
  const closeSheet = () => (queueMode ? queueSheetCtl.dismiss() : slideOut(side.current, () => dropSheet()));
  // Zurück und Esc schließen zuerst diese Seite, dann den Player
  const close = sheet ? closeSheet : onClose;

  // Ziehen auf dem Handy: Der Player folgt dem Finger nach unten und schließt oder federt zurück (swipe.js).
  // Nach oben öffnet die Warteschlange. Im Songtext, auf dem Regler und in Listen bleibt das Wischen beim
  // Scrollen und Spulen. Die Handler holen sich den aktuellen Stand aus live, damit der Effekt nicht neu startet.
  const live = useRef({});
  live.current = { sheet, show, onClose, dropSheet, queueMode };
  const blocked = '.np-lyrics, input, .np-queue, .np-sound, [role="menu"], .np-mini';
  const hasTrack = Boolean(track);
  // Am Tablet passt alles ohne Scrollen auf den Bildschirm und Hochwischen öffnet nichts (die Seitenspalte steht
  // ohnehin daneben bzw. darunter)
  useEffect(() => {
    if (!(narrow || tablet) || !stage.current) return undefined;
    const element = stage.current;
    const dialog = () => element.closest('.np');
    return dragToClose(element, {
      target: dialog,
      exclude: blocked,
      // Herunterziehen schließt nur, wenn der Inhalt ganz oben steht; sonst scrollt man
      enabled: () => !live.current.sheet && (scroller.current?.scrollTop || 0) <= 0,
      scroller: scroller.current,
      onClose: () => live.current.onClose('drag'),
      onUp: narrow ? () => live.current.show('queue') : undefined,
    });
  }, [narrow, tablet, hasTrack]); // eslint-disable-line react-hooks/exhaustive-deps
  // ── Cover-Karussell am Handy ──
  // Links und rechts vom Cover stehen (außerhalb des Bildes) die Cover des vorigen und nächsten Titels. Beim
  // Wischen folgt der ganze Streifen dem Finger, das Nachbar-Cover kommt also schon mit. Wechselt der Titel
  // (Wischen, Knopf oder von selbst), steht der Streifen einen Platz versetzt und gleitet auf 0: Das alte Cover
  // fährt hinaus, das neue herein. carry: Weg des Fingers beim Loslassen, damit die Bewegung dort weitergeht.
  const strip = useRef(null);
  const carry = useRef(null);
  const shown = useRef(null);
  // Sprung zu einem Titel, der nicht daneben stand: Das alte Cover steht dann als Ersatz im Nachbarplatz
  const [ghost, setGhost] = useState(null);
  const trackId = track?.id;
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = track ? { id: track.id, imageId: track.imageId, index: p.index } : null;
    const from = carry.current;
    carry.current = null;
    const node = strip.current;
    if (!before || !track || before.id === track.id || !node || calm()) return;
    const dir = from != null ? (from < 0 ? 1 : -1) : p.index >= before.index ? 1 : -1;
    // Titel und Künstler kommen aus derselben Richtung
    stage.current?.style.setProperty('--swap', `${dir * 18}px`);
    // Kleines Cover mit Songtext darunter: ohne Nachbarn, das Bild blendet nur über
    if (inlineLyrics) {
      node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MS.base, easing: EASE_OUT });
      return;
    }
    if (before.index !== p.index - dir) setGhost({ dir, imageId: before.imageId });
    const start = dir * (node.offsetWidth + 24) + (from || 0);
    // Die Nachbar-Cover sind nur zu sehen, solange sich der Streifen bewegt (moving bzw. swiping, polish-phone.css)
    node.classList.add('moving');
    const run = node.animate([{ transform: `translate3d(${start}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }], { duration: MS.slow, easing: EASE_OUT });
    const done = () => {
      node.classList.remove('moving');
      setGhost(null);
    };
    run.onfinish = done;
    run.oncancel = done;
  }, [trackId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Wischen über das Cover: Die Geste gibt beim Loslassen ab (swipe.js, handoff). Wechselt der Titel nicht
  // (Ende der Warteschlange, oder Zurück springt nur an den Anfang), federt der Streifen von dort zurück.
  const swipeTo = (go) => (from) => {
    tap();
    carry.current = from ?? null;
    go();
    requestAnimationFrame(() => {
      const left = carry.current;
      carry.current = null;
      if (left == null || calm()) return;
      const node = strip.current;
      if (!node) return;
      node.classList.add('moving');
      const run = node.animate([{ transform: `translate3d(${left}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }], { duration: MS.base, easing: EASE_OUT });
      run.onfinish = () => node.classList.remove('moving');
      run.oncancel = () => node.classList.remove('moving');
    });
  };
  // Songtext ein oder aus: Das Cover wandert von seiner alten Stelle und Größe an die neue
  useLayoutEffect(() => {
    const from = flip.current;
    flip.current = null;
    const node = coverBox.current;
    if (!from || !node || calm()) return;
    const to = node.getBoundingClientRect();
    if (!to.width) return;
    node.animate(
      [
        { transformOrigin: '0 0', transform: `translate3d(${from.left - to.left}px, ${from.top - to.top}px, 0) scale(${from.width / to.width})` },
        { transformOrigin: '0 0', transform: 'translate3d(0, 0, 0) scale(1)' },
      ],
      { duration: MS.slow, easing: EASE_OUT }
    );
  }, [inlineLyrics]);
  // Songtext, Warteschlange, Klang: Die Seite gleitet genauso herein, erst wenn sie gezeichnet ist
  useLayoutEffect(() => {
    // Die Warteschlange gleitet selbst herein (queueSheet), und zwar nur bis zur halben Höhe
    if (!narrow || !sheet || view === 'queue') return undefined;
    return slideIn(side.current, MS.slow);
  }, [narrow, sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  // Hereingleiten am Handy (slideIn in swipe.js): startet erst, wenn der Player einmal gezeichnet ist
  useLayoutEffect(() => {
    if (settled) return undefined;
    const node = stage.current?.closest('.np');
    if (!node) {
      setSettled(true);
      return undefined;
    }
    const stop = slideIn(node, MS.slow);
    const timer = setTimeout(() => setSettled(true), MS.slow + 60);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Kopfzeile erst zeigen, wenn die Knöpfe oben aus dem Bild gescrollt sind
  useEffect(() => {
    const box = scroller.current;
    const node = controls.current;
    if (!narrow || !box || !node) {
      setPast(false);
      return undefined;
    }
    const watch = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting && entry.boundingClientRect.bottom < entry.rootBounds.top + 8), { root: box });
    watch.observe(node);
    return () => watch.disconnect();
  }, [narrow, hasTrack]);
  // Neuer Titel: wieder nach oben, damit man die Bedienelemente sieht
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [track?.id]);
  // Die Seite (Songtext, Warteschlange, Klang) schließt sich per Herunterziehen, überall auf der Seite und dem
  // Finger folgend. In einer Liste gilt das nur, wenn sie ganz oben steht, sonst scrollt sie; Regler, der Griff
  // zum Umsortieren und Menüs behalten ihre eigene Geste.
  useEffect(() => {
    if (!narrow || !sheet || !side.current) return undefined;
    const inner = () => side.current?.querySelector('.np-lyrics, .np-queue, .np-sound');
    return dragToClose(side.current, {
      target: () => side.current,
      exclude: 'input, .queue-grip, [role="menu"]',
      // Die Warteschlange hat ihr eigenes Sheet (queueSheet) mit Rastpunkten
      enabled: () => !live.current.queueMode && (inner()?.scrollTop || 0) <= 0,
      scroller: inner,
      onClose: () => live.current.dropSheet(),
    });
  }, [narrow, sheet]);

  useEffect(() => {
    if (!track) onClose();
  }, [track, onClose]);
  // Songtext im Vollbild: Der Bildschirm bleibt an, solange Musik läuft (sonst dimmt das Handy beim Mitlesen)
  const reading = narrow && sheet && view === 'lyrics' && p.playing;
  useEffect(() => {
    if (!reading || !navigator.wakeLock) return undefined;
    let lock = null;
    let gone = false;
    navigator.wakeLock
      .request('screen')
      .then((got) => {
        if (gone) got.release().catch(() => {});
        else lock = got;
      })
      .catch(() => {});
    return () => {
      gone = true;
      lock?.release().catch(() => {});
    };
  }, [reading]);
  // Auf Touch-Geräten soll kein Knopf nach dem Öffnen markiert sein (das Fenster fokussiert sonst den Zurück-Pfeil)
  useEffect(() => {
    if (!window.matchMedia('(max-width: 760px) and (hover: none)').matches && !isTablet()) return;
    const active = document.activeElement;
    if (active?.matches?.('.np button')) active.blur();
  }, []);
  if (!track) return null;

  // Hintergrund: das Cover, stark verschwommen. Ein kleines Bild reicht dafür und kostet beim Weichzeichnen
  // kaum etwas; heruntergeladen kommt es aus dem Speicher, sonst von Jellyfin
  const backdrop = localImage(track.imageId, 96) || cover(track.imageId, 96);
  // Der treibende Hintergrund am PC braucht etwas mehr Bild als 96 px, sonst zeigt die Unschärfe Kanten
  const flowSrc = track.imageId ? localImage(track.imageId, 300) || cover(track.imageId, 300) : backdrop;
  // Plätze des Karussells: voriger, laufender, nächster Titel. Der Schlüssel hängt am Platz in der Warteschlange,
  // damit ein Cover beim Titelwechsel dasselbe Element bleibt und nur seinen Platz tauscht. Nachbarn gibt es
  // erst, wenn der Player oben steht, und nicht beim kleinen Cover mit Songtext.
  const neighbours = settled && !inlineLyrics;
  const before = p.queue[p.index - 1];
  const after = p.queue[p.index + 1];
  const slots = [
    neighbours && (ghost?.dir === 1 ? { key: 'ghost', place: 'prev', imageId: ghost.imageId } : before && { key: `${before.id}:${p.index - 1}`, place: 'prev', imageId: before.imageId }),
    { key: `${track.id}:${p.index}`, place: 'now', imageId: track.imageId },
    neighbours && (ghost?.dir === -1 ? { key: 'ghost', place: 'next', imageId: ghost.imageId } : after && { key: `${after.id}:${p.index + 1}`, place: 'next', imageId: after.imageId }),
  ].filter(Boolean);
  const favorite = p.isFavorite(track);
  const go = (target) => {
    openArtistTarget(target);
    onClose();
  };
  const artists = artistsOf(track);

  return (
    // Läuft am PC ein Musikvideo: Kino-Ansicht, das Video so groß wie möglich (siehe video.css)
    <Dialog className={p.videoActive && !narrow ? 'np np-kino' : lively ? 'np live' : flowing ? 'np flow' : 'np'} label="Aktueller Titel" onClose={close}>
      {lively && <Aura innerRef={aura} playing={p.playing && !sheet} />}
      {flowing && <CoverFlow innerRef={flowBox} src={flowSrc} playing={p.playing} />}
      {backdrop && !narrow && !flowing && <img className="np-backdrop" src={backdrop} alt="" key={track.imageId} onError={(e) => (e.currentTarget.hidden = true)} />}
      <button className="icon-btn np-close" onClick={onClose} aria-label="Schließen">
        <Icon name="close" size={22} />
      </button>
      {/* Der große Player liegt als modales Fenster über allem, auch über den Fensterknöpfen der App: hier noch einmal */}
      <WindowButtons />

      <div className="np-main" ref={scroller}>
        <section className="np-stage" ref={stage} onTouchStart={areaStart} onTouchEnd={areaEnd}>
          {narrow && <PlayerMiniBar track={track} past={past && !sheet} scroller={scroller} />}
          <div className="np-first">
          {narrow && (
            <header className="np-top">
              <button className="icon-btn" onClick={onClose} aria-label="Schließen">
                <Icon name="back" size={24} />
              </button>
              {(p.origin || track.album) ? (
                // Wird aus dem Album gehört, führt die Kopfzeile dorthin
                track.albumId && (!p.origin || /Album/.test(p.origin.label)) ? (
                  <button className="np-origin" onClick={() => go({ type: 'album', id: track.albumId })} aria-label={`Zum Album ${track.album}`}>
                    <small>{originLabel(p.origin ? p.origin.label : 'Aus dem Album')}</small>
                    <strong>{p.origin ? p.origin.name : track.album}</strong>
                  </button>
                ) : (
                  <p>
                    <small>{originLabel(p.origin ? p.origin.label : 'Aus dem Album')}</small>
                    <strong>{p.origin ? p.origin.name : track.album}</strong>
                  </p>
                )
              ) : (
                <span />
              )}
              <Menu label="Mehr zum Titel" icon="more">
                {!track.spotify && !track.local && (
                  <button role="menuitem" onClick={() => window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: track.id, name: track.name }] }))}>
                    Zur Playlist hinzufügen
                  </button>
                )}
                {track.albumId && (
                  <button role="menuitem" onClick={() => go({ type: 'album', id: track.albumId })}>
                    Zum Album
                  </button>
                )}
                {/* Bei mehreren Künstlern führt jeder Name unter dem Titel selbst zu seiner Seite */}
                {artists.length === 1 ? (
                  <button role="menuitem" onClick={() => openArtist(artists[0], go)}>
                    Zum Künstler
                  </button>
                ) : (
                  !artists.length &&
                  track.artistId && (
                    <button role="menuitem" onClick={() => go({ type: 'artist', id: track.artistId, name: track.mainArtist || track.artist.split(', ')[0] })}>
                      Zum Künstler
                    </button>
                  )
                )}
                {!p.remote && <SleepEntry sleep={p.sleep} sleepIn={p.sleepIn} />}
              </Menu>
            </header>
          )}
          {/* Am Handy bleibt dieser Platz über Titelwechsel hinweg stehen (das Karussell bewegt sich darin); am PC
              entsteht er mit jedem Titel neu und steigt auf */}
          <div
            ref={coverBox}
            className={['np-cover', p.playing && 'playing', (narrow || track.id === opened.current) && 'arrived', narrow && inlineLyrics && 'small', p.videoActive && 'np-video'].filter(Boolean).join(' ')}
            key={narrow ? 'phone' : track.id}
            {...(narrow
              ? {
                  onClick: () => {
                    tap();
                    p.toggle();
                  },
                }
              : !p.videoActive
                ? {
                    // Tablet und PC wie am Handy: Antippen oder Klicken hält an und spielt weiter
                    onClick: () => {
                      tap();
                      p.toggle();
                    },
                    // Tablet: Cover nach links oder rechts wischen = Weiter oder Zurück (Cover gleitet hinaus, das neue steigt auf)
                    ...(tablet
                      ? fingerSwipe({
                          exit: true,
                          onLeft: () => {
                            tap();
                            p.next();
                          },
                          onRight: () => {
                            tap();
                            p.previous();
                          },
                        })
                      : {}),
                  }
                : {})}
          >
            {/* Läuft das Musikvideo, liegt es über diesem Platz (VideoLayer.jsx) */}
            {p.videoActive ? (
              <div className="video-slot" data-video-slot />
            ) : narrow ? (
              <div className="np-strip" ref={strip} {...fingerSwipe({ onLeft: swipeTo(() => p.next()), onRight: swipeTo(() => p.previous()), exit: 'handoff' })}>
                {slots.map((slot) => (
                  <span key={slot.key} className={`np-slot ${slot.place}`}>
                    <Cover id={slot.imageId} size={700} eager sync />
                  </span>
                ))}
              </div>
            ) : (
              <Cover id={track.imageId} size={700} eager />
            )}
          </div>
          {/* Am Handy keine Musikvideos, also auch kein Umschalter unter dem Cover */}
          {/* Am Tablet steht er als Text in der unteren Reihe; nur neben einem laufenden Video bleibt er hier */}
          {p.video && !narrow && (!tablet || p.videoActive) && <VideoSwitch className="video-switch np-video-switch" />}
          {narrow && inlineLyrics && (
            <div className="np-inline-lyrics">
              <Lyrics track={track} key={track.id} />
            </div>
          )}

          {narrow ? (
            // Wie bei Spotify: Titel und Künstler links, das Herz rechts daneben; der Rest steht im Menü oben
            <div className="np-title-phone">
              {/* Neuer Titel: Text blendet kurz über (CSS, player-motion.css) */}
              <div key={track.id} className={track.id === opened.current ? undefined : 'np-swap'}>
                {/* Tipp auf den Songnamen öffnet sein Album */}
                <h1>
                  {track.albumId ? (
                    <button className="np-name" onClick={() => go({ type: 'album', id: track.albumId })} aria-label={`${track.name}, zum Album ${track.album}`}>
                      <Marquee>{track.name}</Marquee>
                    </button>
                  ) : (
                    <Marquee>{track.name}</Marquee>
                  )}
                </h1>
                {artists.length ? (
                  // Jeder Name ein eigener Knopf; die Fläche zum Antippen (44 Pixel) liefern np-artist und die Marquee
                  <span className="np-artist">
                    <Marquee tall>
                      <ArtistLinks track={track} go={go} touch inherit />
                    </Marquee>
                  </span>
                ) : track.artistId ? (
                  <button className="np-artist" onClick={() => go({ type: 'artist', id: track.artistId, name: track.mainArtist || track.artist.split(', ')[0] })}>
                    <Marquee>{track.artist}</Marquee>
                  </button>
                ) : (
                  <span className="np-artist">
                    <Marquee>{track.artist}</Marquee>
                  </span>
                )}
              </div>
              {/* Lokale Dateien kennt Jellyfin nicht, also auch nicht als Favorit */}
              {!track.local && <button
                className={favorite ? 'icon-btn np-heart lit' : 'icon-btn np-heart'}
                onClick={(e) => {
                  tap();
                  if (!favorite) {
                    const button = e.currentTarget;
                    button.classList.add('pop');
                    button.addEventListener('animationend', () => button.classList.remove('pop'), { once: true });
                  }
                  p.toggleFavorite(track);
                }}
                aria-pressed={favorite}
                aria-label={favorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
              >
                <Icon name={favorite ? 'heart-full' : 'heart'} size={26} />
              </button>}
            </div>
          ) : (
          <div className="np-title">
            <div>
              <h1>
                {track.albumId ? (
                  <button className="np-name" onClick={() => go({ type: 'album', id: track.albumId })} title={`${track.name} (zum Album ${track.album})`}>
                    <span className="player-clamp">{track.name}</span>
                  </button>
                ) : (
                  <span className="player-clamp" title={track.name}>
                    {track.name}
                  </span>
                )}
              </h1>
              <p title={track.album ? `${track.artist} · ${track.album}` : track.artist}>
                {artists.length ? (
                  <ArtistLinks track={track} go={go} />
                ) : track.artistId ? (
                  <button className="link" onClick={() => go({ type: 'artist', id: track.artistId, name: (track.mainArtist || track.artist.split(', ')[0]) })}>
                    {track.artist}
                  </button>
                ) : (
                  track.artist
                )}
                {/* Am Tablet führt schon der Titel zum Album */}
                {track.albumId && !tablet && (
                  <>
                    {' · '}
                    <button className="link" onClick={() => go({ type: 'album', id: track.albumId })}>
                      {track.album}
                    </button>
                  </>
                )}
              </p>
              {source && !tablet && <p className="np-format mono">Originaldatei · {source}</p>}
              {track.spotify && <p className="np-format mono">Von Spotify</p>}
              {track.local && <p className="np-format mono">Von diesem PC</p>}
            </div>
            {!track.local && <button
              className={favorite ? 'icon-btn np-heart lit' : 'icon-btn np-heart'}
              onClick={() => {
 tap();
 p.toggleFavorite(track);
 }}
              aria-pressed={favorite}
              aria-label={favorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
              title={favorite ? 'Aus den Favoriten entfernen (F)' : 'Zu den Favoriten (F)'}
            >
              <Icon name={favorite ? 'heart-full' : 'heart'} size={24} />
            </button>}
            {/* Am Tablet stehen Radio und Schlummern nicht mehr als Knöpfe unter dem Player, sondern hier im Menü */}
            {tablet && (
              <>
                <Menu label="Mehr zum Titel" icon="more">
                  {!track.spotify && !track.local && (
                    <button role="menuitem" onClick={() => p.startRadio(track.id)}>
                      Radio starten
                    </button>
                  )}
                  {!track.spotify && !track.local && (
                    <button role="menuitem" onClick={() => window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: track.id, name: track.name }] }))}>
                      Zur Playlist hinzufügen
                    </button>
                  )}
                  {/* Wie am Handy eine Zeile; erst ein Tipp zeigt die Zeiten */}
                  {!p.remote && <SleepEntry sleep={p.sleep} sleepIn={p.sleepIn} />}
                </Menu>
              </>
            )}
          </div>
          )}

          {/* Auf dem Handy ist die Anzeige ausgeblendet; sie liefe sonst unsichtbar mit 60 Bildern pro Sekunde */}
          {!narrow && !tablet && <Visualizer />}
          <Seek />

          <div className="np-buttons" ref={controls}>
            <button className={p.shuffle ? 'icon-btn lit' : 'icon-btn'} onClick={() => {
              tap();
              p.toggleShuffle();
            }} aria-pressed={p.shuffle} aria-label="Zufällige Reihenfolge" title="Zufällige Reihenfolge">
              <Icon name="shuffle" size={narrow ? 24 : 20} />
            </button>
            <button className="icon-btn np-skip" onClick={() => {
              tap();
              p.previous();
            }} aria-label="Zurück" title="Zurück (P)">
              <Icon name="previous" size={narrow ? 34 : 26} />
            </button>
            <button className="play-btn big" onClick={() => {
 tap();
 p.toggle();
 }} aria-label={p.playing ? 'Pause' : 'Abspielen'}>
              <Icon name={p.playing ? 'pause' : 'play'} size={30} />
            </button>
            <button className="icon-btn np-skip" onClick={() => {
              tap();
              p.next();
            }} aria-label="Weiter" title="Weiter (N)">
              <Icon name="next" size={narrow ? 34 : 26} />
            </button>
            <button
              className={p.repeat === 'off' ? 'icon-btn' : 'icon-btn lit'}
              onClick={() => {
                tap();
                p.setRepeat(REPEAT_NEXT[p.repeat]);
              }}
              aria-label={REPEAT_LABEL[p.repeat]}
              title={REPEAT_LABEL[p.repeat]}
            >
              <Icon name="repeat" size={narrow ? 24 : 20} />
              {p.repeat === 'one' && <span className="badge">1</span>}
            </button>
          </div>

          {/* Auf dem Handy unten nur Symbole; Radio, Schlummern, Album und Künstler stehen im Menü oben rechts */}
          {narrow ? (
            // Wie bei Spotify nur Symbole: links die Geräte, rechts Songtext (schaltet auf kleines Cover mit Songtext,
            // das kann die Karte darunter nicht) und Warteschlange. Klang und Equalizer liegen auf der Seite über dem
            // Player beim Reiter "Klang" (seit 29.11.2026 nicht mehr in dieser Reihe, Spotify hat dort keinen).
            <div className="np-extras np-extras-phone">
              {/* Andere Geräte des Kontos steuern (Devices.jsx) */}
              <DevicesButton size={22} />
              {/* Läuft die Wiedergabe auf einem anderen Gerät, steht sein Name in Grün daneben (wie bei Spotify) */}
              {p.remote && <span className="np-device-name">{p.remote.name}</span>}
              <span className="np-extras-gap" />
              {p.sleep && <SleepButton />}
              <button className={inlineLyrics ? 'icon-btn lit' : 'icon-btn'} onClick={toggleLyrics} aria-pressed={inlineLyrics} aria-label="Songtext">
                <Icon name="lyrics" size={22} />
              </button>
              <button className="icon-btn" onClick={() => show('queue')} aria-label="Warteschlange">
                <Icon name="queue" size={22} />
              </button>
            </div>
          ) : tablet ? (
            // Tablet: sonst keine Extras, aber Geräte steuern gehört dazu (Devices.jsx)
            <div className="np-extras np-extras-tablet">
              <DevicesButton size={22} />
              {p.remote && <span className="np-device-name">{p.remote.name}</span>}
              {p.sleep && <SleepButton />}
              {p.video && !p.videoActive && <VideoSwitch />}
            </div>
          ) : (
            <div className="np-extras">
              {/* MX Connect: Wie bei Spotify steht in Grün, wo es spielt. Radio und Schlummern gingen nur hier am
                  Gerät (Radio hätte hier statt dort angefangen), deshalb fallen sie dann weg */}
              {p.remote ? (
                <span className="np-device-name">
                  <Icon name="devices" size={16} /> Wiedergabe auf {p.remote.name}
                </span>
              ) : !track.spotify && !track.local && (
                <button className="ghost" onClick={() => p.startRadio(track.id)} title="Ähnliche Titel abspielen" aria-label="Radio starten">
                  <Icon name="radio" size={18} /> Radio starten
                </button>
              )}
              {!p.remote && <SleepButton />}
            </div>
          )}
          </div>
          {narrow && settled && <PlayerDepth track={track} source={source} show={show} go={go} />}
        </section>

        {queueMode && <div ref={scrim} className="queue-scrim" onClick={queueSheetCtl.dismiss} aria-hidden="true" />}
        <section ref={side} className={sheet && narrow ? (view === 'lyrics' ? 'np-side open lyrics-full' : queueMode ? 'np-side open queue-sheet' : 'np-side open') : 'np-side'}>
          {queueMode && (
            <button type="button" className="queue-handle" onClick={queueSheetCtl.toggle} aria-label="Warteschlange vergrößern oder verkleinern">
              <span aria-hidden="true" />
            </button>
          )}
          {sheet && narrow && (
            <header className="np-sheet-head" ref={head}>
              <Cover id={track.imageId} size={96} />
              <p>
                <strong>{track.name}</strong>
                <small>{track.artist}</small>
              </p>
              <button className="icon-btn" onClick={closeSheet} aria-label="Zurück zum Player">
                <Icon name="close" size={22} />
              </button>
            </header>
          )}
          <div className="tabs" role="group" aria-label="Ansicht">
            <button aria-pressed={(!narrow || sheet) && view === 'lyrics'} onClick={() => show('lyrics')}>
              Songtext
            </button>
            <button aria-pressed={(!narrow || sheet) && view === 'queue'} onClick={() => show('queue')}>
              Als Nächstes
            </button>
            <button aria-pressed={(!narrow || sheet) && view === 'sound'} onClick={() => show('sound')} data-local-only>
              Klang
            </button>
          </div>
          {(!narrow || sheet) && (view === 'lyrics' ? <Lyrics track={track} key={track.id} fill={!narrow} go={go} /> : view === 'queue' ? <Upcoming go={go} /> : <Sound track={track} source={source} />)}
          {sheet && narrow && (
            // Im Songtext steht über den Knöpfen auch der Regler, damit man beim Mitlesen spulen kann
            <footer className="np-sheet-foot">
            {view === 'lyrics' && <Seek />}
            <div className="np-sheet-controls">
              <button className="icon-btn" onClick={p.previous} aria-label="Zurück">
                <Icon name="previous" size={24} />
              </button>
              <button className="play-btn" onClick={() => {
 tap();
 p.toggle();
 }} aria-label={p.playing ? 'Pause' : 'Abspielen'}>
                <Icon name={p.playing ? 'pause' : 'play'} size={24} />
              </button>
              <button className="icon-btn" onClick={() => p.next()} aria-label="Weiter">
                <Icon name="next" size={24} />
              </button>
            </div>
            </footer>
          )}
        </section>
      </div>
    </Dialog>
  );
}
