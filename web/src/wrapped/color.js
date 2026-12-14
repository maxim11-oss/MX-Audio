import { coverColors } from '../coverColor.js';

// Farben des Rückblicks: Der Grund ist fast schwarz, alles Bunte kommt aus den Covern und Fotos selbst. Feste Farbwelten
// hat Maxim nach drei Runden abgelehnt (14.12.2026).
export const INK = '#f3f1ee';
export const SOFT = 'rgba(243,241,238,.68)';
export const FAINT = 'rgba(243,241,238,.2)';
export const BLACK = { r: 13, g: 13, b: 14 };

export const rgba = ({ r, g, b }, a = 1) => `rgba(${r},${g},${b},${a})`;

function hslToRgb(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return { r: f(0), g: f(8), b: f(4) };
}

const PLAIN = { deep: BLACK, mid: { r: 34, g: 34, b: 37 }, accent: INK, tone: 0, light: 0.5, vivid: 0 };
const known = new WeakMap();
// deep: Grund fast schwarz im Ton des Bildes · mid: kräftiger Grund (weiße Schrift bleibt lesbar) · accent: helle Fassung
// Grau bleibt grau. Ohne Bild oder mit gesperrter Leinwand neutral.
export function tintOf(image) {
  if (!image) return PLAIN;
  if (known.has(image)) return known.get(image);
  let tint = PLAIN;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 36;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 36, 36);
    const { data } = ctx.getImageData(0, 0, 36, 36);
    const c = coverColors(data);
    let sum = 0;
    let vivid = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
      vivid += (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])) / 255 / (data.length / 4);
    }
    const light = sum / (data.length / 4) / 255;
    if (c) tint = { deep: hslToRgb(c.hue, 0.42 * c.tone, 0.075), mid: hslToRgb(c.hue, 0.52 * c.tone, 0.15 + 0.08 * c.tone), accent: c.tone < 0.15 ? INK : c.accent, tone: c.tone, light, vivid };
  } catch {
    // gesperrte Leinwand: neutral
  }
  known.set(image, tint);
  return tint;
}

// Nur die Farben eines Bildes, weich ineinander: Mit einem detailreichen Cover gefüllt wäre eine Zahl nicht zu lesen.
// Verkleinern und wieder vergrößern ist billiger als ein Weichzeichner und geht überall. Dunkles wird angehoben
const soft = new WeakMap();
export function softOf(image) {
  if (!image) return null;
  if (soft.has(image)) return soft.get(image);
  const w = image.naturalWidth || image.width;
  const h = image.naturalHeight || image.height;
  let from = image;
  let box = [w * 0.06, h * 0.06, w * 0.88, h * 0.88];
  for (const size of [128, 48, 22, 64, 176]) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(from, ...box, 0, 0, size, size);
    from = canvas;
    box = [0, 0, size, size];
  }
  const { accent, light } = tintOf(image);
  const ctx = from.getContext('2d');
  // Beim Mitteln wird alles etwas grau, die Sättigung kommt so zurück; echtes Grau bleibt grau
  ctx.globalCompositeOperation = 'saturation';
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = 'hsl(0 85% 50%)';
  ctx.fillRect(0, 0, 176, 176);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = Math.max(0.06, Math.min(0.6, 0.84 - light * 1.2));
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 176, 176);
  soft.set(image, from);
  return from;
}

// Weicher Auslauf in eine Farbe. Zwei Farbpunkte ergeben eine sichtbare Kante am Anfang und am Ende; mit einer
// S-Kurve über viele Punkte sieht man nicht, wo das Foto aufhört
// end: bis dort deckend weiter, in einem Zug. Zwei Flächen aneinander ergaben auf halben Pixeln eine feine Linie
export function melt(ctx, color, y0, y1, width, max = 1, end = Math.max(y0, y1)) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (let i = 0; i <= 12; i++) {
    const v = i / 12;
    g.addColorStop(v, rgba(color, max * v * v * v * (v * (v * 6 - 15) + 10)));
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, Math.min(y0, y1), width, end - Math.min(y0, y1));
}
