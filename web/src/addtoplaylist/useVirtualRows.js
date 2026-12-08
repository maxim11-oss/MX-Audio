// Das Fenster der gezeichneten Zeilen in der langen Liste von "Zu Playlist hinzufügen": Überschriften und Zeilen haben
// feste Höhen, gezeichnet werden nur die im und um das Fenster (Bibliotheken mit Tausenden Playlists bleiben flüssig).
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { OVERSCAN } from './data.js';

// scroller/virt: Refs des Scrollbereichs und der Liste darin; bodyOn: ob der Scrollbereich überhaupt steht;
// layoutKey: ändert sich, wenn sich darüber etwas ein- oder ausblendet (verschiebt den Beginn der Liste);
// panel: Ref des Dialogs (für die Zeile, die per Pfeiltaste angesteuert wurde)
export function useVirtualRows({ flat, scroller, virt, panel, bodyOn, layoutKey, tabId }) {
  const [win, setWin] = useState({ top: 0, h: 560 });
  const [offset, setOffset] = useState(0);
  const pendingFocus = useRef(null);
  // Wo die Liste im Scrollbereich beginnt (darüber stehen Neue Playlist, neue Zeilen, Hinweise)
  const measure = () => {
    const top = virt.current?.offsetTop ?? 0;
    setOffset((now) => (now === top ? now : top));
  };
  const measureNow = useRef(measure);
  measureNow.current = measure;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    let frame = 0;
    const read = () => {
      frame = 0;
      setWin((now) => (now.top === el.scrollTop && now.h === el.clientHeight ? now : { top: el.scrollTop, h: el.clientHeight }));
      measureNow.current();
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    el.addEventListener('scroll', soon, { passive: true });
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon);
    watch?.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', soon);
      watch?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyOn]);
  // Nur wenn sich darüber etwas ändert (nicht nach jedem Zeichnen), und beim Wechsel der Listenlänge
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(measure, [layoutKey, flat.total]);
  // Eine Zeile, die per Pfeiltaste angesteuert wurde und erst jetzt gezeichnet ist, bekommt den Fokus
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const el = panel.current?.querySelector(`[data-row="${id}"]`);
    if (el) {
      pendingFocus.current = null;
      el.focus({ preventScroll: true });
    }
  });

  const shownRows = useMemo(() => {
    const list = flat.list;
    const from = win.top - offset - OVERSCAN;
    const to = win.top + win.h - offset + OVERSCAN;
    // erste Zeile, die unter "from" noch hineinragt (binäre Suche)
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].y + list[mid].h <= from) lo = mid + 1;
      else hi = mid;
    }
    const keep = new Set();
    for (let i = lo; i < list.length && list[i].y < to; i++) keep.add(i);
    // Die Zeile mit dem Tab-Stopp und eine angesteuerte Zeile bleiben immer gezeichnet
    for (const id of [tabId, pendingFocus.current]) if (flat.at.has(id)) keep.add(flat.at.get(id));
    return [...keep].sort((a, b) => a - b).map((i) => list[i]);
  }, [flat, win, offset, tabId]);

  return { shownRows, offset, setWin, pendingFocus };
}
