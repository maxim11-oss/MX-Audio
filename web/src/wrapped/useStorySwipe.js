import { useCallback, useLayoutEffect, useRef } from 'react';

// Tippen, Halten, Wischen. Die Karte direkt verschieben, ohne bei jedem Pointer-Event die Story neu zu rendern.
// Die Nachbarszene (ghost) hängt an ihrer Kante mit am Finger; nach dem Loslassen trägt ghost das alte Bild hinaus.
const EASE = 'cubic-bezier(.18,.8,.24,1)';
const at = (x, y = 0) => `translate3d(${x}px, ${y}px, 0)`;

export function useStorySwipe({ index, last, reduced, hold, peek, ghost, step, back, close, share }) {
  const pointer = useRef(null);
  const running = useRef([]);
  const incoming = useRef(null);

  const stop = useCallback(() => {
    running.current.forEach((animation) => animation.cancel());
    running.current = [];
  }, []);
  const move = useCallback((el, from, to, done) => {
    const animation = el.animate([{ transform: from }, { transform: to }], { duration: 310, easing: EASE });
    running.current.push(animation);
    if (done) animation.finished.then(done, () => {});
  }, []);
  const hide = useCallback(() => {
    if (ghost.current) ghost.current.style.visibility = 'hidden';
  }, [ghost]);

  // Zurück an den Platz
  const settle = useCallback((el, p) => {
    stop();
    el.style.transform = '';
    if (reduced || (!p.dx && !p.dy)) return hide();
    move(el, at(p.dx, p.dy), at(0));
    if (p.by) move(ghost.current, at(p.dx + p.by * p.width), at(p.by * p.width), hide);
    return undefined;
  }, [reduced, stop, move, hide, ghost]);

  useLayoutEffect(() => {
    const entry = incoming.current;
    incoming.current = null;
    if (entry) {
      const { el, dx, by } = entry;
      const width = el.clientWidth;
      ghost.current.style.visibility = 'visible';
      ghost.current.style.transform = at(-by * width);
      move(el, at(dx + by * width), at(0));
      move(ghost.current, at(dx), at(-by * width), hide);
    } else hide();
    return stop;
  }, [index, move, hide, stop, ghost]);

  function onPointerDown(e) {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
    const el = e.currentTarget;
    // Einmal messen, bevor die Geste schreibt
    const width = el.clientWidth;
    stop();
    hide();
    el.setPointerCapture(e.pointerId);
    pointer.current = { id: e.pointerId, at: performance.now(), x: e.clientX, y: e.clientY, dx: 0, dy: 0, by: 0, width };
    hold(true);
  }

  function onPointerMove(e) {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId || reduced) return;
    const el = e.currentTarget;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.dx && Math.abs(dx) < Math.max(6, Math.abs(dy))) {
      // Nach unten schließt: Die Karte gibt schon beim Ziehen nach
      if (dy > 6 || p.dy) {
        p.dy = Math.max(0, dy) * 0.6;
        el.style.transform = at(0, p.dy);
      }
      return;
    }
    p.dy = 0;
    const edge = dx > 0 ? index === 0 : index === last;
    p.dx = dx * (edge ? 0.15 : 1);
    el.style.transform = `translateX(${p.dx}px)`;
    const by = dx < 0 ? 1 : -1;
    if (by !== p.by) {
      p.by = !edge && peek(by) ? by : 0;
      ghost.current.style.visibility = p.by ? 'visible' : 'hidden';
    }
    if (p.by) ghost.current.style.transform = at(p.dx + p.by * p.width);
  }

  function finish(e) {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    pointer.current = null;
    hold(false);
    const el = e.currentTarget;
    if (e.type !== 'pointerup') return settle(el, p);
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (dy < -55 && -dy > Math.abs(dx) * 1.25) {
      settle(el, p);
      return share?.();
    }
    if (dy > 90 && dy > Math.abs(dx) * 1.4) return close();
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      const by = dx < 0 ? 1 : -1;
      if (index + by < 0 || index + by > last) return settle(el, p);
      el.style.transform = '';
      if (!reduced) incoming.current = { el, by, dx: p.dx };
      return step(by, true);
    }
    settle(el, p);
    if (performance.now() - p.at > 300 || Math.abs(dx) > 12 || Math.abs(dy) > 12) return undefined;
    const box = el.getBoundingClientRect();
    if (e.clientX - box.left < box.width / 3) back();
    else step(1);
    return undefined;
  }

  return { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish };
}
