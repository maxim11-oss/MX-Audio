import { paintLandscape } from './landscape.js';
import { body, cut, drawLine, FACE, fitLine } from './type.js';
import { BLACK, INK, melt, rgba } from './color.js';

// Werkzeug für die Szenen des Rückblicks (scenes.js, year.js). f ist ein Bild zu einem Zeitpunkt: { ctx, t, H, top, bottom,
// info, art, from }. Kurze Seite 1080, quer ist f.width variabel; f.top und f.bottom belegt die Bedienung.
export const W = 1080;
export const M = 56;

export const clamp = (v) => Math.max(0, Math.min(1, v));
export const part = (t, start, duration) => clamp((t - start) / duration);
export const out = (v) => 1 - (1 - clamp(v)) ** 5;
export const soft = (v) => 1 - (1 - clamp(v)) ** 3;
// Weich los, weich an: für alles, was von einem Platz zum anderen wandert
export const glide = (v) => {
  const x = clamp(v);
  return x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2;
};
export const mix = (a, b, k) => a + (b - a) * k;
// Die Kamera kommt über die Haltezeit hinaus langsam zur Ruhe, im Standbild steht sie
export const driftAt = (t, long = 9) => (1 - clamp(t / long)) ** 2;
// Einschlag: Im Augenblick at springt das Bild ein kleines Stück heran und federt nicht, sondern sinkt zurück
export const punch = (t, at, size = 0.045) => (t < at ? 0 : size * (1 - soft(part(t, at, 0.55))));

const number = new Intl.NumberFormat('de');
export const count = (n) => number.format(n);
export const times = (n) => `${number.format(n)} Mal`;
export const floorOf = (f) => f.H - Math.max(f.bottom, 112);

const sizeOf = (image) => [image.naturalWidth || image.width, image.naturalHeight || image.height];
const TAU = Math.PI * 2;

// Schallplatte. face: Bild auf dem Etikett, sonst Farbe
export function vinyl(ctx, x, y, r, { label = '#2b2b2f', face = null, turn = 0 } = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#0b0a0b';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.005);
  for (let i = 0, q = r * 0.4; q < r * 0.97; q += r * 0.036, i++) {
    ctx.strokeStyle = i % 5 === 4 ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.06)';
    ctx.beginPath();
    ctx.arc(0, 0, q, 0, TAU);
    ctx.stroke();
  }
  // Der Lichtreflex steht im Raum, nur das Etikett dreht sich
  ctx.strokeStyle = 'rgba(255,248,232,.07)';
  ctx.lineWidth = r * 0.5;
  for (const a of [-0.95, Math.PI - 0.95]) for (const w of [0.2, 0.11]) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, a - w, a + w);
    ctx.stroke();
  }
  ctx.rotate(turn);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.34, 0, TAU);
  ctx.fillStyle = label;
  ctx.fill();
  if (face) {
    ctx.save();
    ctx.clip();
    picture(ctx, face, -r * 0.34, -r * 0.34, r * 0.68, r * 0.68);
    ctx.restore();
  } else {
    // Ohne Bild: ein Strich auf dem Etikett, damit man die Drehung sieht
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(-r * 0.15, -r * 0.23, r * 0.3, r * 0.035);
    ctx.fillRect(-r * 0.1, -r * 0.17, r * 0.2, r * 0.02);
  }
  ctx.fillStyle = '#0b0a0b';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.03, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// Bild füllend in ein Rechteck. fy: welcher Teil bei Überhang oben bleibt, zoom um die Mitte. Ohne Bild eine Platte
export function picture(ctx, image, x, y, w, h, { fy = 0.35, zoom = 1, plate = '#1d1b1e', label } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (image) {
    const [iw, ih] = sizeOf(image);
    const s = Math.max(w / iw, h / ih);
    const dy = (h - ih * s) * fy;
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(zoom, zoom);
    ctx.drawImage(image, (-iw * s) / 2, dy - h / 2, iw * s, ih * s);
  } else {
    ctx.fillStyle = plate;
    ctx.fillRect(x, y, w, h);
    vinyl(ctx, x + w / 2, y + h / 2, Math.min(w, h) * 0.42, { label });
  }
  ctx.restore();
}

// Kleine Zeile, schiebt sich hinter einer Kante hoch. Zu lange Texte laufen erst schmaler, dann kleiner, zuletzt gekürzt
export function say(f, text, x, y, color, { at = 0, size = 46, weight = 700, width = W - 2 * M, align = 'left' } = {}) {
  const g = out(part(f.t, at, 0.6));
  if (g <= 0 || !text) return;
  const { ctx } = f;
  ctx.save();
  if (g < 1) {
    ctx.beginPath();
    ctx.rect(0, y - size, f.width, size * 1.32);
    ctx.clip();
  }
  body(ctx, size, weight);
  if (ctx.measureText(text).width > width) {
    body(ctx, size, weight, 'condensed');
    const slim = ctx.measureText(text).width;
    if (slim > width) body(ctx, Math.max(size * 0.74, (size * width) / slim), weight, 'condensed');
  }
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(cut(ctx, text, width), x, y + (1 - g) * size * 1.35);
  ctx.restore();
}

// Eine Zeile über die volle Breite, schlägt aus leichter Vergrößerung ein. y ist die Unterkante samt Unterlängen
export function slam(f, text, y, cap, color, at = 0, left = M, width = W - 2 * M) {
  const line = fitLine(f.ctx, text, width, cap);
  const x = line.width < width - 4 ? left : left + (width - line.width) / 2;
  y -= line.down > line.cap * 0.1 ? line.down : 0;
  const g = part(f.t, at, 0.42);
  if (g <= 0) return line;
  const { ctx } = f;
  const big = 1 + 0.34 * (1 - out(g));
  ctx.save();
  ctx.globalAlpha = clamp(g * 3.5);
  ctx.translate(x + line.width / 2, y - line.cap / 2);
  ctx.scale(big, big);
  drawLine(ctx, line, -line.width / 2, line.cap / 2, color);
  ctx.restore();
  return line;
}

// Zahl wie ein Zählwerk: Jede Ziffer rollt, von links nach rechts rastet eine nach der anderen ein. Die letzte zuletzt.
export const rollEnd = (text) => 0.85 + 0.2 * (text.match(/\d/g)?.length || 1);
export function roll(ctx, line, x, y, t, color) {
  const digits = line.text.match(/\d/g)?.length || 1;
  const end = rollEnd(line.text);
  if (t >= end) return drawLine(ctx, line, x, y, color);
  ctx.save();
  ctx.globalAlpha = clamp(t * 5);
  ctx.translate(x + line.left, y);
  ctx.scale(line.sx, line.sy);
  ctx.font = `900 ${line.size}px ${FACE}`;
  if ('fontStretch' in ctx) ctx.fontStretch = line.stretch;
  ctx.textAlign = 'left';
  ctx.fillStyle = color;
  const cap = line.cap / line.sy;
  const step = cap * 1.16;
  ctx.beginPath();
  ctx.rect(-line.left / line.sx - 20, -cap * 1.06, line.width / line.sx + 40, cap * 1.12);
  ctx.clip();
  let seen = 0;
  [...line.text].forEach((char, i) => {
    const left = ctx.measureText(line.text.slice(0, i + 1)).width - ctx.measureText(char).width;
    if (!/\d/.test(char)) return ctx.fillText(char, left, 0);
    const stop = end - 0.2 * (digits - 1 - seen);
    // Die letzte Ziffer läuft zum Schluss sichtbar langsam aus
    const away = (1 - clamp(t / stop)) ** 2.4 * (7 + seen * 6);
    seen += 1;
    const value = Number(char) - away;
    const low = Math.floor(value);
    const rest = value - low;
    ctx.fillText(String(((low % 10) + 10) % 10), left, -rest * step);
    if (rest > 0.02) ctx.fillText(String((((low + 1) % 10) + 10) % 10), left, (1 - rest) * step);
    return undefined;
  });
  ctx.restore();
  return undefined;
}

export function ground(f, color = BLACK) {
  f.ctx.fillStyle = typeof color === 'string' ? color : rgba(color);
  f.ctx.fillRect(0, 0, f.width, f.H);
}

// Landschaft mit dem Horizont auf y, unten weich ins Schwarz. mood: Stimmung aus images.js, between: was hinter dem
// Vordergrund steht. sun: { x, y, r } mit y über dem Horizont, halb versunken bei 0
export function scenery(f, mood, y, { shade = 0, sun = null, between = null, push = driftAt(f.t), deep = 0.27 } = {}) {
  const { ctx, H, width } = f;
  ground(f);
  const { land, palette } = f.art.moods[mood];
  paintLandscape(ctx, width > W ? land.panorama : land.portrait, width, y, push, () => {
    if (sun) {
      ctx.fillStyle = palette.sun;
      ctx.beginPath();
      ctx.arc(sun.x, y - sun.y, sun.r, 0, TAU);
      ctx.fill();
    }
    between?.();
  });
  if (shade) {
    ctx.fillStyle = rgba(BLACK, shade);
    ctx.fillRect(0, 0, width, H);
  }
  // Quer stehen die großen Zahlen weit oben: Die Abdunklung reicht dort nur bis unter die Bedienung
  melt(ctx, BLACK, f.top + (width > W ? 70 : 230), 0, width, 0.72);
  melt(ctx, BLACK, y + 30, y + H * deep, width, 1, H);
}

export const tint = (f, mood) => f.art.moods[mood].palette;

// Quadrat oder Kreis mit hellem Rand an einem Platz { x, y, size, angle, round }
export function framed(f, image, { x, y, size, angle = 0, round = false }, { zoom = 1, alpha = 1, rim = 0.018, label, melted = 0 } = {}) {
  if (alpha <= 0 || size <= 0) return;
  const { ctx } = f;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  const shape = (half) => {
    ctx.beginPath();
    if (round) ctx.arc(0, 0, half, 0, TAU);
    else ctx.rect(-half, -half, half * 2, half * 2);
  };
  const half = size / 2;
  ctx.save();
  shape(half - 0.5);
  ctx.clip();
  picture(ctx, image, -half, -half, size, size, { zoom, label });
  if (melted > 0) {
    // Der dunkle Auslauf des großen Fotos wandert mit und löst sich auf dem Weg auf
    ctx.translate(-half, 0);
    melt(ctx, BLACK, half * zoom * 0.04, half * zoom * 0.97, size, melted, half);
  }
  ctx.restore();
  if (rim) {
    ctx.lineWidth = size * rim;
    ctx.strokeStyle = INK;
    shape(half - ctx.lineWidth / 2);
    ctx.stroke();
  }
  ctx.restore();
}
// Platz zwischen zwei Plätzen, auf leicht gebogener Bahn
export const between = (a, b, k, arc = 0) => ({
  x: mix(a.x, b.x, k) + Math.sin(k * Math.PI) * arc,
  y: mix(a.y, b.y, k),
  size: mix(a.size, b.size, k),
  angle: mix(a.angle || 0, b.angle || 0, k),
  round: b.round,
});
// Umriss eines Platzes, für Blenden
export function outline(ctx, { x, y, size, angle = 0, round = false }) {
  if (round) {
    ctx.moveTo(x + size / 2, y);
    ctx.arc(x, y, size / 2, 0, TAU);
    return;
  }
  const c = (Math.cos(angle) * size) / 2;
  const s = (Math.sin(angle) * size) / 2;
  ctx.moveTo(x - c + s, y - s - c);
  ctx.lineTo(x + c + s, y + s - c);
  ctx.lineTo(x + c - s, y + s + c);
  ctx.lineTo(x - c - s, y - s + c);
  ctx.closePath();
}
