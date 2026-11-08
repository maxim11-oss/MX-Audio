// Gesten für Listen der Warteschlange am Handy (Mini-Warteschlange in PlayerBar.jsx, „Als Nächstes“ im großen Player):
// nach links wischen entfernt den Titel, am Griff (≡) gezogen wird umsortiert. Die Stellen sind Positionen in der
// Liste, die der Aufrufer bei move/remove selbst auf die Warteschlange umrechnet. setDragging/setOver setzen die
// Klassen dragging und drop-before/-after, die auch das Ziehen mit der Maus nutzt.
import { useRef } from 'react';
import { tap } from './haptics.js';
import { swipe } from './swipe.js';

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
    e.stopPropagation();
    lifted.current = null;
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

  // Der Griff gehört dem Ziehen allein: Das Wischen der Zeile bekommt davon nichts mit
  const grip = (i) => ({
    onPointerDown(e) {
      e.stopPropagation();
      const li = e.currentTarget.closest('li');
      const list = li.parentElement;
      lifted.current = { i, to: i, row: li, list, y: e.clientY, scroll: list.scrollTop, rects: [...list.children].map((n) => n.getBoundingClientRect()) };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ohne Zeiger-Erfassung weiter */
      }
      li.style.transition = 'none';
      li.style.zIndex = '1';
      setDragging(i);
      tap(10);
    },
    onPointerMove(e) {
      const g = lifted.current;
      if (!g) return;
      e.stopPropagation();
      // Am oberen oder unteren Rand der Liste läuft sie mit
      const box = g.list.getBoundingClientRect();
      if (e.clientY < box.top + 36) g.list.scrollTop -= 8;
      else if (e.clientY > box.bottom - 36) g.list.scrollTop += 8;
      const dy = e.clientY - g.y + (g.list.scrollTop - g.scroll);
      g.row.style.transform = `translate3d(0, ${dy}px, 0)`;
      const rect = g.rects[g.i];
      const middle = rect.top + rect.height / 2 + dy;
      const at = g.rects.findIndex((r) => middle >= r.top && middle < r.bottom);
      const to = at === -1 ? (middle < g.rects[0].top ? 0 : g.rects.length - 1) : at;
      if (to !== g.to) {
        g.to = to;
        setOver(to);
      }
    },
    onPointerUp: (e) => finish(e, false),
    onPointerCancel: (e) => finish(e, true),
    onClick: (e) => e.stopPropagation(),
  });

  return { row, grip };
}
