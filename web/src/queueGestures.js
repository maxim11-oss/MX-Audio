// Gesten für Listen der Warteschlange am Handy (Mini-Warteschlange in PlayerBar.jsx, „Als Nächstes“ im großen Player):
// nach links wischen entfernt den Titel, am Griff (≡) gezogen wird umsortiert. Die Stellen sind Positionen in der
// Liste, die der Aufrufer bei move/remove selbst auf die Warteschlange umrechnen kann; trägt eine Zeile data-q, gilt
// stattdessen dieser Platz (Spalte am Tablet, die nur einen Ausschnitt zeigt). setDragging/setOver setzen die
// Klassen dragging und drop-before/-after, die auch das Ziehen mit der Maus nutzt.
import { useRef } from 'react';
import { tap } from './haptics.js';
import { swipe } from './swipe.js';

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
    onContextMenu: (e) => e.preventDefault(),
    onClick: (e) => e.stopPropagation(),
  });

  return { row, grip };
}
