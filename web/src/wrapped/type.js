// Plakatschrift des Rückblicks. Jede Zeile füllt die volle Breite: Die Breitenachse von Archivo (62 bis 125 %) gleicht
// aus, wie lang ein Name ist. „LX“ wird breit, „BigXthaPlug“ schmal und hoch, beide stehen auf denselben Kanten.
// Gemessen wird die sichtbare Tinte statt der Laufweite, sonst wirkten die Kanten der Zeilen versetzt.

export const FACE = "'Archivo Variable', 'Instrument Sans Variable', system-ui, sans-serif";
export const WRAPPED_FONTS = ["900 100px 'Archivo Variable'", "700 40px 'Archivo Variable'"];
const STEPS = ['extra-condensed', 'condensed', 'semi-condensed', 'normal', 'semi-expanded', 'expanded'];
const UNIT = 200;

const measured = new Map();
// Nach dem Laden der Schrift aufrufen: Vorher gemessene Breiten gehören zur Ersatzschrift
export const forgetType = () => measured.clear();

function poster(ctx, size, stretch) {
  ctx.font = `900 ${size}px ${FACE}`;
  if ('fontStretch' in ctx) ctx.fontStretch = stretch;
}

export function body(ctx, size, weight = 700, stretch = 'normal') {
  ctx.font = `${weight} ${size}px ${FACE}`;
  if ('fontStretch' in ctx) ctx.fontStretch = stretch;
}

// Maße einer Zeile bei UNIT Pixeln Schriftgröße
function measure(ctx, text, stretch) {
  const key = `${stretch}|${text}`;
  let m = measured.get(key);
  if (!m) {
    poster(ctx, UNIT, stretch);
    ctx.textAlign = 'left';
    const box = ctx.measureText(text);
    const cap = ctx.measureText('H').actualBoundingBoxAscent;
    m = { left: box.actualBoundingBoxLeft, width: Math.max(1, box.actualBoundingBoxLeft + box.actualBoundingBoxRight), up: Math.max(cap, box.actualBoundingBoxAscent), down: Math.max(0, box.actualBoundingBoxDescent), cap };
    if (measured.size > 1500) measured.clear();
    measured.set(key, m);
  }
  return m;
}

// Eine Zeile auf die Breite bringen, höchstens maxCap hoch (Versalhöhe). exact: genau maxCap hoch, notfalls gestreckt
export function fitLine(ctx, text, width, maxCap, exact = false) {
  let best = null;
  for (const stretch of STEPS) {
    const m = measure(ctx, text, stretch);
    const size = (width / m.width) * UNIT;
    const cap = (m.cap * size) / UNIT;
    best = { m, stretch, size, cap };
    if (cap <= maxCap) break;
  }
  let { m, stretch, size, cap } = best;
  let sx = 1;
  let sy = 1;
  if (cap > maxCap) {
    // Sehr kurzer Name: breiter geht die Schrift nicht, den Rest übernimmt eine begrenzte Streckung
    size = (maxCap / m.cap) * UNIT;
    sx = Math.min(exact ? 3 : 1.7, width / ((m.width * size) / UNIT));
  } else if (exact) sy = maxCap / cap;
  cap = ((m.cap * size) / UNIT) * sy;
  const k = size / UNIT;
  return { text, stretch, size, sx, sy, cap, up: m.up * k * sy, down: m.down * k * sy, left: m.left * k * sx, width: m.width * k * sx };
}

// Mehrere Namen in einer Zeile, in einer Größe, zusammen höchstens width breit (Line-up)
export function row(ctx, texts, width, size, gap) {
  poster(ctx, 100, 'condensed');
  const raw = texts.map((text) => ctx.measureText(text).width);
  const real = Math.min(size, (100 * (width - gap * (texts.length - 1))) / raw.reduce((a, b) => a + b, 0));
  const widths = raw.map((w) => (w * real) / 100);
  let x = (width - widths.reduce((a, b) => a + b, 0) - gap * (texts.length - 1)) / 2;
  return texts.map((text, i) => {
    const one = { text, x, width: widths[i], size: real };
    x += widths[i] + gap;
    return one;
  });
}
export function drawPoster(ctx, text, x, y, size, color, align = 'left') {
  poster(ctx, size, 'condensed');
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// Alle Aufteilungen der Wörter auf n Zeilen
function splits(words, n) {
  if (n === 1) return [[words.join(' ')]];
  const out = [];
  for (let i = 1; i <= words.length - n + 1; i++) for (const rest of splits(words.slice(i), n - 1)) out.push([words.slice(0, i).join(' '), ...rest]);
  return out;
}

function stack(ctx, texts, width, maxHeight, gap) {
  let limit = maxHeight;
  let lines;
  let height;
  for (let round = 0; round < 14; round++) {
    lines = texts.map((text) => fitLine(ctx, text, width, limit));
    const space = lines.reduce((sum, l) => sum + l.cap, 0) / lines.length;
    height = lines.reduce((sum, l, i) => sum + l.up + (i < lines.length - 1 ? l.down + space * gap : 0), 0);
    if (height <= maxHeight) break;
    limit = Math.min(limit, Math.max(...lines.map((l) => l.cap))) * Math.max(0.6, Math.min(0.97, maxHeight / height));
  }
  const space = lines.reduce((sum, l) => sum + l.cap, 0) / lines.length;
  let y = 0;
  for (const line of lines) {
    y += line.up;
    line.y = y;
    y += line.down + space * gap;
  }
  return { lines, height, bottom: height + lines.at(-1).down };
}

// Text als Block: Zeilenumbruch so, dass die Fläche am besten gefüllt ist
const blocks = new Map();
export function block(ctx, text, width, maxHeight, { maxLines = 3, gap = 0.16 } = {}) {
  const key = [text, width, Math.round(maxHeight), maxLines, gap].join('|');
  if (blocks.has(key) && measured.size) return blocks.get(key);
  const words = Array.isArray(text) ? null : String(text).split(/\s+/).filter(Boolean).slice(0, 14);
  let best = null;
  const options = words ? Array.from({ length: Math.min(maxLines, words.length) }, (_, i) => splits(words, i + 1)).flat() : [text];
  for (const texts of options) {
    const found = stack(ctx, texts, width, maxHeight, gap);
    const caps = found.lines.map((l) => l.cap);
    const area = found.lines.reduce((sum, l) => sum + l.cap * l.width, 0);
    // Gleichmäßige Zeilen gewinnen gegen eine riesige neben einer winzigen, unverzerrte Buchstaben gegen gestreckte
    const even = Math.min(1, (Math.min(...caps) / Math.max(...caps)) * 1.8);
    const natural = Math.min(...found.lines.map((l) => 1 / Math.max(1, l.sx)));
    const score = area * even * natural ** 1.5;
    if (!best || score > best.score * 1.04) best = { ...found, score };
  }
  if (blocks.size > 300) blocks.clear();
  blocks.set(key, best);
  return best;
}

// Zeile auf der Grundlinie zeichnen. grow: 0 bis 1, die Buchstaben wachsen aus der Grundlinie wie ein Pegel
export function drawLine(ctx, line, x, y, color, grow = 1, text = line.text) {
  if (grow <= 0.002) return;
  ctx.save();
  ctx.translate(x + line.left, y);
  ctx.scale(line.sx, line.sy * grow);
  poster(ctx, line.size, line.stretch);
  ctx.textAlign = 'left';
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

export function drawBlock(ctx, found, x, y, color, grow = () => 1) {
  found.lines.forEach((line, i) => drawLine(ctx, line, x, y + line.y, color, grow(i)));
}

// Auf eine Breite kürzen, mit „…“ am Ende. Die Schrift muss schon gesetzt sein
export function cut(ctx, text, width) {
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= width) return value;
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${value.slice(0, mid).trimEnd()}…`).width <= width) low = mid;
    else high = mid - 1;
  }
  return `${value.slice(0, low).trimEnd()}…`;
}

// Für die große Schrift: ohne „(feat. …)“ und ohne Emojis, außer der Name besteht nur daraus
export function plain(name) {
  const value = String(name || '').trim();
  let short = value
    .replace(/\s*[([](?:feat|ft|with|mit)\b[^)\]]*[)\]]/gi, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Sehr lange Titel: Zusätze in Klammern entfallen, der Name bleibt
  if (short.length > 42) short = short.replace(/\s*[([][^)\]]*[)\]]/g, '').trim() || short;
  return short || value;
}
