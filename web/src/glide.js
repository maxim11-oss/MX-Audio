// Weiches Nachrücken: Das Element steht im Layout schon am Ziel und gleitet von dort, wo man es zuletzt gesehen hat.
// Bewegt wird nur translate (läuft auf eigener Ebene, transform bleibt für Größe und Gesten frei). Kommt mitten in der
// Bewegung die nächste, geht sie von der aktuellen Stelle weiter statt zu springen. always: gleitet auch bei
// „weniger Bewegung“ (nur der Songtext, siehe songtext-plus.css).
import { useLayoutEffect, useRef } from 'react';
import { EASE, MS } from './motion.js';
import { calm } from './util.js';

const running = new WeakMap();

export function glideFrom(element, dy, { duration = MS.slow, delay = 0, easing = EASE.out, always = false } = {}) {
  const old = running.get(element);
  if (old) {
    dy += parseFloat(getComputedStyle(element).translate.split(' ')[1]) || 0;
    old.cancel();
    running.delete(element);
  }
  if (Math.abs(dy) < 0.5 || (calm() && !always)) return;
  const animation = element.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration, delay, easing, fill: 'backwards' });
  running.set(element, animation);
  animation.onfinish = () => running.get(element) === animation && running.delete(element);
}

// Zeilen einer Liste gleiten an ihren neuen Platz, sobald sich keys ändert (entfernt, umsortiert, weitergerückt).
// Die Rückgabe hold() merkt vor dem Loslassen, wo die Zeilen gerade zu sehen sind (gezogene Zeile unter dem Finger).
// dragging: Platz der gezogenen Zeile oder null; so gleitet sie auch zurück, wenn sich nichts geändert hat.
export function useRowGlide(listRef, keys, dragging = null) {
  const seen = useRef(null);
  const held = useRef(null);
  const last = useRef(keys);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (dragging !== null) return;
    const rows = list ? [...list.children] : [];
    const before = held.current || seen.current;
    held.current = null;
    const now = new Map(rows.map((row, i) => [keys[i], row.offsetTop]));
    seen.current = now;
    last.current = keys;
    if (!before || !list) return;
    const top = list.scrollTop - 200;
    const bottom = top + list.clientHeight + 400;
    const base = rows[0]?.offsetTop || 0;
    rows.forEach((row, i) => {
      const from = before.get(keys[i]);
      const to = now.get(keys[i]);
      // Nur was man sieht: vorher oder nachher im Bild
      if (from === undefined || from === to || Math.max(from, to) - base < top || Math.min(from, to) - base > bottom) return;
      glideFrom(row, from - to);
    });
  }, [keys, dragging, listRef]);
  return () => {
    const list = listRef.current;
    if (!list) return;
    held.current = new Map(
      [...list.children].map((row, i) => {
        const style = getComputedStyle(row);
        const lift = style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m42;
        const aside = style.translate === 'none' ? 0 : (parseFloat(style.translate.split(' ')[1]) || 0) * (style.translate.includes('%') ? row.offsetHeight / 100 : 1);
        return [last.current[i], row.offsetTop + lift + aside];
      })
    );
  };
}
