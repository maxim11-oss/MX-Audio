// Gesten für Listen der Warteschlange am Handy (Mini-Warteschlange in PlayerBar.jsx, „Als Nächstes“ im großen Player):
// nach links wischen entfernt den Titel, am Griff (≡) gezogen wird umsortiert. Die Stellen sind Positionen in der
// Liste, die der Aufrufer bei move/remove selbst auf die Warteschlange umrechnen kann; trägt eine Zeile data-q, gilt
// stattdessen dieser Platz (Spalte am Tablet, die nur einen Ausschnitt zeigt). setDragging/setOver setzen die
// Klassen dragging und drop-before/-after, die auch das Ziehen mit der Maus nutzt.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { tap } from './haptics.js';
import { EASE_IN, EASE_OUT, swipe } from './swipe.js';
import { calm } from './util.js';
import { EASE, MS } from './motion.js';

// Die Fläche, die beim Ziehen läuft: der nächste Vorfahr, der wirklich scrollt (am Tablet die Spalte .queue-body,
// nicht die Liste selbst), sonst die Liste
function scrollerOf(list) {
  for (let el = list; el && el !== document.body; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) return el;
  }
  return list;
}

export function useQueueGestures({ move, remove, setDragging, setOver }) {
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

  const finish = (e, cancelled) => {
    const g = lifted.current;
    if (!g) return;
    if (e) e.stopPropagation();
    lifted.current = null;
    cancelAnimationFrame(g.frame);
    g.row.style.transition = '';
    g.row.style.transform = '';
    g.row.style.zIndex = '';
    if (!cancelled && g.to !== g.i) {
      move(g.i, g.to);
      tap(15);
    }
    setDragging(null);
    setOver(null);
  };

  // Zeile unter den Finger legen und das Ziel bestimmen. Das Ziel ist die Stelle der Zeile, über der die Mitte der
  // gezogenen Zeile liegt: Trägt die Zeile data-q, ist das deren Platz in der ganzen Warteschlange (die Spalte zeigt
  // nur einen Ausschnitt), sonst ihre Stelle in der Liste.
  const place = (g) => {
    const dy = g.curY - g.y + (g.scroller.scrollTop - g.scroll);
    g.row.style.transform = `translate3d(0, ${dy}px, 0)`;
    const rect = g.rects[g.pos];
    const middle = rect.top + rect.height / 2 + dy;
    const at = g.rects.findIndex((r) => middle >= r.top && middle < r.bottom);
    const slot = at === -1 ? (middle < g.rects[0].top ? 0 : g.rects.length - 1) : at;
    const to = g.ids[slot] ?? slot;
    if (to !== g.to) {
      g.to = to;
      setOver(to);
    }
  };

  // Am oberen oder unteren Rand der sichtbaren Fläche läuft sie mit, auch wenn der Finger still hält (dann kommt
  // kein Zeiger-Ereignis): je näher am Rand, desto schneller
  const follow = (g) => {
    g.frame = 0;
    if (lifted.current !== g) return;
    const box = g.scroller.getBoundingClientRect();
    const edge = Math.min(64, box.height / 4);
    let speed = 0;
    if (g.curY < box.top + edge) speed = -(1 - Math.max(0, g.curY - box.top) / edge);
    else if (g.curY > box.bottom - edge) speed = 1 - Math.max(0, box.bottom - g.curY) / edge;
    if (speed) g.scroller.scrollTop += Math.round(speed * 16);
    place(g);
    g.frame = requestAnimationFrame(() => follow(g));
  };

  // Der Griff gehört dem Ziehen allein: Das Wischen der Zeile bekommt davon nichts mit
  const grip = (i) => ({
    onPointerDown(e) {
      e.stopPropagation();
      if (lifted.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const li = e.currentTarget.closest('li');
      const list = li.parentElement;
      const items = [...list.children];
      const scroller = scrollerOf(list);
      const g = {
        i,
        to: i,
        pos: items.indexOf(li),
        row: li,
        scroller,
        y: e.clientY,
        curY: e.clientY,
        scroll: scroller.scrollTop,
        rects: items.map((n) => n.getBoundingClientRect()),
        ids: items.map((n) => (n.dataset.q === undefined ? null : Number(n.dataset.q))),
        frame: 0,
      };
      lifted.current = g;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ohne Zeiger-Erfassung weiter */
      }
      li.style.transition = 'none';
      li.style.zIndex = '1';
      setDragging(i);
      tap(10);
      g.frame = requestAnimationFrame(() => follow(g));
    },
    onPointerMove(e) {
      const g = lifted.current;
      if (!g) return;
      e.stopPropagation();
      g.curY = e.clientY;
      place(g);
    },
    onPointerUp: (e) => finish(e, false),
    onPointerCancel: (e) => finish(e, true),
    onLostPointerCapture: () => finish(null, true),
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
// geht es höchstens bis „half“, geschlossen wird erst von „half“ aus. Einrasten mit Schwung, aber ohne Nachfedern
// (EASE.emph aus motion.js; die frühere Feder schoss 32 % über das Ziel hinaus und wirkte unruhig).
const SNAP = EASE.emph;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function queueSheet(sheet, { scrim, scroller, head, exclude = 'input, .queue-grip, [role="menu"]', snap = 'half', animateIn = true, onClose }) {
  const height = () => sheet.offsetHeight || window.innerHeight;
  const half = () => Math.round(height() / 3);
  const at = (name) => (name === 'full' ? 0 : name === 'half' ? half() : height());
  // Der Player dahinter wird mit dem Sheet dunkler: halb 0,4, voll 0,6, geschlossen 0
  const shade = (y) => clamp(1 - y / height(), 0, 1) * 0.6;
  const box = () => (typeof scroller === 'function' ? scroller() : scroller ? sheet.querySelector(scroller) : null);
  const here = () => new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42 || 0;

  let current = animateIn ? 'closed' : snap;
  let closing = false;
  let gone = false;
  let timer = 0;
  let begin = 0;
  let begin2 = 0;
  let fallback = 0;
  let g = null;

  // --sheet-y: wie weit das Sheet unten steht. Den Abstand für die Statusleiste braucht es nur, solange es darunter
  // liegt (queue-sheet.css); er wächst mit derselben Kurve wie die Bewegung (@property in queue-sheet.css)
  const paint = (y, ms = 0, curve = EASE_OUT) => {
    sheet.style.willChange = 'transform';
    sheet.style.transition = ms ? `transform ${ms}ms ${curve}, --sheet-y ${ms}ms ${curve}` : 'none';
    sheet.style.transform = `translate3d(0, ${y}px, 0)`;
    sheet.style.setProperty('--sheet-y', `${Math.round(y)}px`);
    if (scrim) {
      scrim.style.transition = ms ? `opacity ${ms}ms ${curve === SNAP ? EASE_OUT : curve}` : 'none';
      scrim.style.opacity = String(shade(y));
    }
  };
  // Angekommen: die Lage übernimmt das Stylesheet (data-snap), die eigenen Werte entfallen
  const rest = (name) => {
    current = name;
    sheet.dataset.snap = name;
    sheet.style.transition = '';
    sheet.style.transform = '';
    sheet.style.willChange = '';
    sheet.style.setProperty('--sheet-y', `${at(name)}px`);
  };
  const go = (name, ms = name === 'full' ? MS.slow : MS.slower, curve = name === 'full' ? EASE_OUT : SNAP) => {
    clearTimeout(timer);
    current = name;
    if (calm() || !ms) {
      paint(at(name));
      rest(name);
      return;
    }
    paint(at(name), ms, curve);
    timer = setTimeout(() => rest(name), ms + 30);
  };
  const dismiss = () => {
    if (closing || gone) return;
    closing = true;
    clearTimeout(timer);
    if (calm()) {
      paint(height());
      onClose?.();
      return;
    }
    const ms = Math.round(130 + 110 * clamp((height() - here()) / height(), 0, 1));
    paint(height(), ms, EASE_IN);
    timer = setTimeout(() => onClose?.(), ms);
  };
  const toggle = () => {
    if (closing) return;
    tap(8);
    go(current === 'full' ? 'half' : 'full');
  };

  // ── Gesten ──
  const start = (e) => {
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
      y0: here(),
      from: current,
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
      g.lock = dy;
      sheet.style.willChange = 'transform';
    }
    if (e.cancelable) e.preventDefault();
    g.shown = clamp(g.y0 + (dy - g.lock), 0, height());
    paint(g.shown);
    g.pts.push({ t: e.timeStamp, y: t.clientY });
    while (g.pts.length > 2 && e.timeStamp - g.pts[0].t > 100) g.pts.shift();
  };
  const end = (e) => {
    const s = g;
    g = null;
    if (!s || s.mode !== 'v') return;
    // Nach dem Ziehen kein Klick auf das, was unter dem Finger lag
    const swallow = (click) => {
      click.stopPropagation();
      click.preventDefault();
    };
    sheet.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => sheet.removeEventListener('click', swallow, { capture: true }), 350);

    const first = s.pts[0];
    const last = s.pts[s.pts.length - 1];
    const speed = last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0; // px/ms, nach unten positiv
    const h = half();
    const projected = e.type === 'touchcancel' ? s.shown : s.shown + speed * 160;
    let target;
    if (projected < h * 0.6) target = 'full';
    else if (s.from === 'full' || projected < h + (height() - h) * 0.3) target = 'half';
    else target = 'closed';
    if (target === 'closed') {
      tap(8);
      dismiss();
      return;
    }
    if (target !== s.from) tap(8);
    go(target);
  };

  // Scrollt die Liste bei halber Höhe nach unten (Finger wischt hoch), fährt das Sheet auf Vollbild
  const onScroll = (e) => {
    if (current !== 'half' || closing || g?.mode === 'v') return;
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
    paint(height());
    const run = () => {
      if (gone || closing || current !== 'closed') return;
      clearTimeout(fallback);
      go(snap, MS.slow, EASE_OUT);
    };
    begin = requestAnimationFrame(() => {
      begin2 = requestAnimationFrame(run);
    });
    fallback = setTimeout(run, 150);
  } else {
    paint(at(snap));
    rest(snap);
  }

  return {
    dismiss,
    toggle,
    destroy() {
      gone = true;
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
