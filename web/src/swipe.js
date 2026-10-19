// Wischen mit dem Finger: Das Element folgt dem Finger auf einer Achse; über der Schwelle löst es beim Loslassen
// aus, sonst federt es zurück. Nur für Touch (mit der Maus wird nicht gewischt). Senkrechtes Scrollen bleibt
// beim Browser, solange das Element touch-action: pan-y (bzw. pan-x für die y-Achse) trägt.
// Während des Wischens trägt das Element die Klasse swiping (für Hinweise per CSS) und wird nur über transform bewegt,
// damit der Browser es auf eigener Ebene verschiebt, ohne die Seite neu zu berechnen.
//
// axis: 'x' oder 'y'. onLeft/onRight (x) bzw. onDown (y) werden beim Loslassen über der Schwelle aufgerufen.
// Der Zustand hängt am Element, nicht an den Handlern: Listen rendern beim Abspielen oft neu, und ein Wischen
// soll das überstehen.
const states = new WeakMap();

const reset = (element) => {
  element.style.transition = 'transform 0.2s var(--ease-out)';
  element.style.transform = '';
  element.style.willChange = '';
  element.classList.remove('swiping');
  states.delete(element);
};

export function swipe({ axis = 'x', onLeft, onRight, onDown, threshold = 72 }) {
  return {
    onPointerDown(e) {
      if (e.pointerType !== 'touch') return;
      states.set(e.currentTarget, { x: e.clientX, y: e.clientY, moved: 0, active: false });
    },
    onPointerMove(e) {
      const element = e.currentTarget;
      const state = states.get(element);
      if (!state) return;
      const dx = e.clientX - state.x;
      const dy = e.clientY - state.y;
      const along = axis === 'x' ? dx : dy;
      const across = axis === 'x' ? dy : dx;
      // Erst wenn klar ist, dass es kein Scrollen ist
      if (!state.active) {
        if (Math.abs(across) > 12 && Math.abs(across) > Math.abs(along)) {
          states.delete(element);
          return;
        }
        if (Math.abs(along) < 10) return;
        state.active = true;
        element.setPointerCapture?.(e.pointerId);
      }
      // In Richtungen ohne Aktion bewegt sich das Element nur zäh
      const allowed = axis === 'x' ? (along > 0 ? onRight : onLeft) : along > 0 && onDown;
      state.moved = allowed ? along : along / 6;
      element.style.transition = 'none';
      element.style.willChange = 'transform';
      element.style.transform = axis === 'x' ? `translate3d(${state.moved}px, 0, 0)` : `translate3d(0, ${Math.max(0, state.moved)}px, 0)`;
      if (!element.classList.contains('swiping')) element.classList.add('swiping');
    },
    onPointerUp(e) {
      const element = e.currentTarget;
      const state = states.get(element);
      if (!state) return;
      reset(element);
      if (!state.active) return;
      // Nach einem Wischen kein Klick auf das, was unter dem Finger lag (kommt keiner, fällt die Sperre weg)
      const swallow = (click) => {
        click.stopPropagation();
        click.preventDefault();
      };
      element.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => element.removeEventListener('click', swallow, { capture: true }), 350);
      if (state.moved >= threshold) (axis === 'x' ? onRight : onDown)?.();
      else if (state.moved <= -threshold && axis === 'x') onLeft?.();
    },
    onPointerCancel(e) {
      if (states.has(e.currentTarget)) reset(e.currentTarget);
    },
  };
}
