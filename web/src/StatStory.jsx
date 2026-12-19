import CardShare from './wrapped/CardShare.jsx';
import { useStorySwipe } from './wrapped/useStorySwipe.js';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, isNative } from './api.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import Waiting from './Waiting.jsx';
import { saveImage, shareImage } from './native/shareImage.js';
import { loadStats } from './pages/stats/retry.js';
import { recentStats } from './pages/stats/remembered.js';
import { CUT, scenesFor, still, W } from './wrapped/scenes.js';
import { storyInfo } from './wrapped/info.js';
import { loadArt } from './wrapped/images.js';
import { forgetType, WRAPPED_FONTS } from './wrapped/type.js';
import './wrapped/archivo.css';
import './stat-story.css';

export { storyInfo };

// Woche oder Kalendermonat als Rückblick, der von selbst läuft (Szenen: wrapped/scenes.js). Ohne Fensterrahmen: Am Handy
// füllt die Szene den Bildschirm, am PC steht sie allein auf Schwarz. Tippen rechts weiter, links zurück, Halten hält an.

const storyTitle = (kind) => (kind === 'month' ? 'Monatsrückblick' : 'Wochenrückblick');
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// So weit in der Zeit steht jede Szene still
const DONE = 60;

const LOADING = { info: null, art: null, scenes: [], error: '', empty: false };
function useStory(kind, range, now, attempt) {
  const [state, setState] = useState(LOADING);
  useEffect(() => {
    let alive = true;
    setState(LOADING);
    (async () => {
      const fonts = Promise.all(WRAPPED_FONTS.map((font) => document.fonts.load(font))).catch(() => null);
      const data = recentStats(range, 60000) || (await loadStats(() => api(`/music/stats?range=${range}`), () => alive));
      if (!alive) return;
      // Ältere Vergleichsdienste antworten bei einem unbekannten Zeitraum mit 30 Tagen.
      if (String(data.range) !== range) return setState({ ...LOADING, error: 'Der Vergleichsdienst unterstützt diesen Zeitraum noch nicht.' });
      if (!data.plays) return setState({ ...LOADING, empty: true });
      const info = storyInfo(kind, data, now, range === 'lastWeek');
      const [art] = await Promise.all([loadArt(info), fonts]);
      if (!alive) return;
      forgetType();
      setState({ ...LOADING, info, art, scenes: scenesFor(info) });
    })().catch((err) => {
      console.warn('Rückblick:', err);
      if (alive) setState({ ...LOADING, error: 'Der Rückblick konnte gerade nicht geladen werden.' });
    });
    return () => {
      alive = false;
    };
  }, [kind, range, now, attempt]);
  return state;
}

// Der Einstieg auf der Statistikseite
export default function StatStory({ kind, data }) {
  const [open, setOpen] = useState(false);
  const album = data?.topAlbums?.find((item) => item.hasImage);
  return (
    <>
      <button className="recap-entry story-entry" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="story-entry-pic ready" aria-hidden="true">
          {album ? <Cover id={album.id} size={160} /> : <Icon name="stats" size={28} />}
        </span>
        <span className="recap-entry-text">
          <strong>{storyTitle(kind)}</strong>
          <small>{kind === 'month' ? 'Dein Kalendermonat' : 'Diese Woche und deine letzte volle Woche'}</small>
        </span>
        <Icon name="play" size={22} />
      </button>
      {open && <StatStoryDialog kind={kind} previous={data?.plays === 0 || undefined} onClose={() => setOpen(false)} />}
    </>
  );
}

export function StatStoryDialog({ kind = 'week', previous, onClose }) {
  const [now] = useState(() => new Date());
  const [range, setRange] = useState(kind === 'month' ? 'month' : (previous ?? now.getDay() === 1) ? 'lastWeek' : '7');
  const [attempt, setAttempt] = useState(0);
  const story = useStory(kind, range, now, attempt);
  const periods = kind === 'week' && (
    <div className="story-period" role="group" aria-label="Woche auswählen">
      <button aria-pressed={range === '7'} onClick={() => setRange('7')}>Diese Woche</button>
      <button aria-pressed={range === 'lastWeek'} onClick={() => setRange('lastWeek')}>Letzte Woche</button>
    </div>
  );
  const close = (
    <button className="story-icon" onClick={onClose} aria-label="Schließen" title="Schließen">
      <Icon name="close" size={24} />
    </button>
  );
  return (
    <Dialog className="stat-story" label={storyTitle(kind)} onClose={onClose} focusSelf>
      {story.scenes.length ? (
        <Player key={range} kind={kind} story={story} periods={periods} close={close} onClose={onClose} />
      ) : (
        <div className="story-stage">
          <div className="story-top"><div className="story-row">{periods}<span className="story-gap" />{close}</div></div>
          <div className="story-wait">
            {story.empty
              ? <p className="widget-note" role="status">Für diesen Zeitraum gibt es noch keine Hördaten.</p>
              : <Waiting error={story.error} retry={() => setAttempt((n) => n + 1)}>{storyTitle(kind)} wird geladen …</Waiting>}
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Player({ kind, story, periods, close, onClose }) {
  const { info, art, scenes } = story;
  const [still1] = useState(calm);
  const [index, setIndex] = useState(0);
  const [sharing, setSharing] = useState(null);
  const [paused, setPaused] = useState(still1);
  const last = scenes.length - 1;
  const scene = scenes[index];
  const stage = useRef(null);
  const canvas = useRef(null);
  const top = useRef(null);
  const foot = useRef(null);
  const bar = useRef(null);
  const holding = useRef(false);
  // Uhr der laufenden Szene, dazu die vorige als Bild für den Übergang. Kein React-Zustand: 60 Mal je Sekunde
  const clock = useRef({ t: still1 ? DONE : 0, scene: null, before: null, dirty: true });

  const go = useCallback((to) => setIndex((now) => Math.max(0, Math.min(last, typeof to === 'function' ? to(now) : to))), [last]);
  const next = useCallback(() => go((i) => i + 1), [go]);
  const back = useCallback(() => {
    // Wie bei Storys: mitten in der Szene erst an ihren Anfang, sonst eine zurück
    if (clock.current.t > 1.2 && !still1 && !clock.current.paused) {
      clock.current.t = 0;
      clock.current.before = null;
    } else go((i) => i - 1);
  }, [go, still1]);

  useLayoutEffect(() => {
    const el = canvas.current;
    const ctx = el.getContext('2d');
    const c = clock.current;
    if (c.scene && c.scene !== scene && !still1 && !c.swiped) {
      c.before = document.createElement('canvas');
      c.before.width = el.width;
      c.before.height = el.height;
      c.before.getContext('2d').drawImage(el, 0, 0);
    }
    if (c.swiped) c.before = null;
    c.swiped = false;
    c.scene = scene;
    c.t = still1 ? DONE : c.paused ? scene.settle : 0;
    c.dirty = true;
    const size = () => {
      const box = stage.current.getBoundingClientRect();
      const width = Math.round(Math.min(1440, box.width * Math.min(window.devicePixelRatio || 1, 2.5)));
      const height = Math.round((width * box.height) / box.width);
      if (el.width !== width || el.height !== height) {
        el.width = width;
        el.height = height;
        c.before = null;
      }
      c.unit = W / box.width;
      c.H = (W * box.height) / box.width;
      c.top = top.current.offsetHeight * c.unit;
      c.bottom = (foot.current?.offsetHeight || 0) * c.unit;
      c.dirty = true;
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(stage.current);
    const total = scene.settle + scene.hold;
    let frame;
    let before = performance.now();
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const step = Math.min(0.1, (now - before) / 1000);
      before = now;
      const run = !document.hidden && !still1 && !holding.current && !c.paused;
      if (run) c.t += step;
      const end = index === last;
      if (bar.current) bar.current.style.transform = `scaleX(${end || still1 ? 1 : Math.min(1, c.t / total)})`;
      if (run && !end && c.t >= total) return next();
      // Die letzte Szene bleibt stehen: nach ihrer Haltebewegung nicht weiter zeichnen
      if (!c.dirty && (!run || c.t > 14)) return undefined;
      c.dirty = false;
      const k = el.width / W;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.globalAlpha = 1;
      scene.draw({ ctx, H: c.H, t: c.t, top: c.top, bottom: c.bottom, info, art });
      if (c.before) {
        // Die alte Szene blendet über der neuen aus
        const fade = 1 - Math.min(1, c.t / CUT);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = fade * fade;
        ctx.drawImage(c.before, 0, 0);
        ctx.globalAlpha = 1;
        if (fade <= 0) c.before = null;
      }
      return undefined;
    };
    tick(before);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
    };
  }, [scene, index, last, info, art, next, still1]);
  useEffect(() => {
    clock.current.paused = paused || !!sharing;
  }, [paused, sharing]);

  useEffect(() => {
    const onKey = (e) => {
      // Verschwindet ein angeklickter Knopf mit seiner Szene, liegt der Fokus auf der Seite selbst: auch das zählt
      if (sharing || e.altKey || e.ctrlKey || e.metaKey || !(e.target === document.body || e.target.closest?.('dialog.stat-story'))) return;
      if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(last);
      else if (e.key === ' ' && e.target.tagName !== 'BUTTON') setPaused((p) => !p);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, back, go, last, sharing]);

  const share = () => setSharing({
    canvas: still(document.createElement('canvas'), scene, story.info, story.art),
    name: `MX Audio ${info.fileTitle} ${scene.name}.png`,
  });
  const gestures = useStorySwipe({
    share,
    index, last, reduced: still1, close: onClose, back,
    hold: (value) => { holding.current = value; },
    step: (by, swiped) => {
      clock.current.swiped = swiped;
      go((i) => i + by);
    },
  });

  const replay = () => {
    setPaused(still1);
    go(0);
  };
  return (
    <>
      {sharing && <CardShare card={sharing} onClose={() => setSharing(null)} />}
      <div className="story-stage" ref={stage}>
        <canvas ref={canvas} role="img" aria-label={scene.text(info)} {...gestures} />
        <div className="story-top" ref={top}>
          <ol className="story-progress" aria-hidden="true">
            {scenes.map((entry, i) => <li key={entry.id} className={i < index ? 'done' : undefined}>{i === index && <i key={entry.id} ref={bar} />}</li>)}
          </ol>
          <div className="story-row">
            {index === 0 && periods}
            <span className="story-gap" />
            {index !== last && !still1 && (
              <button className="story-icon" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Fortsetzen' : 'Anhalten'} title={paused ? 'Fortsetzen' : 'Anhalten'}>
                <Icon name={paused ? 'play' : 'pause'} size={20} />
              </button>
            )}
            <button className="story-icon" onClick={share} aria-label="Karte teilen"><Icon name="send" size={21} /></button>
            {close}
          </div>
        </div>
        {index === last && (
          <div className="story-foot" ref={foot}>
            <Export kind={kind} scene={scene} story={story} />
            <button className="story-plain" onClick={replay}>Nochmal</button>
          </div>
        )}
      </div>
    </>
  );
}

// Kann dieses Gerät Bilder direkt teilen? Am PC im Browser meist nicht, dann bleibt Speichern
let shares;
const canShare = () => (shares ??= isNative || Boolean(navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] })));

// Bild der Szene teilen oder speichern. Das Bild entsteht erst beim Antippen
function Export({ kind, scene, story }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(() => setNote(''), 3500);
    return () => clearTimeout(timer);
  }, [note]);
  const run = async (share) => {
    setBusy(true);
    setNote('');
    const name = `MX Audio ${story.info.fileTitle} ${scene.name}.png`;
    const title = `${storyTitle(kind)} · ${scene.name}`;
    try {
      const image = still(document.createElement('canvas'), scene, story.info, story.art);
      const blob = await new Promise((resolve) => image.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('kein Bild');
      if (share) {
        if (isNative) await shareImage(blob, name, title);
        else await navigator.share({ files: [new File([blob], name, { type: 'image/png' })], title });
      } else if (isNative) {
        await saveImage(blob, name);
        setNote('In der Galerie gespeichert');
      } else {
        const url = URL.createObjectURL(blob);
        const link = Object.assign(document.createElement('a'), { href: url, download: name });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setNote('Bild gespeichert');
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.warn('Rückblick als Bild:', err);
        setNote(share ? 'Teilen hat nicht geklappt' : 'Speichern hat nicht geklappt');
      }
    } finally {
      setBusy(false);
    }
  };
  const hint = note && <p className="story-note" role="status">{note}</p>;
  return (
    <>
      {canShare() && <button className="story-solid" onClick={() => run(true)} disabled={busy}>Teilen</button>}
      <button className={canShare() ? 'story-plain' : 'story-solid'} onClick={() => run(false)} disabled={busy}>Speichern</button>
      {hint}
    </>
  );
}
