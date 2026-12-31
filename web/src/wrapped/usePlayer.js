import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { releaseContours } from './contours.js';
import { paint, stageLayout, transitionDuration, W } from './scenes.js';
import { useStorySwipe } from './useStorySwipe.js';

// Der Abspieler für Woche, Monat (StatStory.jsx) und Jahr (pages/stats/Recap.jsx): Uhr, Zeichnen, Übergänge, Tasten und
// Gesten. Die Oberfläche darum herum gehört der jeweiligen Ansicht; sie bindet die Refs ein.
//
// calm: „Bewegung reduzieren“, jede Szene steht sofort in ihrem Endbild · stopped: angehalten (auch solange geteilt wird)
// takesKey(e): ob eine Taste dem Rückblick gilt

// So weit in der Zeit steht jede Szene still
const DONE = 60;

// Beim Wischen ist der erste Teil des Übergangs schon am Rand zu sehen.
// Nach dem Loslassen setzt die Verformung an genau dieser Stelle fort.
const swipeStart = (info) => transitionDuration(info) * .55;

// Schafft das Gerät die Bilder nicht flüssig, läuft die Bewegung mit weniger Bildpunkten. Sobald etwas stillsteht, wird
// wieder in voller Schärfe gezeichnet. Gilt fürs Gerät, deshalb über den einzelnen Rückblick hinaus.
const LEVELS = [1, 0.75, 0.58];
const SLOW = 0.026;
let level = 0;

export function usePlayer({ scenes, info, art, calm, stopped, onPause, onClose, share, takesKey }) {
  const [index, setIndex] = useState(0);
  const [format, setFormat] = useState('portrait');
  const last = scenes.length - 1;
  const scene = scenes[Math.min(index, last)];
  const stage = useRef(null);
  const canvas = useRef(null);
  // Zweite Leinwand: beim Wischen die Nachbarszene, danach das alte Bild auf dem Weg hinaus
  const ghost = useRef(null);
  const top = useRef(null);
  const foot = useRef(null);
  const bar = useRef(null);
  const holding = useRef(false);
  const heldTimer = useRef(0);
  // Uhr der laufenden Szene. Kein React-Zustand: 60 Mal je Sekunde
  const clock = useRef({ t: 0, scene: null, before: null, dirty: true, stopped, slow: 0, idle: 0 });

  const go = useCallback((to) => setIndex((now) => Math.max(0, Math.min(last, typeof to === 'function' ? to(now) : to))), [last]);
  const next = useCallback(() => go((i) => i + 1), [go]);
  const back = useCallback(() => {
    // Wie bei Storys: mitten in der Szene erst an ihren Anfang, sonst eine zurück
    const c = clock.current;
    if (c.t > 1.2 && !calm && !c.stopped) Object.assign(c, { t: 0, before: null, dirty: true });
    else go((i) => i - 1);
  }, [go, calm]);

  useLayoutEffect(() => {
    clock.current.stopped = stopped;
  }, [stopped]);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || !art || !scene) return undefined;
    const ctx = el.getContext('2d', { alpha: false });
    const c = clock.current;
    if (c.scene?.id !== scene.id) {
      c.before = null;
      if (c.scene && !calm && !c.stopped) {
        // Zwei Höhenfelder lassen sich unmittelbar ineinander überführen.
        c.before = { scene: c.scene, t: c.t, layout: stageLayout(c) };
      }
      c.t = c.stopped && !calm ? scene.settle : c.before && c.swiped ? swipeStart(info) : 0;
    }
    c.swiped = false;
    c.scene = scene;
    const size = () => {
      const box = stage.current;
      const [wide, high] = [box.clientWidth, box.clientHeight];
      if (!wide || !high) return;
      // Hochkant wie beim Export 1080 Einheiten breit, quer 1080 hoch. Auch auf HiDPI höchstens 5 MP.
      const landscape = wide > high;
      setFormat(landscape ? 'landscape' : 'portrait');
      const limit = landscape ? Math.sqrt(5000000 * wide / high) : 1440;
      const width = Math.round(Math.min(limit, wide * Math.min(window.devicePixelRatio || 1, 2.5)));
      const height = Math.round((width * high) / wide);
      if (c.full?.[0] !== width || c.full[1] !== height) {
        c.full = [width, height];
        c.before = null;
      }
      const unit = W / Math.min(wide, high);
      // Auch bei langsamer Grafik bleibt für Text mindestens ein Bildpunkt je CSS-Pixel.
      c.minScale = Math.min(1, wide / width);
      c.width = landscape ? wide * unit : W;
      c.H = high * unit;
      c.top = (top.current?.offsetHeight || 0) * unit;
      c.bottom = (foot.current?.offsetHeight || 0) * unit;
      c.dirty = true;
    };
    // Die Leinwand auf die volle oder die gesenkte Zahl Bildpunkte stellen; danach ist sie leer
    const fit = (scale) => {
      const [width, height] = c.full.map((v) => Math.round(v * scale));
      if (el.width === width && el.height === height) return false;
      el.width = width;
      el.height = height;
      return true;
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(stage.current);
    if (top.current) watch.observe(top.current);
    if (foot.current) watch.observe(foot.current);
    const total = scene.settle + scene.hold;
    const end = index === last;
    // Nur laufende Muster über die letzte Textbewegung hinaus weiterzeichnen.
    const resting = scene.motion ?? scene.settle;
    let frame;
    let previous = performance.now();
    c.slow = 0;
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const step = Math.min(0.1, Math.max(0, now - previous) / 1000);
      previous = now;
      const run = !document.hidden && !holding.current && !c.stopped;
      if (run) c.t += step;
      if (bar.current) bar.current.style.transform = `scaleX(${end || (calm && c.stopped) ? 1 : Math.min(1, c.t / total)})`;
      if (run && !end && c.t >= total) return next();
      if (!c.H) return undefined;
      const still = calm || !run || c.t > resting;
      if (!still) {
        c.slow = Math.max(0, c.slow + (step > SLOW ? 1 : -0.5));
        if (c.slow >= 8 && level < LEVELS.length - 1) {
          level += 1;
          c.slow = 0;
        }
      }
      // Ein kurzes Antippen hält auch kurz an: Erst nach einem Moment Ruhe lohnt das scharfe Bild
      c.idle = still ? c.idle + step : 0;
      const sharp = calm || c.stopped || c.idle > 0.3;
      const quality = sharp ? 1 : LEVELS[level];
      if (still && !c.dirty && quality === c.quality) return undefined;
      c.quality = quality;
      c.dirty = false;
      fit(Math.max(c.minScale, quality));
      const k = el.width / c.width;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      if (!paint({ ctx, quality, width: c.width, H: c.H, t: calm ? DONE : c.t, top: c.top, bottom: c.bottom, info, art }, scene, c.before)) c.before = null;
      return undefined;
    };
    tick(previous);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
    };
  }, [scene, index, last, info, art, next, calm]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !takesKey(e)) return;
      if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(last);
      else if (e.key === ' ' && e.target?.tagName !== 'BUTTON') onPause();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => () => {
    clearTimeout(heldTimer.current);
    releaseContours();
  }, []);

  const match = () => {
    const el = ghost.current;
    const main = canvas.current;
    if (el.width !== main.width || el.height !== main.height) {
      el.width = main.width;
      el.height = main.height;
    }
    return el.getContext('2d', { alpha: false });
  };
  const gestures = useStorySwipe({
    share,
    index, last, reduced: calm, close: onClose, back, ghost,
    hold: (value) => {
      holding.current = value;
      clearTimeout(heldTimer.current);
      // Beim Halten treten die Knöpfe zurück, man sieht nur die Szene. Ein kurzer Tipp soll nicht flackern
      if (value) heldTimer.current = setTimeout(() => stage.current && (stage.current.dataset.held = ''), 260);
      else delete stage.current?.dataset.held;
    },
    // Die Nachbarszene so, wie sie nach dem Loslassen anfängt
    peek: (by) => {
      const c = clock.current;
      const near = scenes[index + by];
      if (!near || !art || !c.H) return false;
      const ctx = match();
      const k = ctx.canvas.width / c.width;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      const t = calm ? DONE : c.stopped ? near.settle : swipeStart(info);
      const before = calm || c.stopped ? null : { scene: c.scene, t: c.t, layout: stageLayout(c) };
      paint({ ctx, quality: c.quality, width: c.width, H: c.H, t, top: c.top, bottom: c.bottom, info, art }, near, before);
      return true;
    },
    step: (by, swiped) => {
      if (swiped) {
        const ctx = match();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(canvas.current, 0, 0);
      }
      clock.current.swiped = swiped;
      go((i) => i + by);
    },
  });
  return { index, last, scene, go, gestures, format, refs: { stage, canvas, ghost, top, foot, bar } };
}
