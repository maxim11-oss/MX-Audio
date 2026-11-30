// Welche Farbe hat ein Cover? Reine Rechnung auf Pixeln (getestet in test/coverColor.test.js), benutzt für jede Fläche, die
// sich nach einem Cover färbt: Kopf von Album, Playlist und Künstler, großer Player, Mini-Player, Songtext, Verlauf am PC.
//
// Bis 0.9.70 war es der gewichtete Mittelwert aller Pixel mit mindestens 35 % Sättigung: Aus Blau und Orange wurde ein
// Braun, das es im Cover nicht gibt, und Schwarz-Weiß wurde rot. Jetzt: ähnliche Pixel zu Farbgruppen sammeln und die
// nehmen, die man wirklich sieht. Grau bleibt grau. Gerechnet wird in OKLab, weil dort Abstände und Helligkeit dem
// entsprechen, was das Auge sieht.

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function oklab(r, g, b) {
  const lr = toLinear(r / 255);
  const lg = toLinear(g / 255);
  const lb = toLinear(b / 255);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function linearRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

// Helligkeit, Buntheit, Farbton (Grad) → [r, g, b] 0 bis 255. Was der Bildschirm nicht zeigen kann, verliert Buntheit statt
// Farbton.
export function fromLch(L, C, h) {
  const rad = (h * Math.PI) / 180;
  for (let c = C; ; c -= 0.004) {
    const rgb = linearRgb(L, Math.max(0, c) * Math.cos(rad), Math.max(0, c) * Math.sin(rad));
    if (c <= 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return rgb.map((v) => Math.round(255 * toGamma(Math.min(1, Math.max(0, v)))));
  }
}

// Als hsl(): live.jsx liest Farbton und Sättigung daraus
export function toHsl([r, g, b]) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  if (d > 0) {
    if (max === r / 255) h = ((g - b) / 255 / d) % 6;
    else if (max === g / 255) h = (b - r) / 255 / d + 2;
    else h = (r - g) / 255 / d + 4;
  }
  return { h: Math.round(h * 60 + 360) % 360, s: d === 0 ? 0 : Math.round((d / (1 - Math.abs(2 * l - 1))) * 100), l: Math.round(l * 1000) / 10 };
}
const css = ({ h, s, l }) => `hsl(${h} ${s}% ${l}%)`;

const GROUPS = 7;
const ROUNDS = 8;
// Ab dieser Buntheit nimmt das Auge eine Farbe wahr, darunter ist es Grau
const GREY = 0.016;
// Ab hier gehört eine Gruppe zu einer Farbfamilie
const COLORED = 0.0175;
// Darunter ist es reines Grau; dazwischen bleibt die zarte Tönung des Covers erhalten
const PLAIN = 0.007;
const apart = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

// Pixel (RGBA) → Farbgruppen { L, C, h, share }, größte zuerst
export function colorGroups(data) {
  const points = [];
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [L, u, v] = oklab(data[i], data[i + 1], data[i + 2]);
    // Im Dunkeln sieht das Auge kaum Farbe; rechnerisch wäre dort schon Bildrauschen bunt
    const seen = Math.min(1, L / 0.28);
    points.push([L, u * seen, v * seen]);
  }
  if (!points.length) return [];
  const far = (p, q) => (p[0] - q[0]) ** 2 + 2.2 * ((p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
  // Startpunkte so weit auseinander wie möglich; ohne Zufall, damit dasselbe Cover immer dieselbe Farbe hat
  const centers = [points[0]];
  const nearest = points.map((p) => far(p, centers[0]));
  while (centers.length < GROUPS) {
    let best = 0;
    for (let i = 1; i < points.length; i++) if (nearest[i] > nearest[best]) best = i;
    if (nearest[best] < 0.0008) break;
    centers.push(points[best]);
    points.forEach((p, i) => (nearest[i] = Math.min(nearest[i], far(p, points[best]))));
  }
  let sums = [];
  for (let round = 0; round < ROUNDS; round++) {
    sums = centers.map(() => [0, 0, 0, 0]);
    for (const p of points) {
      let at = 0;
      let d = Infinity;
      centers.forEach((c, i) => {
        const now = far(p, c);
        if (now < d) [d, at] = [now, i];
      });
      const sum = sums[at];
      for (let k = 0; k < 3; k++) sum[k] += p[k];
      sum[3] += 1;
    }
    sums.forEach((sum, i) => sum[3] && (centers[i] = [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]]));
  }
  return centers
    .map(([L, a, b], i) => ({ L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, share: sums[i][3] / points.length }))
    .filter((g) => g.share > 0)
    .sort((a, b) => b.share - a.share);
}

// Was das Cover prägt: { L, C, h, share }. Bunte Gruppen ähnlichen Farbtons zählen als eine Familie, mit ihrer gemeinsamen
// Fläche und ihrer durchschnittlichen Buntheit. Sonst gewänne ein winziger greller Fleck, der sich die Fläche blasser
// Nachbarn leiht. Viel Fläche zählt, Buntes mehr als Grau, reines Schwarz und Weiß wenig.
export function mainGroup(groups) {
  const isColored = (g) => g.C >= COLORED;
  let best = null;
  let top = -1;
  for (const g of groups) {
    const family = isColored(g) ? groups.filter((o) => isColored(o) && apart(o.h, g.h) < 26) : [g];
    const share = family.reduce((sum, o) => sum + o.share, 0);
    const mean = (value) => family.reduce((sum, o) => sum + value(o) * o.share, 0) / share;
    const u = mean((o) => o.C * Math.cos((o.h * Math.PI) / 180));
    const v = mean((o) => o.C * Math.sin((o.h * Math.PI) / 180));
    const one = { L: mean((o) => o.L), C: Math.hypot(u, v), h: ((Math.atan2(v, u) * 180) / Math.PI + 360) % 360, share };
    const vivid = Math.min(1, Math.max(0, one.C - GREY) / 0.09);
    // Dunkles mit Farbe (Nachtblau) prägt ein Cover, reines Schwarz und Weiß sind meist nur Hintergrund
    const edge = isColored(g) ? 1 : one.L < 0.24 ? 0.35 : one.L > 0.93 ? 0.4 : 1;
    const score = share ** 0.8 * (0.34 + 0.75 * vivid) * edge;
    if (score > top) [top, best] = [score, one];
  }
  return best;
}

// Alles, was die Oberfläche braucht:
//  color   Fläche: Farbe des Covers, so dunkel, dass weiße Schrift darauf lesbar ist (mindestens 4,5:1)
//  accent  dieselbe Farbe hell, für Zeichen und Balken auf Dunkel
//  hue, tone  Farbton (0 bis 359) und Anteil Farbe (0 grau, 1 farbig) für leicht getönte Flächen
export function coverColors(data) {
  const g = mainGroup(colorGroups(data));
  if (!g) return null;
  const grey = g.C < PLAIN;
  // Dunkles Gelb kippt ins Oliv; etwas Richtung Orange bleibt es warm wie im Cover
  const h = g.h > 82 && g.h < 122 ? g.h - 16 * Math.sin(((g.h - 82) / 40) * Math.PI) : g.h;
  const L = Math.min(0.5, Math.max(0.3, 0.16 + g.L * 0.48));
  // Abgedunkelt wirkt dieselbe Buntheit kräftiger: Ein heller Himmel soll kein Knallblau werden
  const C = grey ? 0 : Math.min(0.125, g.C * Math.min(1.05, Math.sqrt(L / g.L) * 1.02));
  const surface = toHsl(fromLch(L, C, h));
  const bright = toHsl(fromLch(0.8, g.C < GREY ? g.C : Math.min(0.15, Math.max(0.06, g.C * 1.1)), h));
  return { color: css(surface), accent: css(bright), hue: surface.h, tone: Math.round(Math.min(1, Math.max(0, (g.C - GREY * 0.5) / 0.05)) * 100) / 100 };
}
