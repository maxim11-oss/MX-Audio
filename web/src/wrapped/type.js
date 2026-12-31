const FACE = "'Archivo Variable', 'Instrument Sans Variable', system-ui, sans-serif";
const FONTS = ["900 100px 'Archivo Variable'", "700 40px 'Archivo Variable'"];
export const loadFonts = () => Promise.all(FONTS.map((font) => document.fonts.load(font))).catch(() => null);
export function body(ctx, size, weight = 700, stretch = 'normal') {
  ctx.font = `${weight} ${size}px ${FACE}`;
  if ('fontStretch' in ctx) ctx.fontStretch = stretch;
}

// Auf eine Breite kürzen, mit „…“ am Ende. Die Schrift muss schon gesetzt sein
export function cut(ctx, text, width) {
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= width) return value;
  let low = 0;
  const chars = Array.from(value);
  const prefix = (n) => chars.slice(0, n).join('').trimEnd();
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${prefix(mid)}…`).width <= width) low = mid;
    else high = mid - 1;
  }
  return `${prefix(low)}…`;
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
