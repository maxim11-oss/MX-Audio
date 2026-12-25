import { useLayoutEffect, useRef } from 'react';
import { EASE, MS } from '../../motion.js';
import { number } from './common.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Zählt eine Zahl zu ihrem neuen Wert hoch (oder herunter). Der Text steht ohne React im Element, damit nicht jedes Bild
// die Seite neu zeichnet; die Breite ist fest (gleich breite Ziffern, --sx-chars vom Endwert).
export function useCount(value) {
  const node = useRef(null);
  const last = useRef(0);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = value;
    const show = (n) => node.current && (node.current.textContent = number.format(Math.round(n)));
    if (calm() || from === value || document.hidden) return void show(value);
    const begin = performance.now();
    const time = 700;
    let frame = 0;
    const step = (at) => {
      const t = Math.min(1, Math.max(0, (at - begin) / time));
      show(from + (value - from) * (1 - (1 - t) ** 4));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    show(from);
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      show(value);
    };
  }, [value]);
  return node;
}

// Ändert sich die Reihenfolge einer Rangliste, gleiten die Plätze an ihre neue Stelle. Kinder brauchen data-key.
export function useGlide(list, order) {
  const places = useRef(new Map());
  useLayoutEffect(() => {
    const next = new Map([...(list.current?.children || [])].map((el) => [el.dataset.key, { el, x: el.offsetLeft, y: el.offsetTop }]));
    if (!calm())
      for (const [key, { el, x, y }] of next) {
        const old = places.current.get(key);
        if (old && (old.x !== x || old.y !== y)) el.animate({ transform: [`translate(${old.x - x}px, ${old.y - y}px)`, 'none'] }, { duration: MS.slower, easing: EASE.emph });
      }
    places.current = next;
  }, [list, order]);
}
