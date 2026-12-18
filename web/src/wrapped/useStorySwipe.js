import { useCallback, useLayoutEffect, useRef } from 'react';

// Die Karte direkt verschieben, ohne bei jedem Pointer-Event die Story neu zu rendern.
export function useStorySwipe({ index, last, reduced, hold, step, back, close, share }) {
  const pointer = useRef(null);
  const animation = useRef(null);
  const incoming = useRef(null);

  const slide = useCallback((el, from) => {
    animation.current?.cancel();
    el.style.transform = '';
    if (reduced || !from) return;
    animation.current = el.animate([
      { transform: `translateX(${from}px)` },
      { transform: 'translateX(0)' },
    ], { duration: 310, easing: 'cubic-bezier(.18,.8,.24,1)' });
  }, [reduced]);

  useLayoutEffect(() => {
    const entry = incoming.current;
    if (entry) slide(entry.el, entry.from);
    incoming.current = null;
    return () => animation.current?.cancel();
  }, [index, slide]);

  function onPointerDown(e) {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
    animation.current?.cancel();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    pointer.current = { id: e.pointerId, at: performance.now(), x: e.clientX, y: e.clientY, dx: 0 };
    hold(true);
  }

  function onPointerMove(e) {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId || reduced) return;
    const dx = e.clientX - p.x;
    if (!p.dx && Math.abs(dx) < Math.max(6, Math.abs(e.clientY - p.y))) return;
    const edge = dx > 0 ? index === 0 : index === last;
    p.dx = dx * (edge ? .15 : .84);
    e.currentTarget.style.transform = `translateX(${p.dx}px)`;
  }

  function finish(e) {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    pointer.current = null;
    hold(false);
    const el = e.currentTarget;
    if (e.type !== 'pointerup') return slide(el, p.dx);
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (dy < -55 && -dy > Math.abs(dx) * 1.25) {
      slide(el, p.dx);
      return share();
    }
    if (dy > 90 && dy > Math.abs(dx) * 1.4) return close();
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      const by = dx < 0 ? 1 : -1;
      if (index + by < 0 || index + by > last) return slide(el, p.dx);
      el.style.transform = '';
      incoming.current = { el, from: by * el.clientWidth * .28 };
      return step(by, true);
    }
    slide(el, p.dx);
    if (performance.now() - p.at > 300 || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
    const box = el.getBoundingClientRect();
    if (e.clientX - box.left < box.width / 3) back();
    else step(1);
  }

  return { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish };
}
