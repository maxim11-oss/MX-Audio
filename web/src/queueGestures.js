// Gesten für Listen der Warteschlange am Handy (Mini-Warteschlange in PlayerBar.jsx, „Als Nächstes“ im großen Player):
// nach links wischen entfernt den Titel, am Griff (≡) gezogen wird umsortiert. Die Stellen sind Positionen in der
// Liste, die der Aufrufer bei move/remove selbst auf die Warteschlange umrechnen kann; trägt eine Zeile data-q, gilt
// stattdessen dieser Platz (Spalte am Tablet, die nur einen Ausschnitt zeigt). Beim Ziehen rücken die übrigen Zeilen
// beiseite und die Lücke zeigt den neuen Platz (liftItem in dragSort.js, wie „Playlist bearbeiten“). setDragging setzt
// die Klasse dragging; onLand läuft bei der Ankunft, bevor die neue Reihenfolge gezeichnet wird.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import { tap } from './haptics.js';
import { EASE_IN, EASE_OUT, swipe } from './swipe.js';
import { calm } from './util.js';
import { MS } from './motion.js';
import { liftItem, scrollerOf } from './pages/music/dragSort.js';

export function useQueueGestures({ move, remove, setDragging, onLand }) {
  const lifted = useRef(null);

  const row = (i) =>
    swipe({
      threshold: 90,
      onArm: () => tap(10),
      onLeft: () => {
        tap(15);
        remove(i);
      },
    });

  const release = (cancelled) => {
    const g = lifted.current;
    if (!g || g.released) return;
    g.released = true;
    // Der Schatten geht schon auf dem Weg an den Platz zurück (queue-drag.css)
    g.row.dataset.landet = '';
    g.lift.drop((from, to) => {
      lifted.current = null;
      delete g.row.dataset.landet;
      // Ist inzwischen der nächste Titel dran, stehen alle Zeilen einen Platz weiter oben: Es zählt, wo sie jetzt sind
      const rows = [...g.list.children];
      const at = rows.indexOf(g.row);
      const goal = Math.min(rows.length - 1, Math.max(0, to + at - from));
      const place = (n) => (rows[n].dataset.q === undefined ? n : Number(rows[n].dataset.q));
      flushSync(() => {
        setDragging(null);
        if (at !== -1 && goal !== at) move(place(at), place(goal));
      });
      if (at !== -1 && goal !== at) tap(15);
    }, cancelled);
  };

  // Der Griff gehört dem Ziehen allein: Das Wischen der Zeile bekommt davon nichts mit
  const grip = () => ({
    onPointerDown(e) {
      e.stopPropagation();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const row = e.currentTarget.closest('li');
      // Gleitet die vorige Zeile noch an ihren Platz, ist sie jetzt da: Schnell nacheinander greifen geht
      if (lifted.current?.released) lifted.current.lift.finish();
      if (lifted.current) return;
      const list = row.parentElement;
      const items = [...list.children];
      const from = items.indexOf(row);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ohne Zeiger-Erfassung weiter */
      }
      const lift = liftItem({ items, from, x: e.clientX, y: e.clientY, vertical: true, scroller: scrollerOf(row, list), onSlot: () => tap(6), onLand });
      lifted.current = { row, list, lift, released: false };
      setDragging(items[from].dataset.q === undefined ? from : Number(items[from].dataset.q));
      tap(10);
    },
    onPointerMove(e) {
      const g = lifted.current;
      if (!g || g.released) return;
      e.stopPropagation();
      g.lift.move(e.clientX, e.clientY);
    },
    onPointerUp(e) {
      if (lifted.current) e.stopPropagation();
      release(false);
    },
    onPointerCancel: () => release(true),
    onLostPointerCapture: () => release(true),
    // Langes Drücken am Griff soll nicht das Android-Menü öffnen
    onContextMenu: (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    onClick: (e) => e.stopPropagation(),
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
  const here = () => new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42 || 0;

  let current = animateIn ? 'closed' : snap;
  let closing = false;
  let gone = false;
  let timer = 0;
  let begin = 0;
  let begin2 = 0;
  let fallback = 0;
  let frame = 0;
  let g = null;

  // --sheet-y: wie weit das Sheet unten steht. Den Abstand für die Statusleiste braucht es nur, solange es darunter
  // liegt (queue-sheet.css); er wächst mit derselben Kurve wie die Bewegung (@property in queue-sheet.css)
  const position = (y, h) => {
    sheet.style.transform = `translate3d(0, ${y}px, 0)`;
    sheet.style.setProperty('--sheet-y', `${Math.round(y)}px`);
    if (scrim) scrim.style.opacity = String(shade(y, h));
  };
  const prepare = (ms = 0, curve = EASE_OUT) => {
    sheet.style.willChange = 'transform';
    sheet.style.transition = ms ? `transform ${ms}ms ${curve}, --sheet-y ${ms}ms ${curve}` : 'none';
    if (scrim) scrim.style.transition = ms ? `opacity ${ms}ms ${curve}` : 'none';
  };
  const paintDrag = () => {
    frame = 0;
    if (g?.mode === 'v') position(g.shown, g.height);
  };
  const stopDrag = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    g = null;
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
    stopDrag();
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
    stopDrag();
    clearTimeout(timer);
    const h = height();
    const ms = calm() ? 0 : Math.round(130 + 110 * clamp((h - here()) / h, 0, 1));
    prepare(ms, EASE_IN);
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
  const start = (e) => {
    if (g?.mode === 'v') go(g.from, g.height);
    if (closing || e.touches.length !== 1 || e.target.closest(exclude)) {
      g = null;
      return;
    }
    const t = e.touches[0];
    g = {
      x: t.clientX,
      y: t.clientY,
      mode: null,
      lock: 0,
      from: current === 'closed' ? snap : current,
      grab: Boolean(head && e.target.closest(head)),
      shown: 0,
      pts: [{ t: e.timeStamp, y: t.clientY }],
    };
  };
  const move = (e) => {
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.mode) {
      if (Math.hypot(dx, dy) < 10) return;
      // Waagerecht: gehört den Zeilen (Wischen zum Entfernen), nicht dem Sheet
      if (Math.abs(dx) > Math.abs(dy)) {
        g = null;
        return;
      }
      const list = box();
      const atTop = !list || list.scrollTop <= 0;
      // Am Griff und Kopf immer; in der Liste nur beim Herunterziehen, wenn sie ganz oben steht. Hochwischen in der
      // Liste ist echtes Scrollen (nativ, klappt auf jedem Gerät); das Scroll-Ereignis fährt das Sheet dann auf
      // Vollbild (onScroll unten). Früher übernahm hier das Skript jede senkrechte Bewegung bei halber Höhe und die
      // Liste war gesperrt; am echten Android-Handy ließ sich das Sheet so gar nicht bedienen.
      if (!(g.grab || (dy > 0 && atTop))) {
        g = null;
        return;
      }
      clearTimeout(timer);
      g.mode = 'v';
      // Zwischen Aufsetzen und Richtungsentscheidung kann das Blatt noch weitergleiten.
      g.y0 = here();
      g.lock = dy;
      // Erst messen, dann schreiben. Alle weiteren Bewegungen bis zum nächsten Bild bündeln.
      g.height = height();
      prepare();
      // Beim Greifen eine laufende Transition sofort an ihrer sichtbaren Position anhalten.
      g.shown = g.y0;
      position(g.shown, g.height);
    } else {
      g.shown = clamp(g.y0 + (dy - g.lock), 0, g.height);
      if (!frame) frame = requestAnimationFrame(paintDrag);
    }
    if (e.cancelable) e.preventDefault();
    g.pts.push({ t: e.timeStamp, y: t.clientY });
    while (g.pts.length > 2 && e.timeStamp - g.pts[0].t > 100) g.pts.shift();
  };
  const end = (e) => {
    const s = g;
    stopDrag();
    if (!s || s.mode !== 'v') return;
    if (e.type === 'touchcancel') return go(s.from, s.height);
    // Nach dem Ziehen kein Klick auf das, was unter dem Finger lag
    const swallow = (click) => {
      click.stopPropagation();
      click.preventDefault();
    };
    sheet.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => sheet.removeEventListener('click', swallow, { capture: true }), 350);

    const first = s.pts[0];
    const last = s.pts[s.pts.length - 1];
    const speed = e.timeStamp - last.t <= 100 && last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0; // px/ms, nach unten positiv
    const h = half(s.height);
    const projected = s.shown + speed * 160;
    let target;
    if (projected < h * 0.6) target = 'full';
    else if (s.from === 'full' || projected < h + (s.height - h) * 0.3) target = 'half';
    else target = 'closed';
    if (target === 'closed') {
      tap(8);
      dismiss();
      return;
    }
    if (target !== s.from) tap(8);
    go(target, s.height);
  };

  // Scrollt die Liste bei halber Höhe nach unten (Finger wischt hoch), fährt das Sheet auf Vollbild
  const onScroll = (e) => {
    if (current !== 'half' || closing || g?.mode === 'v') return;
    // Läuft die Liste nur mit, weil eine Zeile am Rand gezogen wird, bleibt das Blatt stehen, sonst rutschte sie vom Finger
    if (sheet.querySelector('li.dragging')) return;
    const list = box();
    if (list && e.target === list && list.scrollTop > 4) go('full');
  };
  sheet.addEventListener('scroll', onScroll, { capture: true, passive: true });
  sheet.addEventListener('touchstart', start, { passive: true });
  sheet.addEventListener('touchmove', move, { passive: false });
  sheet.addEventListener('touchend', end, { passive: true });
  sheet.addEventListener('touchcancel', end, { passive: true });

  // Hereingleiten: erst unter den Rand, dann (wenn gezeichnet) auf den Rastpunkt, damit die Bewegung nicht ruckelt
  if (animateIn && !calm()) {
    const h = height();
    prepare();
    position(h, h);
    const run = () => {
      if (gone || closing || g?.mode === 'v' || current !== 'closed') return;
      clearTimeout(fallback);
      go(snap);
    };
    begin = requestAnimationFrame(() => {
      begin2 = requestAnimationFrame(run);
    });
    fallback = setTimeout(run, 150);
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
      stopDrag();
      cancelAnimationFrame(begin);
      cancelAnimationFrame(begin2);
      clearTimeout(fallback);
      clearTimeout(timer);
      sheet.removeEventListener('scroll', onScroll, { capture: true });
      sheet.removeEventListener('touchstart', start);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', end);
      // Wechselt die Ansicht (Songtext statt Warteschlange), wächst das Sheet weich auf Vollbild statt zu springen
      const y = here();
      const keep = !closing && sheet.isConnected && y > 2 && !calm();
      delete sheet.dataset.snap;
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.style.willChange = '';
      sheet.style.removeProperty('--sheet-y');
      if (keep) sheet.animate([{ transform: `translate3d(0, ${y}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }], { duration: MS.slow, easing: EASE_OUT });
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
