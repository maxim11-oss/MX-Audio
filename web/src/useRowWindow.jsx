// Fenster für lange Listen (Titelliste, Warteschlange am PC): Im Dokument stehen nur die Zeilen im und um das Bild
// (rowWindow.js). Vorher wuchs die Liste beim Scrollen, bis Tausende Zeilen mit Cover dastanden, und wer aus einem Album
// zurückkam, landete oben, weil die Liste wieder klein begann.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import './list-window.css';
import { BLOCK, blockOf, blocksOf, FIRST_ROWS, piecesOf, planWindow, WINDOW_FROM } from './rowWindow.js';

// Zuletzt gemessene Zeilenhöhe je Art der Liste: So stimmt die Höhe beim nächsten Öffnen schon im ersten Zeichnen, und
// die Seite findet beim Zurückgehen genau an ihre Stelle
const known = new Map();
const START = { from: 0, to: blockOf(FIRST_ROWS) };

// Leere Lücke statt der fehlenden Zeilen. Die Werte stehen am Element, weil die Regeln der Zeilen (li) sonst mitgelten.
const gap = { display: 'block', flex: 'none', minHeight: 0, margin: 0, padding: 0, border: 0, background: 'none', opacity: 1, contentVisibility: 'visible', pointerEvents: 'none' };

// Abstand von einer Zeile zur nächsten. content-visibility liefert außerhalb des Bildes nur eine Schätzung, darum werden
// die zwei Zeilen dafür kurz ganz gezeichnet.
function measureRow(own) {
  const at = own.findIndex((row, i) => own[i + 1] && [row, own[i + 1]].every((one) => !('gap' in one.dataset) && !one.classList.contains('missing')));
  if (at === -1) return 0;
  const pair = [own[at], own[at + 1]];
  pair.forEach((row) => (row.style.contentVisibility = 'visible'));
  const height = pair[1].getBoundingClientRect().top - pair[0].getBoundingClientRect().top;
  pair.forEach((row) => (row.style.contentVisibility = ''));
  return height;
}

// total: Zahl der Zeilen; kind: Art der Liste (für die gemerkte Zeilenhöhe); scroller: Selektor der Fläche, die scrollt;
// off: alles zeichnen; hold: Zeile, die stehen bleiben muss (wird gezogen), oder null; rowOf: Stelle einer Zeile (li) in
// der Liste, wenn sie nicht in data-row steht. Einträge ohne data-row oder data-q (Angeheftetes davor) zählen nicht mit.
// first: Der Anfang bleibt immer stehen (Regeln für die erste Zeile nach dem Angehefteten).
const isRow = ({ dataset }) => 'row' in dataset || 'q' in dataset || 'gap' in dataset;
const rowNumber = (row) => Number(row.dataset.row);
// Ergebnis: list (Ref für die Liste), long und style (Klasse und Zeilenhöhe für die Liste, wenn das Fenster gilt), pieces (drawPieces), reveal
export function useRowWindow({ total, kind, scroller, off = false, hold = null, rowOf = rowNumber, first = false }) {
  const list = useRef(null);
  const [everything, setEverything] = useState(false); // keine scrollende Fläche gefunden
  const on = !off && !everything && total > WINDOW_FROM;
  const [shown, setShown] = useState(START);
  const [focused, setFocused] = useState(-1);
  const [rowHeight, setRowHeight] = useState(() => known.get(kind) || 60);
  const [space, setSpace] = useState(0);
  const measured = useRef(new Map());
  const live = useRef(null);
  live.current = { on, total, shown, rowHeight, kind, rowOf };
  const own = () => [...list.current.children].filter(isRow);

  // Höhe der stehenden Blöcke festhalten, bevor sie verschwinden: Ihre Lücke ist dann auf den Pixel gleich hoch
  const remember = () => {
    const starts = [];
    for (const row of own()) {
      const at = row.dataset.gap === undefined ? live.current.rowOf(row) : -1;
      if (at === -1 || at % BLOCK === 0) starts.push([at === -1 ? -1 : at / BLOCK, row.offsetTop]);
    }
    for (let i = 0; i < starts.length - 1; i++) if (starts[i][0] !== -1) measured.current.set(starts[i][0], starts[i + 1][1] - starts[i][1]);
  };
  const update = useRef(null);
  update.current = (box, now = false) => {
    const node = list.current;
    if (!node || !box?.clientHeight || !node.getClientRects().length) return;
    const state = live.current;
    const start = [...node.children].find(isRow);
    if (!start) return;
    const top = box.getBoundingClientRect().top - start.getBoundingClientRect().top;
    const { next, urgent } = planWindow(state.shown, { top, bottom: top + box.clientHeight, total: state.total, rowHeight: state.rowHeight, measured: measured.current });
    if (next === state.shown) return;
    remember();
    // Die Zeile mit dem Fokus bleibt: Sonst fiele er auf die Seite, und Pfeiltasten und offene Menüs wären weg
    const row = node.contains(document.activeElement) ? own().find((item) => item.contains(document.activeElement)) : null;
    const at = row ? state.rowOf(row) : -1;
    const apply = () => {
      setShown(next);
      setFocused(at >= 0 ? blockOf(at) : -1);
    };
    if (urgent && !now) flushSync(apply);
    else apply();
  };

  useLayoutEffect(() => {
    if (!on) return undefined;
    if (!list.current) return undefined;
    const box = list.current.closest(scroller);
    if (!box) {
      setEverything(true);
      return undefined;
    }
    const fit = () => {
      const height = list.current ? measureRow(own()) : 0;
      if (!height) return;
      setSpace(parseFloat(getComputedStyle(list.current).rowGap) || 0);
      if (Math.abs(height - live.current.rowHeight) < 0.05) return;
      measured.current.clear();
      known.set(live.current.kind, height);
      setRowHeight(height);
    };
    const scrolled = () => update.current(box);
    fit();
    box.addEventListener('scroll', scrolled, { passive: true });
    // Andere Breite (Fenster, Spalte, gedrehtes Handy) oder wieder eingeblendet: Zeilen können anders hoch sein
    let width = list.current.clientWidth;
    const watch = new ResizeObserver(() => {
      const now = list.current?.clientWidth || 0;
      const same = now === width;
      width = now;
      if (!now) return;
      if (!same) fit();
      update.current(box, true);
    });
    watch.observe(list.current);
    watch.observe(box);
    return () => {
      box.removeEventListener('scroll', scrolled);
      watch.disconnect();
    };
  }, [on, scroller, kind]);
  // Mit anderen Zeilen gehören die gemessenen Höhen nicht mehr zu ihren Blöcken
  useLayoutEffect(() => measured.current.clear(), [total]);
  // Andere Zeilen (gefiltert, sortiert, entfernt) oder andere Höhe: Fenster neu bestimmen, noch vor dem Zeichnen
  useLayoutEffect(() => {
    if (on) update.current(list.current?.closest(scroller), true);
  }, [on, scroller, total, rowHeight]);

  // Zeile i ins Dokument holen, damit sie den Fokus bekommen kann (Pfeiltasten, Pos1, Ende)
  const reveal = useCallback((i) => {
    const row = () => list.current?.querySelector(`[data-row="${i}"]`);
    if (!row() && live.current.on) {
      remember();
      const block = blockOf(i);
      flushSync(() => setShown({ from: Math.max(0, block - 2), to: Math.min(blocksOf(live.current.total), block + 3) }));
    }
    return row();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- remember liest nur Ablagen

  if (!on) return { list, reveal, long: '', style: undefined, pieces: [{ from: 0, to: total }] };
  // Wird die Liste kürzer, kann das alte Fenster hinter ihrem Ende liegen
  const count = blocksOf(total);
  const within = shown.from < count ? { from: shown.from, to: Math.min(shown.to, count) } : { from: Math.max(0, count - 4), to: count };
  const held = [focused, hold === null ? -1 : blockOf(hold), first ? 0 : -1];
  return { list, reveal, long: ' long', style: { '--row-h': `${rowHeight - space}px` }, pieces: piecesOf(within, { total, rowHeight, measured: measured.current, held, space }) };
}

// Stücke aus useRowWindow zeichnen: draw(i) liefert die Zeile, Lücken sind leere Einträge
export function drawPieces(pieces, draw, Tag = 'li') {
  const out = [];
  for (const piece of pieces) {
    if (piece.height !== undefined) out.push(<Tag key={`gap-${piece.gap}`} data-gap="" aria-hidden="true" style={{ ...gap, height: piece.height }} />);
    else for (let i = piece.from; i < piece.to; i++) out.push(draw(i));
  }
  return out;
}
