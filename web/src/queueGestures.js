// Gesten für Listen der Warteschlange am Handy (Mini-Warteschlange in PlayerBar.jsx, „Als Nächstes“ im großen Player):
// nach links wischen entfernt den Titel, am Griff (≡) gezogen wird umsortiert (rowGrip.js). Die Stellen kann der Aufrufer
// bei move/remove selbst auf die Warteschlange umrechnen.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { offsetY, pullY, swallowClick, whenDrawn } from './gesture.js';
import { tap } from './haptics.js';
import { useRowGrip } from './rowGrip.js';
import { swipe } from './swipe.js';
import { calm } from './util.js';
import { EASE, MS } from './motion.js';

export function useQueueGestures({ move, remove, setDragging, onLand }) {
  const grip = useRowGrip({ move, setDragging, onLand, inList: true });

  const row = (i) =>
    swipe({
      threshold: 90,
      onArm: () => tap(10),
      onLeft: () => {
        tap(15);
        remove(i);
      },
    });

  return { row, grip };
}

// ── Bottom-Sheet der Warteschlange am Handy ──
// Zwei Rastpunkte: „half“ (das Sheet ragt 2/3 der Bildschirmhöhe hoch, oben steht der abgedunkelte Player) und „full“
// (Vollbild). Das Sheet ist immer so hoch wie der Bildschirm und wird nur mit transform verschoben (half = 1/3 der
// Höhe nach unten), es ändert nie seine Größe. Im Ruhezustand setzt data-snap die Lage per CSS (queue-sheet.css);
// beim Ziehen und Gleiten gehören transform und transition dem Element (inline) und werden danach wieder abgegeben.
//
// Wer die Geste bekommt (native touch-Ereignisse, weil touchmove nicht passiv sein darf):
// - Beginnt sie am Griff oder Kopf (head), zieht sie immer das Sheet.
// - Beginnt sie in der Liste, entscheidet die Richtung nach den ersten ~10 px: Waagerecht gehört den Zeilen (nach
//   links wischen entfernt). Senkrecht zieht sie das Sheet, wenn es nicht ganz oben steht (bei „half“ in beide
//   Richtungen, die Liste scrollt dort nie) oder wenn es oben steht und die Liste ganz oben ist und nach unten
//   gezogen wird. Sonst scrollt die Liste ganz normal.
// - Der Griff zum Umsortieren (exclude) und Menüs bleiben außen vor: Dort startet die Geste gar nicht.
// Loslassen: Der Endpunkt wird mit der Geschwindigkeit hochgerechnet und rastet am nächsten Punkt ein. Aus „full“
// geht es höchstens bis „half“, geschlossen wird erst von „half“ aus.
// Blatt und Abdunkelung gleiten mit derselben Kurve, auch beim Zurückziehen auf halbe Höhe.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function queueSheet(sheet, { scrim, scroller, head, exclude = 'input, .queue-grip, [role="menu"]', snap = 'half', animateIn = true, onClose }) {
  const height = () => sheet.offsetHeight || window.innerHeight;
  const half = (h) => Math.round(h / 3);
  const at = (name, h) => (name === 'full' ? 0 : name === 'half' ? half(h) : h);
  // Der Player dahinter wird mit dem Sheet dunkler: halb 0,4, voll 0,6, geschlossen 0
  const shade = (y, h) => clamp(1 - y / h, 0, 1) * 0.6;
  const box = () => (typeof scroller === 'function' ? scroller() : scroller ? sheet.querySelector(scroller) : null);

  let current = animateIn ? 'closed' : snap;
  let closing = false;
  let gone = false;
  let timer = 0;
  let begin = () => {};
  // Laufendes Ziehen: from = Rastpunkt beim Aufsetzen, y0 = Lage beim Greifen, full = Höhe
  let from = snap;
  let grab = false;
  let y0 = 0;
  let full = 0;

  // --sheet-y: wie weit das Sheet unten steht. Den Abstand für die Statusleiste braucht es nur, solange es darunter
  // liegt (queue-sheet.css); er wächst mit derselben Kurve wie die Bewegung (@property in queue-sheet.css)
  const position = (y, h) => {
    sheet.style.transform = `translate3d(0, ${y}px, 0)`;
    sheet.style.setProperty('--sheet-y', `${Math.round(y)}px`);
    if (scrim) scrim.style.opacity = String(shade(y, h));
  };
  const prepare = (ms = 0, curve = EASE.out) => {
    sheet.style.willChange = 'transform';
    sheet.style.transition = ms ? `transform ${ms}ms ${curve}, --sheet-y ${ms}ms ${curve}` : 'none';
    if (scrim) scrim.style.transition = ms ? `opacity ${ms}ms ${curve}` : 'none';
  };
  // Angekommen: die Lage übernimmt das Stylesheet (data-snap), die eigenen Werte entfallen
  const rest = (name, h) => {
    current = name;
    sheet.dataset.snap = name;
    sheet.style.transition = '';
    sheet.style.transform = '';
    sheet.style.willChange = '';
    sheet.style.setProperty('--sheet-y', `${at(name, h)}px`);
  };
  const go = (name, h = height()) => {
    pull.stop();
    clearTimeout(timer);
    current = name;
    const ms = calm() ? 0 : MS.slow;
    prepare(ms);
    position(at(name, h), h);
    if (ms) timer = setTimeout(() => rest(name, h), ms + 30);
    else rest(name, h);
  };
  const dismiss = () => {
    if (closing || gone) return;
    closing = true;
    pull.stop();
    clearTimeout(timer);
    const h = height();
    const ms = calm() ? 0 : Math.round(130 + 110 * clamp((h - offsetY(sheet)) / h, 0, 1));
    prepare(ms, EASE.in);
    position(h, h);
    if (ms) timer = setTimeout(() => onClose?.(), ms);
    else onClose?.();
  };
  const toggle = () => {
    if (closing) return;
    tap(8);
    go(current === 'full' ? 'half' : 'full');
  };

  // ── Gesten ──
  const dragged = (dy) => clamp(y0 + dy, 0, full);
  const pull = pullY(sheet, {
    start(e) {
      if (closing || e.target.closest(exclude)) return false;
      from = current === 'closed' ? snap : current;
      grab = Boolean(head && e.target.closest(head));
      return true;
    },
    // Am Griff und Kopf immer; in der Liste nur beim Herunterziehen, wenn sie ganz oben steht. Hochwischen in der
    // Liste ist echtes Scrollen (nativ, klappt auf jedem Gerät); das Scroll-Ereignis fährt das Sheet dann auf
    // Vollbild (onScroll unten). Früher übernahm hier das Skript jede senkrechte Bewegung bei halber Höhe und die
    // Liste war gesperrt; am echten Android-Handy ließ sich das Sheet so gar nicht bedienen.
    claim(dy) {
      if (!grab && (dy < 0 || box()?.scrollTop > 0)) return false;
      clearTimeout(timer);
      // Erst messen, dann schreiben: Das Blatt kann noch gleiten und wird an der sichtbaren Stelle angehalten
      y0 = offsetY(sheet);
      full = height();
      prepare();
      position(y0, full);
      return true;
    },
    paint: (dy) => position(dragged(dy), full),
    drop({ dy, speed, cancelled }) {
      if (cancelled) return go(from, full);
      swallowClick(sheet);
      const h = half(full);
      const projected = dragged(dy) + speed * 160;
      let target;
      if (projected < h * 0.6) target = 'full';
      else if (from === 'full' || projected < h + (full - h) * 0.3) target = 'half';
      else target = 'closed';
      if (target !== from) tap(8);
      return target === 'closed' ? dismiss() : go(target, full);
    },
  });

  // Scrollt die Liste bei halber Höhe nach unten (Finger wischt hoch), fährt das Sheet auf Vollbild
  const onScroll = (e) => {
    if (current !== 'half' || closing || pull.active()) return;
    // Läuft die Liste nur mit, weil eine Zeile am Rand gezogen wird, bleibt das Blatt stehen, sonst rutschte sie vom Finger
    if (sheet.querySelector('li.dragging')) return;
    const list = box();
    if (list && e.target === list && list.scrollTop > 4) go('full');
  };
  sheet.addEventListener('scroll', onScroll, { capture: true, passive: true });

  // Hereingleiten: erst unter den Rand, dann (wenn gezeichnet) auf den Rastpunkt, damit die Bewegung nicht ruckelt
  if (animateIn && !calm()) {
    const h = height();
    prepare();
    position(h, h);
    begin = whenDrawn(() => {
      if (gone || closing || pull.active() || current !== 'closed') return;
      go(snap);
    });
  } else {
    const h = height();
    prepare();
    position(at(snap, h), h);
    rest(snap, h);
  }

  return {
    dismiss,
    toggle,
    destroy() {
      gone = true;
      pull.off();
      begin();
      clearTimeout(timer);
      sheet.removeEventListener('scroll', onScroll, { capture: true });
      // Wechselt die Ansicht (Songtext statt Warteschlange), wächst das Sheet weich auf Vollbild statt zu springen
      const y = offsetY(sheet);
      const keep = !closing && sheet.isConnected && y > 2 && !calm();
      delete sheet.dataset.snap;
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.style.willChange = '';
      sheet.style.removeProperty('--sheet-y');
      if (keep) sheet.animate([{ transform: `translate3d(0, ${y}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }], { duration: MS.slow, easing: EASE.out });
    },
  };
}

// Hängt das Sheet an ein Element (sheetRef) und, wenn vorhanden, den Hintergrund (scrimRef). active schaltet es ein;
// Anfangs-Rastpunkt und Hereingleiten gelten, wie sie beim Einschalten sind. onClose läuft, wenn es zu ist.
export function useQueueSheet({ active, sheetRef, scrimRef, scroller, head, snap = 'half', animateIn = true, onClose }) {
  const ctl = useRef(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  useLayoutEffect(() => {
    if (!active || !sheetRef.current) return undefined;
    ctl.current = queueSheet(sheetRef.current, { scrim: scrimRef?.current, scroller, head, snap, animateIn, onClose: () => latest.current?.() });
    return () => {
      ctl.current?.destroy();
      ctl.current = null;
    };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(
    () => ({
      dismiss: () => (ctl.current ? ctl.current.dismiss() : latest.current?.()),
      toggle: () => ctl.current?.toggle(),
    }),
    []
  );
}
