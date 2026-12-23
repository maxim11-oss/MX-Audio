// Fenster für lange Listen (Titelliste, Warteschlange am PC): Im Dokument stehen nur die Zeilen im und um das Bild
// (rowWindow.js). Vorher wuchs die Liste beim Scrollen, bis Tausende Zeilen mit Cover dastanden, und wer aus einem Album
// zurückkam, landete oben, weil die Liste wieder klein begann.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import './list-window.css';
import { AHEAD_AFTER_MS, BLOCK, blockOf, blocksOf, cellPieces, FIRST_ROWS, GRID_BLOCK, gridRowOf, gridRows, piecesOf, planWindow, WINDOW_FROM } from './rowWindow.js';

// Zuletzt gemessene Zeilenhöhe je Art der Liste: So stimmt die Höhe beim nächsten Öffnen schon im ersten Zeichnen, und
// die Seite findet beim Zurückgehen genau an ihre Stelle. knownGrid: dasselbe für die Form eines Rasters.
const known = new Map();
const knownGrid = new Map();
const START = { from: 0, to: blockOf(FIRST_ROWS) };

// Leere Lücke statt der fehlenden Zeilen. Die Werte stehen am Element, weil die Regeln der Zeilen (li) sonst mitgelten.
// transitionProperty: Bei „Bewegung reduzieren“ hat jedes Element einen Übergang von 0,01 ms. Die neue Höhe galt damit erst
// ein Bild später, und ein Sprung (Buchstabenleiste) maß noch die alte.
const gap = { display: 'block', gridColumn: '1 / -1', flex: 'none', minHeight: 0, margin: 0, padding: 0, border: 0, background: 'none', opacity: 1, contentVisibility: 'visible', pointerEvents: 'none', transitionProperty: 'none' };

// Oberkante am eigentlichen Platz. Nach Filtern und Sortieren gleiten Einträge noch dorthin (ListMotion.jsx), und
// getBoundingClientRect rechnet diese Verschiebung mit: Die Zeilenhöhe kam so zu klein oder sogar negativ heraus.
function topOf(node) {
  const { transform } = getComputedStyle(node);
  return node.getBoundingClientRect().top - (transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42);
}

// Abstand von einer Zeile zur nächsten. content-visibility liefert außerhalb des Bildes nur eine Schätzung, darum werden
// die zwei Zeilen dafür kurz ganz gezeichnet.
function measureRow(own) {
  const at = own.findIndex((row, i) => own[i + 1] && [row, own[i + 1]].every((one) => !('gap' in one.dataset) && !one.classList.contains('missing')));
  if (at === -1) return 0;
  const pair = [own[at], own[at + 1]];
  pair.forEach((row) => (row.style.contentVisibility = 'visible'));
  const height = topOf(pair[1]) - topOf(pair[0]);
  pair.forEach((row) => (row.style.contentVisibility = ''));
  return height;
}

// Raster: Höhe einer Reihe samt Abstand, aus der ersten Reihe, deren Nachfolgerin auch dasteht. Kacheln im Fenster haben
// kein content-visibility (list-window.css), ihre Höhe stimmt also immer.
function measureCells(own, { head, cols }) {
  const at = new Map(own.filter((cell) => 'row' in cell.dataset).map((cell) => [Number(cell.dataset.row), cell]));
  for (const [i, cell] of at) {
    if (i < head || (i - head) % cols) continue;
    const below = at.get(i + cols);
    if (below) return topOf(below) - topOf(cell);
  }
  return 0;
}
const columnsOf = (node) => {
  const style = getComputedStyle(node);
  return style.display === 'grid' ? Math.max(1, style.gridTemplateColumns.split(' ').filter((track) => parseFloat(track) > 0).length) : 1;
};

// total: Zahl der Zeilen; kind: Art der Liste (für die gemerkte Zeilenhöhe); scroller: Selektor der Fläche, die scrollt;
// off: alles zeichnen; hold: Zeile, die stehen bleiben muss (wird gezogen), oder null; rowOf: Stelle einer Zeile (li) in
// der Liste, wenn sie nicht in data-row steht. Einträge ohne data-row oder data-q (Angeheftetes davor) zählen nicht mit.
// first: Der Anfang bleibt immer stehen (Regeln für die erste Zeile nach dem Angehefteten).
// grid: Die Liste ist ein Raster. Spalten und Kacheln davor (Angeheftetes) liest der Haken aus dem Dokument.
const isRow = ({ dataset }) => 'row' in dataset || 'q' in dataset || 'gap' in dataset;
const rowNumber = (row) => Number(row.dataset.row);
// Ergebnis: list (Ref für die Liste), long und style (Klasse und Zeilenhöhe für die Liste, wenn das Fenster gilt), pieces (drawPieces), reveal
export function useRowWindow({ total, kind, scroller, off = false, hold = null, rowOf = rowNumber, first = false, grid = false }) {
  const size = grid ? GRID_BLOCK : BLOCK;
  const list = useRef(null);
  const [everything, setEverything] = useState(false); // keine scrollende Fläche gefunden
  const on = !off && !everything && total > WINDOW_FROM;
  const [shown, setShown] = useState(START);
  const [focused, setFocused] = useState(-1);
  const [rowHeight, setRowHeight] = useState(() => known.get(kind) || 60);
  const [space, setSpace] = useState(0);
  const [form, setForm] = useState(() => knownGrid.get(kind) || { cols: 3, lead: 0 });
  const cells = grid ? { total, ...form, ...gridRows({ total, ...form }) } : null;
  const rows = grid ? cells.rows : total; // so viele Zeilen oder Reihen rechnet das Fenster
  const measured = useRef(new Map());
  // Mit anderen Zeilen gehören die gemessenen Höhen nicht mehr zu ihren Blöcken. Bei neuer Zeilenhöhe (Liste ↔ Raster)
  // stammen sie teils noch von Zeilen, die der Browser mit der alten geschätzt hat. Schon hier, nicht erst in einem
  // Effekt: Die Lücken unten rechnen in diesem Durchgang damit.
  const basis = [total, rowHeight, grid, form.cols, form.lead].join();
  const measuredFor = useRef(basis);
  if (measuredFor.current !== basis) {
    measuredFor.current = basis;
    measured.current.clear();
  }
  const live = useRef(null);
  live.current = { on, rows, shown, rowHeight, kind, cells, size, rowOf: grid ? (row) => gridRowOf(rowNumber(row), cells) : rowOf };
  const own = () => [...list.current.children].filter(isRow);
  // Im Raster zählt für Stellen und Höhen nur die erste Kachel jeder Reihe
  const isStart = (node) => {
    const now = live.current.cells;
    return isRow(node) && (!now || 'gap' in node.dataset || (rowNumber(node) >= now.head && (rowNumber(node) - now.head) % now.cols === 0));
  };

  // Höhe der stehenden Blöcke festhalten, bevor sie verschwinden: Ihre Lücke ist dann auf den Pixel gleich hoch
  const remember = () => {
    const starts = [];
    const { size: step } = live.current;
    for (const row of own().filter(isStart)) {
      const at = row.dataset.gap === undefined ? live.current.rowOf(row) : -1;
      if (at === -1 || at % step === 0) starts.push([at === -1 ? -1 : at / step, row.offsetTop]);
    }
    for (let i = 0; i < starts.length - 1; i++) if (starts[i][0] !== -1) measured.current.set(starts[i][0], starts[i + 1][1] - starts[i][1]);
  };
  // Liste gerade aufgegangen: nur ergänzen, was im Bild fehlt. Der Vorlauf wartet, bis die Seite steht (AHEAD_AFTER_MS)
  const opening = useRef(true);
  const update = useRef(null);
  update.current = (box, now = false) => {
    const node = list.current;
    if (!node || !box?.clientHeight || !node.getClientRects().length) return;
    const state = live.current;
    const start = [...node.children].find(isStart);
    if (!start) return;
    const top = box.getBoundingClientRect().top - topOf(start);
    const { next, urgent } = planWindow(state.shown, { top, bottom: top + box.clientHeight, total: state.rows, rowHeight: state.rowHeight, measured: measured.current, size: state.size });
    if (next === state.shown || (opening.current && !urgent)) return;
    remember();
    // Die Zeile mit dem Fokus bleibt: Sonst fiele er auf die Seite, und Pfeiltasten und offene Menüs wären weg
    const row = node.contains(document.activeElement) ? own().find((item) => item.contains(document.activeElement)) : null;
    const at = row ? state.rowOf(row) : -1;
    const apply = () => {
      setShown(next);
      setFocused(at >= 0 ? blockOf(at, state.size) : -1);
    };
    if (urgent && !now) flushSync(apply);
    else apply();
  };

  // Andere Spaltenzahl oder andere Zahl von Kacheln davor (angeheftet, gelöst): Die Reihen beginnen woanders
  const reshape = useRef(null);
  reshape.current = () => {
    const { cells: now } = live.current;
    if (!now || !list.current?.clientWidth) return false;
    const next = { cols: columnsOf(list.current), lead: [...list.current.children].findIndex(isRow) };
    if (next.lead === -1 || (next.cols === now.cols && next.lead === now.lead)) return false;
    knownGrid.set(live.current.kind, next);
    setForm(next);
    return true;
  };
  useLayoutEffect(() => {
    if (on && grid) reshape.current();
  });
  useLayoutEffect(() => {
    if (!on) return undefined;
    if (!list.current) return undefined;
    const box = list.current.closest(scroller);
    if (!box) {
      setEverything(true);
      return undefined;
    }
    const fit = () => {
      if (reshape.current()) return; // erst neu verteilen, danach läuft dieser Effekt noch einmal
      const now = live.current.cells;
      const height = !list.current ? 0 : now ? measureCells(own(), now) : measureRow(own());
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
  }, [on, scroller, kind, grid, cells?.cols, cells?.head]);
  // Andere Zeilen (gefiltert, sortiert, entfernt) oder andere Höhe: Fenster neu bestimmen, noch vor dem Zeichnen
  useLayoutEffect(() => {
    if (on) update.current(list.current?.closest(scroller), true);
  }, [on, scroller, total, rowHeight, grid, cells?.cols, cells?.head]);

  useLayoutEffect(() => {
    if (!on) return undefined;
    const timer = setTimeout(() => {
      opening.current = false;
      update.current(list.current?.closest(scroller));
    }, AHEAD_AFTER_MS);
    return () => {
      clearTimeout(timer);
      opening.current = true;
    };
  }, [on, scroller]);

  // Zeile i ins Dokument holen, damit sie den Fokus bekommen kann (Pfeiltasten, Pos1, Ende)
  const reveal = useCallback((i) => {
    const row = () => list.current?.querySelector(`[data-row="${i}"]`);
    if (!row() && live.current.on) {
      remember();
      const { cells: now, rows: all, size: step } = live.current;
      const block = blockOf(now ? Math.max(0, gridRowOf(i, now)) : i, step);
      flushSync(() => setShown({ from: Math.max(0, block - 2), to: Math.min(blocksOf(all, step), block + 3) }));
    }
    return row();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- remember liest nur Ablagen

  if (!on) return { list, reveal, long: '', style: undefined, pieces: [{ from: 0, to: total }] };
  // Wird die Liste kürzer, kann das alte Fenster hinter ihrem Ende liegen
  const count = blocksOf(rows, size);
  const within = shown.from < count ? { from: shown.from, to: Math.min(shown.to, count) } : { from: Math.max(0, count - 4), to: count };
  const held = [focused, hold === null ? -1 : blockOf(hold, size), first ? 0 : -1];
  const pieces = piecesOf(within, { total: rows, rowHeight, measured: measured.current, held, space, size });
  if (grid) return { list, reveal, long: ' long cells', style: undefined, pieces: cellPieces(pieces, cells) };
  return { list, reveal, long: ' long', style: { '--row-h': `${rowHeight - space}px` }, pieces };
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
