// Reine Rechnung für das Netz der Mitwirkenden in dna.jsx (Plätze, Linien, Helix, Reihenfolge des Einblendens). Ohne
// React, damit sie sich testen lässt (test/dnaLayout.test.js).

// ── Netz der Mitwirkenden ──
// Waagerecht wischbare Fläche mit Kreisen wie auf einer Karte und feinen Linien von der Mitte zu jedem Kreis. Die
// Plätze ergeben sich nur aus Reihenfolge und Schlüssel (nichts springt): Spalten im Wechsel aus zwei Kreisen
// (oben und unten) und einem in der Mitte, jeder Kreis leicht verschoben. Die Spaltenbreite folgt dem breitesten
// Kreis und dem Namensfeld, darum überlappt nichts.
export const NET_LABEL = 124;
// Die Mitte bekommt ein breiteres Namensfeld: „Hauptkünstler + 1 Rolle“ brach sonst in drei Zeilen um. Die Nachbarspalten
// haben neben ihren Kreisen genug Rand dafür, und ihre Namen stehen höher oder tiefer.
export const NET_LABEL_HUB = 164;
export const NET_GAP = 4;
export const NET_LANES = { top: 80, mid: 190, bottom: 300 };
// Höhe: unterster Kreis (bis 108 px, 12 px versetzt) plus Name und drei Zeilen Text darunter. Reicht der Platz nicht,
// läuft der Text unten in den Innenabstand der Fläche (dna.css), statt abgeschnitten zu werden.
export const NET_HEIGHT = 470;
// Rand um das Netz, damit Ring und Schein der Mitte nicht abgeschnitten werden
export const NET_PAD = 48;
// Höhe unter einem Kreis für Name und zwei Zeilen
export const NET_TEXT = 72;
export const hashOf = (text) => {
  let h = 5381;
  for (const c of String(text)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h;
};
// Größe eines Kreises, der keine Besonderheit hat: 80 bis 92 px, aus dem Schlüssel
export const plainSize = (key) => 80 + (hashOf(key) % 13);

export function layoutNet(nodes) {
  const [hub, ...rest] = nodes;
  // Die Hauptperson steht in der Mitte des ersten Bildschirms: bei genug Mitwirkenden links eine Spalte mit zwei Kreisen,
  // rechts davon der Rest im Wechsel aus zwei Kreisen und einem
  const columns = [];
  let i = 0;
  if (rest.length >= 4) {
    columns.push({ lanes: ['top', 'bottom'], group: rest.slice(0, 2) });
    i = 2;
  }
  columns.push({ lanes: ['mid'], group: [hub] });
  for (let c = 0; i < rest.length; c++) {
    const lanes = c % 2 === 0 ? ['top', 'bottom'] : ['mid'];
    columns.push({ lanes, group: rest.slice(i, i + lanes.length) });
    i += lanes.length;
  }
  const spots = [];
  let x = NET_PAD;
  for (const { lanes, group } of columns) {
    const width = Math.max(NET_LABEL, ...group.map((node) => node.size)) + NET_GAP;
    group.forEach((node, k) => {
      const h = hashOf(node.key);
      spots.push({ node, x: x + width / 2 + ((h % 11) - 5), y: NET_LANES[lanes[k]] + (((h >>> 5) % 25) - 12) });
    });
    x += width;
  }
  // Der erste Eintrag bleibt die Mitte
  spots.sort((p, q) => (p.node === hub ? -1 : q.node === hub ? 1 : 0));
  // Nur die Mitte allein: keine leere Fläche darüber und darunter, das Netz schrumpft auf den einen Kreis
  if (spots.length === 1) {
    const only = spots[0];
    only.y = NET_PAD + only.node.size / 2;
    return { spots, width: x + NET_PAD, height: NET_PAD + only.node.size + NET_TEXT + NET_PAD / 2 };
  }
  return { spots, width: x + NET_PAD, height: NET_HEIGHT };
}

// Linie von der Mitte bis an den Rand der Kreise (nicht durch sie hindurch)
export function edge(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const a = from.node.size / 2 + 3;
  const b = to.node.size / 2 + 3;
  return { x1: from.x + (dx / len) * a, y1: from.y + (dy / len) * a, x2: to.x - (dx / len) * b, y2: to.y - (dy / len) * b };
}


// Doppelhelix als Rückgrat des Netzes, räumlich: Zwei Stränge umeinander; wo cos(θ) > 0 liegt Strang A vorne (hell,
// dick), sonst Strang B. Querstreben (Basenpaare) im Wechsel in den drei Gruppenfarben. Die Helix ist eine Welle
// länger als die Fläche und gleitet in dna.css um genau eine Welle nach links: nahtlos endlos.
// Eine Welle = 12 Basenpaare (alle 20 px), durch 3 teilbar: Die Farbfolge passt beim Neustart der Schleife nahtlos
export const HELIX_WAVE = 240;
export const HELIX_AMP = 54;
export const HELIX_STEP = 4;
export function helix(width) {
  // Auf Höhe der mittleren Kreisreihe, damit die Stränge zwischen den Kreisen hindurchlaufen
  const mid = NET_LANES.mid;
  const total = width + HELIX_WAVE;
  const at = (x) => (x / HELIX_WAVE) * 2 * Math.PI;
  const y = (x, sign) => (mid + sign * HELIX_AMP * Math.sin(at(x))).toFixed(1);
  let front = '';
  let back = '';
  for (let x = 0; x < total; x += HELIX_STEP) {
    const aFront = Math.cos(at(x + HELIX_STEP / 2)) > 0;
    const segA = `M${x},${y(x, 1)}L${x + HELIX_STEP},${y(x + HELIX_STEP, 1)}`;
    const segB = `M${x},${y(x, -1)}L${x + HELIX_STEP},${y(x + HELIX_STEP, -1)}`;
    if (aFront) {
      front += segA;
      back += segB;
    } else {
      front += segB;
      back += segA;
    }
  }
  const rungs = ['', '', ''];
  for (let x = 10, n = 0; x < total; x += 20, n++) {
    if (Math.abs(Math.sin(at(x))) < 0.25) continue;
    rungs[n % 3] += `M${x},${y(x, 1)}V${y(x, -1)}`;
  }
  return { front, back, rungs };
}

// Signal von der Mitte zu einem Kreis: jeder Kreis bekommt seinen eigenen Takt aus dem Schlüssel, damit nicht alle
// Lichtpunkte gleichzeitig loslaufen
export const pulseOf = (key) => ({ duration: 2.6 + (hashOf(key) % 17) / 10, delay: (hashOf(`${key}*`) % 30) / 10 });

// Reihenfolge beim Öffnen: Das Netz wächst wie eine Welle von der Mitte nach außen. spot: { node, x, y } eines Kreises,
// hub: die Mitte, index: Platz in der Liste (0 = Mitte). Rückgabe: Verzögerung in ms. Ab 900 px Abstand ist Schluss
// (Kreise weit rechts liegen am Anfang außerhalb des Bildes), darum ist alles nach spätestens 1,1 s da.
export const REVEAL_START = 150;
export const REVEAL_SPAN = 950;
export const REVEAL_REACH = 900;
export function revealDelay(spot, hub, index) {
  if (index === 0) return 0;
  const distance = Math.hypot(spot.x - hub.x, spot.y - hub.y);
  return REVEAL_START + (Math.min(distance, REVEAL_REACH) / REVEAL_REACH) * REVEAL_SPAN;
}

// Welche Kreise eine eigene Linie von der Mitte bekommen. Ziehen alle eine Linie, laufen die zu weit entfernten
// Kreisen als dickes Bündel waagerecht durch die Mitte, quer über Namen und Kreise dazwischen (am Handy mit 20
// Mitwirkenden ein einziger Strich-Wust). Kreise ohne Linie hängen nur an der Helix. spot: { node, x, y }, hub: die
// Mitte (gleiche Form), index: Platz in der Liste (1 = erster nach der Mitte), count: Zahl der Kreise ohne die Mitte.
// Rückgabe: true = Linie und Lichtpunkt.
// Nach Abstand: Kreise rund um die Mitte (bis WIRE_REACH, etwa eine Spalte links und rechts) bekommen eine Linie,
// weiter entfernte nicht. Bei wenigen Mitwirkenden behält jeder seine Linie, sonst wirkt das Netz leer.
export const WIRE_REACH = 300;
export const WIRE_ALL = 5;
export function isWired(spot, hub, index, count) {
  if (count <= WIRE_ALL) return true;
  return Math.hypot(spot.x - hub.x, spot.y - hub.y) <= WIRE_REACH;
}


// Geschwungene Kurve von Rand zu Rand
export function curve({ x1, y1, x2, y2 }) {
  const dx = (x2 - x1) / 2;
  return `M${x1.toFixed(1)},${y1.toFixed(1)}C${(x1 + dx).toFixed(1)},${y1.toFixed(1)} ${(x2 - dx).toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
}

