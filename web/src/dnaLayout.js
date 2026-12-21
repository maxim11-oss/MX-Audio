// Reine Rechnung für das Netz der Mitwirkenden (dna/Net.jsx): Plätze, Helix, Größen, Reihenfolge des Einblendens. Ohne
// React, damit sie sich testen lässt (test/dnaLayout.test.js).

// ── Netz ──
// Die Doppelhelix ist das Rückgrat, waagerecht durch die Mitte. Die Hauptperson sitzt genau in der Mitte, alle anderen
// hängen abwechselnd rechts, links, oben und unten mit einem kurzen Ast am Strang. So führt zu jedem Kreis ein Weg
// (Mitte, Strang, Ast), ohne dass Linien über Namen oder andere Kreise laufen. Namen stehen immer außen: oben über dem
// Kreis, unten darunter. Die Plätze ergeben sich nur aus der Reihenfolge: Wichtige zuerst nah an der Mitte, und wer
// nachkommt, hängt sich außen an, nichts springt.
export const NET_PITCH = 120; // Abstand der Spalten; die Namensfelder sind etwas schmaler (labelWidth)
export const NET_PITCH_MAX = 172; // so weit wird gedehnt, wenn die Fläche breiter ist als nötig
export const NET_MID = 200; // Höhe der Helix; Namen stehen im Innenabstand der Fläche (dna/net.css)
export const NET_HEIGHT = NET_MID * 2;
export const NET_LANE = 126; // Abstand der Kreise von der Helix
export const HUB_SIZE = 132;
export const labelWidth = (pitch) => pitch - 8;
// Plätze einer Runde: rechts oben, links unten, links oben, rechts unten (zwei Kreise stehen sich so schräg gegenüber)
const SLOTS = [
  [1, -1],
  [-1, 1],
  [-1, -1],
  [1, 1],
];

export const hashOf = (text) => {
  let h = 5381;
  for (const c of String(text)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h;
};

// Größe eines Kreises aus einer Zahl der Bibliothek (Titel einer Person): 68 px bei einem Titel, 96 px ab rund 60.
// Logarithmisch, weil 2 gegen 10 Titel mehr sagt als 42 gegen 50
export const sizeOf = (count, from = 68, to = 96) => Math.round(from + (to - from) * Math.min(1, Math.log2(Math.max(1, Number(count) || 1)) / 6));

// nodes: [{ key, size }], der erste ist die Mitte. view: Breite der Fläche in px (0 = unbekannt).
// Rückgabe: { spots: [{ node, x, y, col, side, lane }], width, height, pitch }; col 0 = Mitte, lane -1 = oben, 1 = unten
export function layoutNet(nodes, view = 0) {
  const [hub, ...rest] = nodes;
  if (!rest.length) return { spots: [{ node: hub, x: Math.max(view, NET_PITCH * 2) / 2, y: hub.size / 2 + 12, col: 0, side: 0, lane: 0 }], width: Math.max(view, NET_PITCH * 2), height: hub.size + 24, pitch: NET_PITCH };
  const cols = Math.ceil(rest.length / SLOTS.length);
  const span = cols * 2 + 1;
  const pitch = Math.min(NET_PITCH_MAX, Math.max(NET_PITCH, Math.floor(view / span)));
  const width = Math.max(view, span * pitch);
  const x0 = width / 2;
  const spots = [{ node: hub, x: x0, y: NET_MID, col: 0, side: 0, lane: 0 }];
  rest.forEach((node, i) => {
    const [side, lane] = SLOTS[i % SLOTS.length];
    const col = Math.floor(i / SLOTS.length) + 1;
    const h = hashOf(node.key);
    // Oben und unten gegenläufig versetzt, dazu ein kleiner fester Zufall: gewachsen statt Raster
    const wave = (col % 2 ? -10 : 10) * lane;
    spots.push({ node, col, side, lane, x: x0 + side * col * pitch + ((h % 9) - 4), y: NET_MID + lane * NET_LANE + wave + (((h >>> 5) % 9) - 4) });
  });
  return { spots, width, height: NET_HEIGHT, pitch };
}

// ── Helix ──
// Zwei Stränge, die sich genau zwischen den Spalten kreuzen: An jeder Spalte steht ein Strang ganz oben und einer ganz
// unten, dort setzen die Äste an. strand 1 ist an der Mitte unten, -1 oben.
export const HELIX_AMP = 30;
const helixY = (dx, pitch, strand, amp) => strand * amp * Math.cos((Math.PI * dx) / pitch);
// Höhe des Strangs, an dem ein Kreis hängt (relativ zur Helixachse)
export const strandAt = (dx, pitch, lane, amp = HELIX_AMP) => lane * Math.abs(helixY(dx, pitch, 1, amp));

const line = (from, to, step, y) => {
  let d = '';
  for (let x = from; x < to; x += step) d += `${d ? 'L' : 'M'}${x.toFixed(1)},${y(x).toFixed(1)}`;
  return `${d}L${to.toFixed(1)},${y(to).toFixed(1)}`;
};

// width: Breite der Zeichnung, x0: Stelle der Mitte, mid: Höhe der Achse. Rückgabe: Pfade für den vorderen und den
// hinteren Strang (sie tauschen an jeder Spalte) und die Querstreben (Basenpaare)
export function helix(width, x0, pitch, mid = NET_MID, amp = HELIX_AMP) {
  let front = '';
  let back = '';
  for (let k = Math.floor(-x0 / pitch); x0 + k * pitch < width; k++) {
    const from = Math.max(0, x0 + k * pitch);
    const to = Math.min(width, x0 + (k + 1) * pitch);
    if (to <= from) continue;
    const ahead = k % 2 === 0 ? 1 : -1;
    front += line(from, to, 5, (x) => mid + helixY(x - x0, pitch, ahead, amp));
    back += line(from, to, 5, (x) => mid + helixY(x - x0, pitch, -ahead, amp));
  }
  let rungs = '';
  const gap = pitch / 7;
  for (let n = Math.ceil(-x0 / gap); x0 + n * gap < width; n++) {
    const dx = n * gap;
    const y = Math.abs(helixY(dx, pitch, 1, amp));
    // Kurz vor der Kreuzung sind die Stränge zu nah für eine Strebe
    if (y > amp * 0.35) rungs += `M${(x0 + dx).toFixed(1)},${(mid - y + 3).toFixed(1)}V${(mid + y - 3).toFixed(1)}`;
  }
  return { front, back, rungs };
}

// Der Weg von der Mitte am Strang entlang bis zum Ast eines Kreises, für die Hervorhebung. Folgt genau einem Strang.
// Rückgabe: { d, left, width }, d in Koordinaten ab left
export function strandPath(hub, spot, pitch) {
  const start = hub.x + spot.side * (hub.node.size / 2 + 6);
  const strand = spot.lane * (spot.col % 2 ? -1 : 1);
  const left = Math.min(start, spot.x);
  const width = Math.abs(spot.x - start);
  return { left, width, d: line(0, width, 5, (x) => NET_MID + helixY(left + x - hub.x, pitch, strand, HELIX_AMP)) };
}

// Ast vom Strang bis kurz vor den Kreis. Rückgabe: Länge in px
export const stemLength = (spot, hub, pitch) => Math.max(8, Math.abs(spot.y - NET_MID) - spot.node.size / 2 - 5 - Math.abs(strandAt(spot.x - hub.x, pitch, spot.lane)));

// Reihenfolge beim Öffnen: Das Netz wächst wie eine Welle von der Mitte nach außen. Rückgabe: Verzögerung in ms. Ab
// REVEAL_REACH ist Schluss (weiter außen liegt am Anfang nichts im Bild), darum ist alles schnell da.
export const REVEAL_START = 120;
export const REVEAL_SPAN = 600;
export const REVEAL_REACH = 720;
export function revealDelay(spot, hub, index) {
  if (index === 0) return 0;
  const distance = Math.hypot(spot.x - hub.x, spot.y - hub.y);
  return Math.round(REVEAL_START + (Math.min(distance, REVEAL_REACH) / REVEAL_REACH) * REVEAL_SPAN);
}
