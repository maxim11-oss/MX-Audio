// Rechnung hinter dem Farbfeld (Farbfeld.jsx), ohne Browser und deshalb in test/farbpunkte.test.js geprüft.
// Eingabe sind die wenigen Farbpunkte des verkleinerten Covers als RGBA.
import { fromLch, oklab } from '../coverColor.js';

const linear = (v) => (v <= 10.31475 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const gamma = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
// Leuchtdichte nach WCAG, 0 (schwarz) bis 1 (weiß)
export const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

// Heller darf kein Punkt sein: Weiß steht darauf mit 5,8:1, und mit der Stärke des Lichts (licht.css) auch das helle Grau
// der Zweitschrift noch mit 4,5:1. Die Grenze gilt für die gemessene Leuchtdichte, nicht für die Helligkeit in OKLab:
// Grelles Grün und Gelb wirken bei gleicher Zahl deutlich heller als Blau.
export const LIMIT = 0.13;

// Punkte des Covers → Punkte des Lichts: Farbton und Buntheit bleiben die des Punkts, die Helligkeit kommt von der
// Coverfarbe (base, [r, g, b]) und schwankt nur wenig mit dem Cover. So entsteht Tiefe, aber kein heller Fleck.
export function lightPoints(data, base) {
  const [baseL] = oklab(...base);
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i + 3 < data.length; i += 4) {
    const [L, a, b] = oklab(data[i], data[i + 1], data[i + 2]);
    let rgb = fromLch(baseL * (0.74 + 0.34 * L), Math.min(0.15, Math.hypot(a, b) * 1.1), (Math.atan2(b, a) * 180) / Math.PI);
    const y = luminance(rgb);
    if (y > LIMIT) rgb = rgb.map((v) => gamma((linear(v) * LIMIT) / y));
    out.set([...rgb, 255], i);
  }
  return out;
}

// Großer Player am PC: Dort treibt das Cover selbst als Hintergrund, kräftig gesättigt und auf 56 % abgedunkelt
// (player-wide.css, .np-flow-spot). Für helle Cover ist das zu wenig. Ergebnis: Deckkraft eines schwarzen Schleiers darüber,
// 0 bei dunklen Covern, die ihn nicht brauchen.
const SATURATE = 3.6;
const BRIGHTNESS = 0.56;
const BEHIND_TEXT = 0.053;
export function veil(data) {
  let top = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const rgb = [data[i], data[i + 1], data[i + 2]];
    const grey = 0.213 * rgb[0] + 0.715 * rgb[1] + 0.072 * rgb[2];
    top = Math.max(top, luminance(rgb.map((v) => Math.min(255, Math.max(0, grey + SATURATE * (v - grey))) * BRIGHTNESS)));
  }
  // Der Schleier mischt in Bildschirmwerten, die Leuchtdichte wächst etwa mit der Potenz 2,2
  return top <= BEHIND_TEXT ? 0 : Math.round((1 - (BEHIND_TEXT / top) ** (1 / 2.2)) * 100) / 100;
}
