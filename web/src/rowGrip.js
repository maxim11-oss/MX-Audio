// Eine Liste am Griff (≡) umsortieren: Warteschlange und „Playlist bearbeiten“. Die gezogene Zeile folgt dem Finger, die
// übrigen rücken beiseite und die Lücke zeigt den neuen Platz (liftItem in pages/music/dragSort.js). Die Stellen sind
// Positionen in der Liste; trägt eine Zeile data-q, gilt stattdessen dieser Platz (Spalte am Tablet, die nur einen
// Ausschnitt zeigt). setDragging setzt die Klasse dragging; onLand läuft bei der Ankunft, bevor die neue Reihenfolge
// gezeichnet wird. inList: Scrollt nichts, bleibt die Zeile in ihrer Liste statt nur im Bild.
import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { tap } from './haptics.js';
import { liftItem, scrollerOf } from './pages/music/dragSort.js';

export function useRowGrip({ move, setDragging, onLand, inList = false }) {
  const lifted = useRef(null);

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
  return () => ({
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
      const lift = liftItem({ items, from, x: e.clientX, y: e.clientY, vertical: true, scroller: scrollerOf(row, inList ? list : undefined), onSlot: () => tap(6), onLand });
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
}
