import { calm } from './util.js';
import { EASE, MS } from './motion.js';
// Wischen mit dem Finger: Das Element folgt dem Finger auf einer Achse; über der Schwelle löst es beim Loslassen
// aus, sonst federt es zurück. Für Finger und Stift (z. B. Focus Pen am Tablet), mit der Maus wird nicht gewischt. Senkrechtes Scrollen bleibt
// beim Browser, solange das Element touch-action: pan-y (bzw. pan-x für die y-Achse) trägt.
// Während des Wischens trägt das Element die Klasse swiping (für Hinweise per CSS) und wird nur über transform
// (und opacity) bewegt, damit der Browser es auf eigener Ebene verschiebt, ohne die Seite neu zu berechnen.
//
// axis: 'x' oder 'y'. onLeft/onRight (x) bzw. onDown (y) werden beim Loslassen über der Schwelle aufgerufen.
// exit (nur x): Das Element gleitet in Wischrichtung hinaus, die Aktion läuft, und der neue Inhalt kommt von der
// Gegenseite herein (Mini-Player). Ohne exit federt es nur zurück (Listenzeilen).
// exit: 'handoff' (nur x): Beim Auslösen gibt die Geste sofort ab. Die Aktion bekommt den Weg des Fingers in
// Pixeln und führt die Bewegung selbst von dort weiter (Cover-Karussell im großen Player).
// Der Zustand hängt am Element, nicht an den Handlern: Listen rendern beim Abspielen oft neu, und ein Wischen
// soll das überstehen.
const states = new WeakMap();
const timers = new WeakMap();
const entering = new WeakMap();
// Elemente, die gerade hinausgleiten: Eine neue Geste darf die ausstehende Aktion nicht abbrechen
const leaving = new WeakSet();

// Zeiten und Kurven aus motion.js (gleich den CSS-Tokens)
export const EASE_OUT = EASE.out;
export const EASE_IN = EASE.in;

// Eigene Werte vom Element nehmen, damit die Stylesheets wieder gelten
const settle = (element) => {
  leaving.delete(element);
  element.style.transition = '';
  element.style.transform = '';
  element.style.opacity = '';
  element.style.willChange = '';
  element.classList.remove('swiping', 'armed');
};

const later = (element, ms, fn) => {
  clearTimeout(timers.get(element));
  timers.set(element, setTimeout(fn, ms));
};

// Federnd zurück auf Ausgangslage
const reset = (element) => {
  states.delete(element);
  if (calm()) return settle(element);
  element.style.transition = `transform ${MS.base}ms ${EASE_OUT}, opacity ${MS.base}ms ${EASE_OUT}`;
  element.style.transform = '';
  element.style.opacity = '';
  later(element, MS.base + 40, () => settle(element));
};

// Hinaus in Wischrichtung, Aktion, dann von der Gegenseite wieder herein
const leave = (element, { moved, width }, action) => {
  const dir = Math.sign(moved);
  states.delete(element);
  leaving.add(element);
  if (calm()) {
    settle(element);
    action();
    return;
  }
  // Auch hinter dem üblichen Ziel noch ein kurzes Stück in Wischrichtung auslaufen.
  const distance = Math.max(width * 0.4, Math.abs(moved) + 14);
  element.style.willChange = 'transform, opacity';
  element.style.transition = `transform ${MS.fast}ms ${EASE_IN}, opacity ${MS.fast}ms ${EASE_IN}`;
  element.style.transform = `translate3d(${dir * distance}px, 0, 0)`;
  element.style.opacity = '0';
  later(element, MS.fast + 20, () => {
    action();
    // Explizite Startposition statt eines erzwungenen Layouts zwischen zwei Style-Änderungen.
    element.style.transition = 'none';
    element.style.transform = '';
    element.style.opacity = '';
    leaving.delete(element);
    const run = element.animate(
      [{ transform: `translate3d(${-dir * 14}px, 0, 0)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: MS.base, easing: EASE_OUT }
    );
    entering.set(element, run);
    run.onfinish = run.oncancel = () => {
      if (entering.get(element) !== run) return;
      entering.delete(element);
      settle(element);
    };
  });
};

// onArm (optional): einmal, wenn der Finger die Schwelle erreicht; bis dahin trägt das Element zusätzlich die
// Klasse armed (für Hinweise per CSS), z. B. um dort kurz zu vibrieren.
export function swipe({ axis = 'x', onLeft, onRight, onDown, threshold = 72, exit = false, onArm }) {
  return {
    onPointerDown(e) {
      // Der Stift wischt wie der Finger (Android meldet ihn als „pen“); nur die Maus bleibt beim Klicken
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      const element = e.currentTarget;
      // Läuft noch ein Hinausgleiten, bleibt es dabei; ein Zurückfedern dagegen lässt sich neu greifen
      if (e.isPrimary === false || leaving.has(element)) return;
      states.set(element, { pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, active: false, samples: [] });
    },
    onPointerMove(e) {
      const element = e.currentTarget;
      const state = states.get(element);
      if (!state || e.pointerId !== state.pointer) return;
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
        // Beim bloßen Antippen muss das Aufräumen der letzten Geste weiterlaufen.
        clearTimeout(timers.get(element));
        const arrival = entering.get(element);
        if (arrival) {
          entering.delete(element);
          arrival.cancel();
        }
        state.active = true;
        // Einmal messen, bevor die Geste Styles schreibt.
        if (axis === 'x' && exit === true) state.width = element.offsetWidth || 300;
        element.style.transition = 'none';
        element.style.willChange = state.width ? 'transform, opacity' : 'transform';
        element.classList.add('swiping');
        element.setPointerCapture?.(e.pointerId);
      }
      // In Richtungen ohne Aktion bewegt sich das Element nur zäh
      const allowed = axis === 'x' ? (along > 0 ? onRight : onLeft) : along > 0 && onDown;
      state.moved = allowed ? along : along / 6;
      // Für die Geschwindigkeit nur die letzten ~100 ms behalten
      state.samples.push({ t: e.timeStamp, a: along });
      while (state.samples.length > 2 && e.timeStamp - state.samples[0].t > 100) state.samples.shift();
      element.style.transform = axis === 'x' ? `translate3d(${state.moved}px, 0, 0)` : `translate3d(0, ${Math.max(0, state.moved)}px, 0)`;
      // Mit Weg wird das Element leicht blasser, bevor es hinausgleitet
      if (state.width) element.style.opacity = allowed ? String(1 - Math.min(1, Math.abs(state.moved) / state.width) * 0.5) : '';
      const armed = Boolean(allowed) && Math.abs(state.moved) >= threshold;
      if (armed !== element.classList.contains('armed')) {
        element.classList.toggle('armed', armed);
        if (armed) onArm?.();
      }
    },
    onPointerUp(e) {
      const element = e.currentTarget;
      const state = states.get(element);
      if (!state || e.pointerId !== state.pointer) return;
      if (!state.active) {
        states.delete(element);
        return;
      }
      // Nach einem Wischen kein Klick auf das, was unter dem Finger lag (kommt keiner, fällt die Sperre weg)
      const swallow = (click) => {
        click.stopPropagation();
        click.preventDefault();
      };
      element.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => element.removeEventListener('click', swallow, { capture: true }), 350);

      // Weit genug gewischt oder schnell geflickt (> 0,5 px/ms)
      const first = state.samples[0];
      const last = state.samples[state.samples.length - 1];
      const speed = last && first && last.t > first.t ? (last.a - first.a) / (last.t - first.t) : 0;
      const flick = exit && e.timeStamp - last.t <= 100 && Math.abs(state.moved) > 24 && Math.abs(speed) > 0.5 && Math.sign(speed) === Math.sign(state.moved);
      const action = axis === 'x' ? (state.moved > 0 ? onRight : onLeft) : state.moved > 0 ? onDown : undefined;
      const fire = action && (Math.abs(state.moved) >= threshold || flick) && (axis === 'x' || state.moved > 0);
      if (fire && axis === 'x' && exit === 'handoff') {
        const from = state.moved;
        states.delete(element);
        settle(element);
        action(from);
      } else if (fire && axis === 'x' && exit) leave(element, state, action);
      else {
        reset(element);
        if (fire) action();
      }
    },
    onPointerCancel(e) {
      const state = states.get(e.currentTarget);
      if (state && state.pointer === e.pointerId) reset(e.currentTarget);
    },
  };
}

// Ein Menü kann schon während der Einfahrt gegriffen oder geschlossen werden.
// Die CSS-Animation würde sonst bis zu ihrem Ende die neue Position überstimmen.
function takeSheet(node) {
  const opening = node.getAnimations().find((a) => a.animationName === 'sheet-in' || a.animationName === 'atp-in');
  if (!opening) return;
  node.style.transform = getComputedStyle(node).transform;
  opening.cancel();
  // Die übernommene Position ist der Start für die folgende Transition.
  void node.offsetHeight;
}

// Zum Schließen ziehen: Das Ziel (Player, Seite) folgt dem Finger nach unten, ohne dass React etwas rendert.
// Die Richtung wird nach den ersten ~10 px festgelegt; waagerechte Gesten bleiben unberührt.
// Beim Loslassen: weiter als 25 % der Höhe oder schneller als 0,5 px/ms schließt (Animation läuft ab der
// aktuellen Stelle weiter hinaus), sonst federt das Ziel zurück. Nach oben gibt es nur Widerstand; onUp
// meldet ein deutliches Hochwischen (> 60 px). scroller: Ist er scrollbar, bleibt Hochwischen beim Scrollen.
// Native Listener, weil touchmove nicht passiv sein darf, sonst lässt sich das Scrollen nicht verhindern.
// Liefert die Aufräumfunktion.
// onLeave: Das Schließen ist entschieden, die Fläche gleitet gleich hinaus (z. B. Abdunkelung ausblenden)
export function dragToClose(host, { target, exclude, enabled = () => true, scroller, onClose, onLeave, onUp }) {
  let g = null;
  let frame = 0;
  let timer = 0;
  const paint = () => {
    frame = 0;
    if (g?.node) g.node.style.transform = `translate3d(0, ${g.shown}px, 0)`;
  };

  const start = (e) => {
    if (g) end({ type: 'touchcancel' });
    if (e.touches.length !== 1 || !enabled(e) || (exclude && e.target.closest(exclude))) {
      g = null;
      return;
    }
    const t = e.touches[0];
    g = { x: t.clientX, y: t.clientY, mode: null, lock: 0, dy: 0, raw: 0, shown: 0, origin: 0, node: null, pts: [{ t: e.timeStamp, y: t.clientY }] };
  };

  const move = (e) => {
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.mode) {
      if (Math.hypot(dx, dy) < 10) return;
      // Waagerecht: gehört Cover und Songtext, nicht diesem Ziehen
      if (Math.abs(dx) > Math.abs(dy)) {
        g = null;
        return;
      }
      // Ist der Inhalt scrollbar, gehört Hochwischen dem Scrollen (nicht dem Öffnen der Warteschlange)
      const box = typeof scroller === 'function' ? scroller() : scroller;
      if (dy < 0 && box && box.scrollHeight > box.clientHeight + 1) {
        g = null;
        return;
      }
      const node = target();
      if (!node) {
        g = null;
        return;
      }
      clearTimeout(timer);
      g.mode = 'v';
      g.node = node;
      g.lock = dy;
      // Greift der Finger ein noch zurückfedernd Ziel, beginnt es dort, wo es gerade ist
      takeSheet(node);
      g.origin = new DOMMatrixReadOnly(getComputedStyle(node).transform).m42 || 0;
      node.style.transition = 'none';
      node.style.willChange = 'transform';
      node.style.transform = `translate3d(0, ${g.origin}px, 0)`;
    }
    if (e.cancelable) e.preventDefault();
    g.raw = dy;
    g.dy = dy - g.lock;
    const total = g.origin + g.dy;
    g.shown = total > 0 ? total : Math.max(-28, total / 6);
    g.pts.push({ t: e.timeStamp, y: t.clientY });
    while (g.pts.length > 2 && e.timeStamp - g.pts[0].t > 100) g.pts.shift();
    if (!frame) frame = requestAnimationFrame(paint);
  };

  const end = (e) => {
    const s = g;
    g = null;
    if (!s || s.mode !== 'v') return;
    cancelAnimationFrame(frame);
    frame = 0;
    const node = s.node;
    const height = node.offsetHeight || window.innerHeight;
    const first = s.pts[0];
    const last = s.pts[s.pts.length - 1];
    const speed = e.timeStamp - last.t <= 100 && last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
    const cancelled = e.type === 'touchcancel';
    const close = !cancelled && s.shown > 24 && (s.shown > height * 0.25 || speed > 0.5);

    if (close) {
      onLeave?.();
      if (calm()) {
        onClose();
        return;
      }
      // Ab der aktuellen Stelle weiter hinaus; schneller Finger, kürzere Zeit
      const ms = Math.round(Math.min(220, Math.max(120, (height - s.shown) / Math.max(speed, 1.6))));
      node.style.transition = `transform ${ms}ms ${EASE_IN}`;
      node.style.transform = `translate3d(0, ${height}px, 0)`;
      timer = setTimeout(onClose, ms);
      return;
    }
    // Zurück auf 0
    if (calm()) {
      settle(node);
    } else {
      node.style.transition = `transform ${MS.base}ms ${EASE_OUT}`;
      node.style.transform = 'translate3d(0, 0, 0)';
      timer = setTimeout(() => settle(node), MS.base + 50);
    }
    if (!cancelled && s.raw < -60 && s.shown <= 0) onUp?.();
  };

  host.addEventListener('touchstart', start, { passive: true });
  host.addEventListener('touchmove', move, { passive: false });
  host.addEventListener('touchend', end, { passive: true });
  host.addEventListener('touchcancel', end, { passive: true });
  return () => {
    host.removeEventListener('touchstart', start);
    host.removeEventListener('touchmove', move);
    host.removeEventListener('touchend', end);
    host.removeEventListener('touchcancel', end);
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}

// Eine Fläche von unten hereingleiten lassen (großer Player, Songtext, Warteschlange). Sie wartet unter dem
// Bildschirmrand, bis der Browser sie einmal gezeichnet hat, und gleitet erst dann hoch: Eine CSS-Animation
// liefe schon während des Aufbaus der Fläche und verlöre auf dem Handy ihre ersten Bilder (das sieht nach
// Ruckeln aus). Oben angekommen, verschwinden die eigenen Werte wieder. Liefert die Aufräumfunktion.
// onStart(ms) läuft im selben Moment wie der Start der Bewegung (Coverflug am Handy, konzept/coverFlight.js).
export function slideIn(node, ms = MS.slow, onStart = null) {
  if (!node || calm()) return () => {};
  node.style.transition = 'none';
  node.style.transform = 'translate3d(0, 100%, 0)';
  node.style.willChange = 'transform';
  let second = 0;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    // Das Cover misst seine Start- und Zielfläche, solange der Player noch stillsteht.
    onStart?.(ms);
    node.style.transition = `transform ${ms}ms ${EASE_OUT}`;
    node.style.transform = 'translate3d(0, 0, 0)';
  };
  const first = requestAnimationFrame(() => {
    second = requestAnimationFrame(start);
  });
  // Zeichnet der Browser gerade nicht (Fenster im Hintergrund), kämen die zwei Bilder nie: Dann bliebe die
  // Fläche unter dem Rand stehen. Nach spätestens 150 ms geht es deshalb in jedem Fall los.
  const fallback = setTimeout(start, 150);
  // Nur aufräumen, wenn die Fläche wirklich oben steht: Greift vorher der Finger zu oder schließt ein Knopf,
  // gehören die Werte der Geste bzw. slideOut
  const arrived = (e) => {
    if (e.target !== node || e.propertyName !== 'transform') return;
    node.removeEventListener('transitionend', arrived);
    if (!node.classList.contains('closing') && !new DOMMatrixReadOnly(getComputedStyle(node).transform).m42) settle(node);
  };
  node.addEventListener('transitionend', arrived);
  return () => {
    cancelAnimationFrame(first);
    cancelAnimationFrame(second);
    clearTimeout(fallback);
    node.removeEventListener('transitionend', arrived);
  };
}

// Eine Fläche ohne Geste hinaus gleiten lassen (Schließen per Knopf); danach done
export function slideOut(node, done) {
  if (!node || calm()) {
    done();
    return;
  }
  takeSheet(node);
  const height = node.offsetHeight || window.innerHeight;
  node.style.willChange = 'transform';
  node.style.transition = `transform ${MS.base}ms ${EASE_IN}`;
  node.style.transform = `translate3d(0, ${height}px, 0)`;
  setTimeout(done, MS.base + 20);
}

// Eigene Werte entfernen, nachdem eine Fläche hinausgeglitten und ausgeblendet ist
export { settle as clearMotion };
