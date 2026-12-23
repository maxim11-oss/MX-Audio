// Welche Zeilen einer langen Liste im Dokument stehen, als reine Rechnung (der Haken an React steckt in useRowWindow.js).
// Die Liste ist in Blöcke zu BLOCK Zeilen geteilt. Gezeichnet werden die Blöcke im und um das Bild, der Rest ist je eine
// leere Lücke mit der Höhe der fehlenden Zeilen: So stimmt die Bildlaufleiste, und jede Stelle ist sofort erreichbar.
export const BLOCK = 10;
// Erst ab so vielen Zeilen lohnt das Fenster, kürzere Listen stehen ganz da
export const WINDOW_FROM = 60;
// So viele Zeilen stehen im ersten Zeichnen, bevor die Stelle der Liste bekannt ist. Mehr als auf ein Handy passen, aber
// nicht mehr als nötig: Sie entstehen alle, bevor die Seite aufgeht. Reichen sie nicht bis zum Rand, kommt der Rest sofort.
export const FIRST_ROWS = 20;
// Erst danach folgt der Vorlauf unter dem Bild (AHEAD): Dann ist die Seite schon hereingekommen
export const AHEAD_AFTER_MS = 300;
// Vorlauf über und unter dem Bild, und ab wann ein Block wieder geht. Der Abstand dazwischen verhindert, dass beim Hin und
// Her an einer Grenze immer dieselben Zeilen entstehen und verschwinden.
export const AHEAD = 1200;
export const KEEP = 1900;

export const blocksOf = (total, size = BLOCK) => Math.ceil(total / size);
export const blockOf = (row, size = BLOCK) => Math.floor(row / size);
const rowsIn = (block, total, size) => Math.min(size, total - block * size);
// Höhe eines Blocks: gemessen, sonst Zeilenzahl mal Zeilenhöhe
export const blockHeight = (block, total, rowHeight, measured, size = BLOCK) => measured?.get(block) ?? rowsIn(block, total, size) * rowHeight;

// Blöcke, die den Bereich [top, bottom) berühren (Pixel ab Listenanfang), als { from, to } (to zählt nicht mit).
// Liegt der Bereich ganz außerhalb, der nächste Block am Rand.
export function blocksBetween(top, bottom, total, rowHeight, measured, size = BLOCK) {
  const count = blocksOf(total, size);
  let y = 0;
  let from = -1;
  let to = 0;
  for (let b = 0; b < count; b++) {
    const end = y + blockHeight(b, total, rowHeight, measured, size);
    if (from === -1 && end > top) from = b;
    if (y < bottom) to = b + 1;
    else break;
    y = end;
  }
  if (from === -1) from = Math.max(0, count - 1);
  return { from, to: Math.max(to, Math.min(count, from + 1)) };
}

// Nächster Stand zu shown ({ from, to }) für das Bild [top, bottom). Liefert dasselbe Objekt, wenn nichts zu tun ist.
// urgent: Im Bild selbst fehlt etwas (gesprungen), das muss noch vor dem nächsten Bild gezeichnet sein.
export function planWindow(shown, { top, bottom, total, rowHeight, measured, size = BLOCK }) {
  const between = (a, b) => blocksBetween(a, b, total, rowHeight, measured, size);
  const need = between(top - AHEAD, bottom + AHEAD);
  const keep = between(top - KEEP, bottom + KEEP);
  const seen = between(top, bottom);
  const touches = shown.from <= need.to && shown.to >= need.from;
  const from = touches ? Math.min(need.from, Math.max(shown.from, keep.from)) : need.from;
  const to = touches ? Math.max(need.to, Math.min(shown.to, keep.to)) : need.to;
  const urgent = seen.from < shown.from || seen.to > shown.to;
  return { next: from === shown.from && to === shown.to ? shown : { from, to }, urgent };
}

// Die Liste als Folge von Stücken: { gap, height } oder { from, to } (Zeilen). held: Blöcke, die immer stehen bleiben (die
// Zeile mit dem Tastaturfokus, die gezogene Zeile), auch wenn sie weit weg sind. space: Abstand, den die Liste selbst
// zwischen ihren Einträgen lässt (gap); er steht nach jeder Lücke noch einmal und wird darum abgezogen.
export function piecesOf(shown, { total, rowHeight, measured, held = [], space = 0, size = BLOCK }) {
  const count = blocksOf(total, size);
  const out = [];
  for (let b = 0; b < count; b++) {
    const last = out.at(-1);
    if ((b >= shown.from && b < shown.to) || held.includes(b)) {
      const to = Math.min(total, (b + 1) * size);
      if (last && last.to === b * size) last.to = to;
      else out.push({ from: b * size, to });
    } else {
      const height = blockHeight(b, total, rowHeight, measured, size);
      if (last && last.height !== undefined) last.height += height;
      else out.push({ gap: b, height });
    }
  }
  if (space) for (const piece of out) if (piece.height !== undefined) piece.height = Math.max(0, piece.height - space);
  return out;
}

// ── Raster ──────────────────────────────────────────────────────────────────
// Dieselbe Rechnung, eine „Zeile“ ist dann eine Reihe Kacheln. Vor den Kacheln stehen lead andere (Angeheftetes); was
// deren letzte Reihe auffüllt (head Kacheln), gehört zu keinem Block und steht immer da. So beginnt jeder Block am
// linken Rand, und eine Lücke über die volle Breite schiebt keine Kachel in eine andere Spalte.
export const GRID_BLOCK = 3;

export function gridRows({ total, cols, lead = 0 }) {
  const head = Math.min(total, (cols - (lead % cols)) % cols);
  return { head, rows: Math.ceil((total - head) / cols) };
}
// Reihe einer Kachel, -1 für die Kacheln neben dem Angehefteten
export const gridRowOf = (i, { head, cols }) => (i < head ? -1 : Math.floor((i - head) / cols));
// Stücke aus piecesOf (in Reihen) in Kacheln umrechnen
export function cellPieces(pieces, { total, cols, head }) {
  const cells = pieces.map((piece) => (piece.height !== undefined ? piece : { from: head + piece.from * cols, to: Math.min(total, head + piece.to * cols) }));
  return head ? [{ from: 0, to: head }, ...cells] : cells;
}
