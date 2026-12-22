// Umsortieren per Ziehen, gemeinsam für die angehefteten Einträge der Bibliothek (usePinDrag, LibraryParts.jsx) und
// „Playlist bearbeiten“ (PlaylistEditor.jsx): Das gezogene Element folgt dem Finger, die übrigen rücken beiseite und
// zeigen so den neuen Platz, am Rand scrollt die Liste weiter, und losgelassen gleitet es an seinen Platz. Alles über
// transform direkt am Element; React zeichnet erst, wenn die neue Reihenfolge feststeht.
import { EASE, MS } from '../../motion.js';

// Platz, dessen Mitte dem Punkt am nächsten liegt (rects: [{ x, y, w, h }], Liste wie Raster)
export function slotAt(rects, x, y) {
  let best = 0;
  let least = Infinity;
  rects.forEach((r, i) => {
    const d = (r.x + r.w / 2 - x) ** 2 + (r.y + r.h / 2 - y) ** 2;
    if (d < least) {
      least = d;
      best = i;
    }
  });
  return best;
}

// Auf welchem Platz steht Eintrag k, solange der von from über to schwebt?
export function slotOf(k, from, to) {
  if (k === from) return to;
  if (from < to && k > from && k <= to) return k - 1;
  if (from > to && k >= to && k < from) return k + 1;
  return k;
}

// Liste nach dem Loslassen
export function moved(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

// Tempo des Mitscrollens am Rand: 0 außerhalb der Zone, sonst wachsend bis max (Pixel je Bild)
export function edgeSpeed(at, start, end, zone = 64, max = 14) {
  if (at < start + zone) return -Math.min(max, ((start + zone - at) / zone) * max);
  if (at > end - zone) return Math.min(max, ((at - (end - zone)) / zone) * max);
  return 0;
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Scrollt nichts davon, gilt fallback
export function scrollerOf(element, fallback = document.scrollingElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 1) return node;
  }
  return fallback;
}

// Hebt items[from] an. onSlot(to): neuer Platz (kurzes Vibrieren). Liefert move(x, y) und drop(commit, cancelled);
// commit(from, to) läuft, wenn das Element angekommen ist, und muss die neue Reihenfolge sofort zeichnen (flushSync).
// vertical: nur auf und ab (Liste), sonst frei (Raster). scroller: die Fläche, die am Rand mitläuft (sonst gesucht).
// onLand(): angekommen, die Zeilen sind noch verschoben. finish(): sofort ankommen (das Nächste wird schon gegriffen)
export function liftItem({ items, from, x, y, vertical = false, onSlot, onLand, scroller = scrollerOf(items[from]) }) {
  const element = items[from];
  const start = scroller.scrollTop;
  const rects = items.map((item) => {
    const r = item.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const home = rects[from];
  // Nur der sichtbare Teil zählt: Das halb offene Blatt der Warteschlange ragt unten aus dem Bild
  const seen = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
  const box = { top: Math.max(0, seen.top), bottom: Math.min(window.innerHeight, seen.bottom) };
  const ease = still() ? 'none' : `transform ${MS.base}ms ${EASE.out}`;
  let to = from;
  let point = { x, y };
  let frame = 0;
  let over = false;
  let landing = null;

  const place = (k) => {
    const slot = rects[slotOf(k, from, to)];
    const own = rects[k];
    const [dx, dy] = [slot.x - own.x, slot.y - own.y];
    items[k].style.transition = ease;
    items[k].style.transform = dx || dy ? `translate3d(${dx}px, ${dy}px, 0)` : '';
  };
  const follow = () => {
    const dx = vertical ? 0 : point.x - x;
    // Bleibt ganz im Bild, auch wenn der Finger über den Rand hinaus zieht: Dort scrollt die Liste weiter
    const reach = Math.max(Math.min(0, box.top - home.y), Math.min(Math.max(0, box.bottom - home.h - home.y), point.y - y));
    const dy = reach + scroller.scrollTop - start;
    element.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    const next = slotAt(rects, home.x + home.w / 2 + dx, home.y + home.h / 2 + dy);
    if (next === to) return;
    // Nur wer zwischen altem und neuem Platz steht, rückt (lange Playlists)
    const [low, high] = [Math.min(from, to, next), Math.max(from, to, next)];
    to = next;
    for (let k = low; k <= high; k++) if (k !== from) place(k);
    onSlot?.(to);
  };
  const run = () => {
    frame = 0;
    if (over) return;
    const speed = edgeSpeed(point.y, box.top, box.bottom);
    if (!speed) return;
    const before = scroller.scrollTop;
    scroller.scrollTop += speed;
    if (scroller.scrollTop === before) return;
    follow();
    frame = requestAnimationFrame(run);
  };
  element.style.transition = 'none';

  const clear = () => {
    for (const item of items) {
      item.style.transition = 'none';
      item.style.transform = '';
    }
  };
  return {
    move(px, py) {
      if (over) return;
      point = { x: px, y: py };
      follow();
      frame ||= requestAnimationFrame(run);
    },
    drop(commit, cancelled = false) {
      if (over) return;
      over = true;
      cancelAnimationFrame(frame);
      if (cancelled) {
        const last = to;
        to = from;
        for (let k = Math.min(from, last); k <= Math.max(from, last); k++) if (k !== from) place(k);
      }
      const slot = rects[to];
      const settle = () => {
        landing = null;
        onLand?.();
        clear();
        commit(from, to);
        // Erst nach dem Zeichnen wieder die Übergänge aus dem Stylesheet zulassen
        void element.offsetWidth;
        for (const item of items) item.style.transition = '';
      };
      if (still()) return settle();
      element.style.transition = `transform ${MS.base}ms ${EASE.out}`;
      element.style.transform = `translate3d(${slot.x - home.x}px, ${slot.y - home.y}px, 0)`;
      const timer = setTimeout(settle, MS.base);
      landing = () => {
        clearTimeout(timer);
        settle();
      };
    },
    finish: () => landing?.(),
  };
}
