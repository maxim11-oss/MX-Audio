import { offsetY, pullY, swallowClick, trail, whenDrawn } from './gesture.js';
import { EASE, MS } from './motion.js';
import { calm } from './util.js';
// Wischen mit dem Finger: Das Element folgt dem Finger waagerecht; über der Schwelle löst es beim Loslassen aus, sonst
// federt es zurück. Senkrecht ziehen nur dragToClose (unten) und das Blatt der Warteschlange (queueGestures.js).
// Für Finger und Stift (z. B. Focus Pen am Tablet), mit der Maus wird nicht gewischt. Senkrechtes Scrollen bleibt
// beim Browser, solange das Element touch-action: pan-y trägt.
// Während des Wischens trägt das Element die Klasse swiping (für Hinweise per CSS) und wird nur über transform
// (und opacity) bewegt, damit der Browser es auf eigener Ebene verschiebt, ohne die Seite neu zu berechnen.
//
// onLeft/onRight werden beim Loslassen über der Schwelle aufgerufen.
// exit: Das Element gleitet in Wischrichtung hinaus, die Aktion läuft, und der neue Inhalt kommt von der
// Gegenseite herein (Mini-Player). Ohne exit federt es nur zurück (Listenzeilen).
// exit: 'handoff': Beim Auslösen gibt die Geste sofort ab. Die Aktion bekommt den Weg des Fingers in
// Pixeln und führt die Bewegung selbst von dort weiter (Cover-Karussell im großen Player).
// Der Zustand hängt am Element, nicht an den Handlern: Listen rendern beim Abspielen oft neu, und ein Wischen
// soll das überstehen.
const states = new WeakMap();
const timers = new WeakMap();
const entering = new WeakMap();
// Elemente, die gerade hinausgleiten: Eine neue Geste darf die ausstehende Aktion nicht abbrechen
const leaving = new WeakSet();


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
  element.style.transition = `transform ${MS.base}ms ${EASE.out}, opacity ${MS.base}ms ${EASE.out}`;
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
  element.style.transition = `transform ${MS.fast}ms ${EASE.in}, opacity ${MS.fast}ms ${EASE.in}`;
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
      { duration: MS.base, easing: EASE.out }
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
export function swipe({ onLeft, onRight, threshold = 72, exit = false, onArm }) {
  return {
    onPointerDown(e) {
      // Der Stift wischt wie der Finger (Android meldet ihn als „pen“); nur die Maus bleibt beim Klicken
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      const element = e.currentTarget;
      // Läuft noch ein Hinausgleiten, bleibt es dabei; ein Zurückfedern dagegen lässt sich neu greifen
      if (e.isPrimary === false || leaving.has(element)) return;
      states.set(element, { pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, active: false, trail: trail() });
    },
    onPointerMove(e) {
      const element = e.currentTarget;
      const state = states.get(element);
      if (!state || e.pointerId !== state.pointer) return;
      const dx = e.clientX - state.x;
      const dy = e.clientY - state.y;
      // Erst wenn klar ist, dass es kein Scrollen ist
      if (!state.active) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          states.delete(element);
          return;
        }
        if (Math.abs(dx) < 10) return;
        // Beim bloßen Antippen muss das Aufräumen der letzten Geste weiterlaufen.
        clearTimeout(timers.get(element));
        const arrival = entering.get(element);
        if (arrival) {
          entering.delete(element);
          arrival.cancel();
        }
        state.active = true;
        // Einmal messen, bevor die Geste Styles schreibt.
        if (exit === true) state.width = element.offsetWidth || 300;
        element.style.transition = 'none';
        element.style.willChange = state.width ? 'transform, opacity' : 'transform';
        element.classList.add('swiping');
        element.setPointerCapture?.(e.pointerId);
      }
      // In Richtungen ohne Aktion bewegt sich das Element nur zäh
      const allowed = dx > 0 ? onRight : onLeft;
      state.moved = allowed ? dx : dx / 6;
      state.trail.add(e.timeStamp, dx);
      element.style.transform = `translate3d(${state.moved}px, 0, 0)`;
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
      swallowClick(element);

      // Weit genug gewischt oder schnell geflickt (> 0,5 px/ms)
      const speed = state.trail.speed(e.timeStamp);
      const flick = exit && Math.abs(state.moved) > 24 && Math.abs(speed) > 0.5 && Math.sign(speed) === Math.sign(state.moved);
      const action = state.moved > 0 ? onRight : onLeft;
      const fire = action && (Math.abs(state.moved) >= threshold || flick);
      if (fire && exit === 'handoff') {
        const from = state.moved;
        states.delete(element);
        settle(element);
        action(from);
      } else if (fire && exit) leave(element, state, action);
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
// onLeave: Das Schließen ist entschieden, die Fläche gleitet gleich hinaus (z. B. Abdunkelung ausblenden)
// Liefert die Aufräumfunktion.
export function dragToClose(host, { target, exclude, enabled = () => true, scroller, onClose, onLeave, onUp }) {
  let node = null;
  let origin = 0;
  let timer = 0;
  // Nach oben nur Widerstand
  const shown = (dy) => (origin + dy > 0 ? origin + dy : Math.max(-28, (origin + dy) / 6));
  const paint = (dy) => {
    node.style.transform = `translate3d(0, ${shown(dy)}px, 0)`;
  };
  const pull = pullY(host, {
    start: (e) => enabled(e) && !(exclude && e.target.closest(exclude)),
    claim(dy) {
      // Ist der Inhalt scrollbar, gehört Hochwischen dem Scrollen (nicht dem Öffnen der Warteschlange)
      const box = typeof scroller === 'function' ? scroller() : scroller;
      if (dy < 0 && box && box.scrollHeight > box.clientHeight + 1) return false;
      const next = target();
      if (!next) return false;
      node = next;
      clearTimeout(timer);
      // Greift der Finger ein noch zurückfederndes Ziel, beginnt es dort, wo es gerade ist
      takeSheet(node);
      origin = offsetY(node);
      node.style.transition = 'none';
      node.style.willChange = 'transform';
      paint(0);
      return true;
    },
    paint,
    drop({ dy, raw, speed, cancelled }) {
      const height = node.offsetHeight || window.innerHeight;
      const y = shown(dy);
      if (!cancelled && y > 24 && (y > height * 0.25 || speed > 0.5)) {
        onLeave?.();
        if (calm()) {
          onClose();
          return;
        }
        // Ab der aktuellen Stelle weiter hinaus; schneller Finger, kürzere Zeit
        const ms = Math.round(Math.min(220, Math.max(120, (height - y) / Math.max(speed, 1.6))));
        node.style.transition = `transform ${ms}ms ${EASE.in}`;
        node.style.transform = `translate3d(0, ${height}px, 0)`;
        timer = setTimeout(onClose, ms);
        return;
      }
      // Zurück auf 0
      if (calm()) {
        settle(node);
      } else {
        node.style.transition = `transform ${MS.base}ms ${EASE.out}`;
        node.style.transform = 'translate3d(0, 0, 0)';
        timer = setTimeout(() => settle(node), MS.base + 50);
      }
      if (!cancelled && raw < -60 && y <= 0) onUp?.();
    },
  });
  return () => {
    pull.off();
    clearTimeout(timer);
    if (node) node.style.willChange = '';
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
  const cancel = whenDrawn(() => {
    // Das Cover misst seine Start- und Zielfläche, solange der Player noch stillsteht.
    onStart?.(ms);
    node.style.transition = `transform ${ms}ms ${EASE.out}`;
    node.style.transform = 'translate3d(0, 0, 0)';
  });
  // Nur aufräumen, wenn die Fläche wirklich oben steht: Greift vorher der Finger zu oder schließt ein Knopf,
  // gehören die Werte der Geste bzw. slideOut
  const arrived = (e) => {
    if (e.target !== node || e.propertyName !== 'transform') return;
    node.removeEventListener('transitionend', arrived);
    if (!node.classList.contains('closing') && !offsetY(node)) settle(node);
  };
  node.addEventListener('transitionend', arrived);
  return () => {
    cancel();
    node.removeEventListener('transitionend', arrived);
    node.style.willChange = '';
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
  node.style.transition = `transform ${MS.base}ms ${EASE.in}`;
  node.style.transform = `translate3d(0, ${height}px, 0)`;
  setTimeout(done, MS.base + 20);
}

// Eigene Werte entfernen, nachdem eine Fläche hinausgeglitten und ausgeblendet ist
export { settle as clearMotion };
