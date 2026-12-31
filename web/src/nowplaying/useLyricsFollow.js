import { useEffect, useLayoutEffect, useRef } from 'react';
import { glideFrom } from '../glide.js';
import { EASE, MS } from '../motion.js';

// So lange nach dem letzten eigenen Scrollen bleibt der Songtext stehen, dann kehrt er zur laufenden Zeile zurück
const RETURN_MS = 3500;
// Die Zeilen unter der laufenden folgen je ein wenig später: Der Text fließt nach, statt als Block zu rucken
const STEP_MS = 18;
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Tab'];

// Hält die laufende Zeile im Feld an derselben Höhe (anchor: Anteil von oben). Das Feld springt sofort an die neue Stelle,
// die sichtbaren Zeilen gleiten von ihrem alten Platz dorthin (glide.js). Scrollt man selbst, ruht das Mitlaufen
// (data-free am Feld) und kehrt nach einer Weile weich zurück; angehalten bleibt der Text, wo man liest.
export function useLyricsFollow(boxRef, { active, anchor, playing, ready }) {
  const s = useRef({ free: false, touching: false, intent: 0, own: -1, timer: 0, placed: false });
  const live = useRef({});
  live.current = { active, anchor, playing };

  const place = (smooth) => {
    const box = boxRef.current;
    if (!box) return;
    const row = box.children[live.current.active];
    const height = box.clientHeight;
    const from = box.scrollTop;
    // Zeile mittig auf der Höhe; eine sehr hohe Zeile beginnt trotzdem im Bild
    const want = row ? Math.min(row.offsetTop - height * live.current.anchor + row.offsetHeight / 2, row.offsetTop - height * 0.14) : 0;
    box.scrollTop = want;
    const to = box.scrollTop;
    s.current.own = to;
    if (!smooth || Math.abs(to - from) < 1) return;
    // Weite Sprünge kommen aus der Nähe statt durch den ganzen Text zu rasen
    const shift = Math.max(-height * 0.6, Math.min(height * 0.6, to - from));
    const reach = Math.abs(shift) + 40;
    // Erst alles messen, dann bewegen
    const lines = [];
    let below = 0;
    for (let i = 0; i < box.children.length; i++) {
      const line = box.children[i];
      const top = line.offsetTop - to;
      if (top > height + reach) break;
      if (top + line.offsetHeight < -reach) continue;
      if (shift > 0 && i > live.current.active) below = Math.min(below + 1, 7);
      lines.push([line, below * STEP_MS]);
    }
    for (const [line, delay] of lines) glideFrom(line, shift, { duration: MS.slower, delay, easing: EASE.inOut, always: true });
  };

  const follow = (smooth = true) => {
    clearTimeout(s.current.timer);
    s.current.free = false;
    if (boxRef.current) delete boxRef.current.dataset.free;
    place(smooth);
  };
  const later = () => {
    clearTimeout(s.current.timer);
    if (!live.current.playing || s.current.touching) return;
    s.current.timer = setTimeout(() => follow(), RETURN_MS);
  };

  useLayoutEffect(() => {
    if (!ready || s.current.free) return;
    place(s.current.placed);
    s.current.placed = true;
  }, [active, anchor, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Läuft es weiter, nachdem man angehalten gelesen hat, kehrt der Text zurück; angehalten bleibt er stehen
  useEffect(() => {
    if (s.current.free) later();
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const box = boxRef.current;
    if (!ready || !box) return undefined;
    const state = s.current;
    const intent = () => {
      state.intent = performance.now();
    };
    const key = (e) => SCROLL_KEYS.includes(e.key) && intent();
    const down = () => {
      state.touching = true;
      clearTimeout(state.timer);
    };
    const up = (e) => {
      if (e.touches.length) return;
      state.touching = false;
      if (state.free) later();
    };
    const scroll = () => {
      if (Math.abs(box.scrollTop - state.own) < 1.5) return;
      if (!state.free) {
        if (!state.touching && performance.now() - state.intent > 400) return;
        state.free = true;
        box.dataset.free = '';
      }
      state.own = -1;
      later();
    };
    // Drehen, Fenster ziehen, Schrift geladen: ohne Bewegung neu ausrichten
    const watch = new ResizeObserver(() => !state.free && place(false));
    watch.observe(box);
    const passive = { passive: true };
    box.addEventListener('wheel', intent, passive);
    box.addEventListener('keydown', key);
    box.addEventListener('keyup', key);
    box.addEventListener('touchstart', down, passive);
    box.addEventListener('touchend', up, passive);
    box.addEventListener('touchcancel', up, passive);
    box.addEventListener('scroll', scroll, passive);
    return () => {
      clearTimeout(state.timer);
      watch.disconnect();
      box.removeEventListener('wheel', intent);
      box.removeEventListener('keydown', key);
      box.removeEventListener('keyup', key);
      box.removeEventListener('touchstart', down);
      box.removeEventListener('touchend', up);
      box.removeEventListener('touchcancel', up);
      box.removeEventListener('scroll', scroll);
    };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Antippen einer Zeile: gleich wieder mitlaufen. Bei der laufenden Zeile ändert sich nichts, also hier zurückkehren
  return (index) => {
    if (index === live.current.active) follow();
    else {
      clearTimeout(s.current.timer);
      s.current.free = false;
      if (boxRef.current) delete boxRef.current.dataset.free;
    }
  };
}
