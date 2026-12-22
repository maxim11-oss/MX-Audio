// Prüfblick neben jedem Bildschirmfoto (PRUEFEN=1): misst am wirklich gezeichneten Bild, was beim Ansehen leicht durchrutscht.
// Kontrast jeder sichtbaren Schrift gegen die Pixel dahinter (auch auf Farbfeldern, Fotos und Verläufen), Tippflächen
// unter 44 px (mit elementFromPoint, unsichtbar vergrößerte Flächen zählen also mit), deckende Flächen vor dem Licht, seitliches Überlaufen, Fehler der Seite.
import fs from 'node:fs';
import zlib from 'node:zlib';

// PNG aus Chromium (8 Bit, RGB oder RGBA, ohne Interlace) in Pixel wandeln
export function readPng(buffer) {
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const size = buffer[25] === 6 ? 4 : 3;
  const parts = [];
  for (let at = 8; at < buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    if (buffer.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(buffer.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const stride = width * size;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const a = x >= size ? data[y * stride + x - size] : 0;
      const b = y ? data[(y - 1) * stride + x] : 0;
      const c = y && x >= size ? data[(y - 1) * stride + x - size] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      data[y * stride + x] = value + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return { width, height, at: (x, y) => [0, 1, 2].map((i) => data[y * stride + x * size + i]) };
}

const luminance = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Läuft in der Seite: Schriften mit Farbe, Deckkraft und Kasten, dazu kleine Tippflächen und Überlauf
const COLLECT = `(() => {
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  paint.canvas.width = paint.canvas.height = 1;
  const rgba = (value) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = value; paint.fillRect(0, 0, 1, 1); const d = paint.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const name = (el) => el.tagName.toLowerCase() + '.' + String(el.className?.baseVal ?? el.className).trim().split(/\\s+/).join('.');
  // Mit der Maus gelten keine 44 px
  const touch = matchMedia('(pointer: coarse)').matches || innerWidth <= 760;
  const texts = [], small = [], wide = [], solid = [];
  const range = document.createRange();
  for (const el of document.querySelectorAll('body *')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
    const box = el.getBoundingClientRect();
    // Beim Mini-Player öffnet die ganze Leiste
    if (touch && !el.closest('.player-now') && el.matches('button, a[href], [role=button], input:not([type=hidden])') && !el.disabled && box.width && box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth) {
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const hit = (dx, dy) => { const e = document.elementFromPoint(x + dx, y + dy); return e && (el.contains(e) || e.contains(el) && e.closest('label')); };
      if (hit(0, 0) && !((box.width >= 43.5 || (hit(-21, 0) && hit(21, 0))) && (box.height >= 43.5 || (hit(0, -21) && hit(0, 21))))) small.push(name(el) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height) + ' ' + (el.innerText || el.ariaLabel || '').slice(0, 24).replace(/\\n/g, ' '));
    }
    // Deckende graue Flächen im Fluss der Seite stehen als dunkle Kästen im Licht (licht.css); Farbiges und Bilder zählen nicht
    if (box.width * box.height > 2500 && box.bottom > 0 && box.top < innerHeight && !el.closest('dialog, [role=menu], [role=dialog], .cover, .mix-art, .liked-art, .mix-face, .bottom-nav, footer, .np')) {
      const [r1, g1, b1, a1] = rgba(getComputedStyle(el).backgroundColor);
      if (a1 > 0.95 && Math.max(r1, g1, b1) - Math.min(r1, g1, b1) < 14 && r1 < 90) solid.push(name(el) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height) + ' rgb ' + [r1, g1, b1].join(' '));
    }
    const nodes = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
    if (!nodes.length || el.closest('svg')) continue;
    range.setStart(nodes[0], 0);
    range.setEnd(nodes.at(-1), nodes.at(-1).length);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    // Sichtbarer Teil: Eltern mit overflow schneiden ab
    let [l, t, ri, b] = [Math.max(0, r.left), Math.max(0, r.top), Math.min(innerWidth, r.right), Math.min(innerHeight, r.bottom)];
    let alpha = 1, scrolls = false;
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      alpha *= Number(s.opacity);
      if (p !== el && s.overflow !== 'visible') { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); ri = Math.min(ri, q.right); b = Math.min(b, q.bottom); if (/auto|scroll|hidden/.test(s.overflowX)) scrolls = true; }
    }
    if (r.right > innerWidth + 1 && !scrolls) wide.push(name(el) + ' ' + Math.round(r.right));
    if (ri - l < 4 || b - t < 6 || alpha < 0.05) continue;
    // Verdeckt (Dialog, Leiste, Blatt darüber): zählt nicht
    const top = document.elementFromPoint((l + ri) / 2, (t + b) / 2);
    if (top && !top.contains(el) && !el.contains(top)) continue;
    const color = rgba(cs.webkitTextFillColor || cs.color);
    texts.push({ name: name(el), text: el.textContent.trim().slice(0, 32), color, alpha, size: parseFloat(cs.fontSize), bold: Number(cs.fontWeight) >= 700, off: Boolean(el.closest(':disabled, [aria-disabled=true]')), box: [l, t, ri, b] });
  }
  return { texts, small, wide, solid, hscroll: document.documentElement.scrollWidth > innerWidth + 1, ratio: innerWidth, dialog: Boolean(document.querySelector('dialog[open]')) };
})()`;

// Liefert die Auffälligkeiten als Zeilen; file ist ein Ort für das Zwischenbild ohne Schrift
export async function inspect(page, file) {
  const found = await page.eval(COLLECT);
  await page.eval(`(() => { const s = document.createElement('style'); s.id = 'pruef'; s.textContent = '*, *::before, *::after, *::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; transition: none !important; }'; document.head.append(s); })()`);
  await page.screenshot(file);
  await page.eval(`document.getElementById('pruef').remove()`);
  const image = readPng(fs.readFileSync(file));
  fs.rmSync(file);
  const zoom = image.width / found.ratio;
  const weak = [];
  for (const t of found.texts) {
    if (t.off) continue;
    const [l, top, r, b] = t.box.map((v) => Math.round(v * zoom));
    const alpha = t.color[3] * t.alpha;
    const values = [];
    for (let y = top; y < Math.min(b, image.height); y += 2) for (let x = l; x < Math.min(r, image.width); x += 3) {
      const back = image.at(x, y);
      values.push(contrast(back.map((v, i) => t.color[i] * alpha + v * (1 - alpha)), back));
    }
    // Das schlechteste Zwanzigstel, damit einzelne Bildpunkte einer Kante nicht zählen
    const worst = values.sort((x, y) => x - y)[Math.floor(values.length / 20)];
    if (worst < (t.size >= 24 || (t.bold && t.size >= 18.6) ? 3 : 4.5)) weak.push(`${worst.toFixed(2)} ${t.name} „${t.text}“ ${t.size}px`);
  }
  return [
    ...[...new Set(weak)].map((w) => `Kontrast ${w}`),
    ...[...new Set(found.small)].map((s) => `Tippfläche ${s}`),
    ...[...new Set(found.solid)].map((s) => `Deckt ${s}`),
    ...found.wide.map((w) => `Überlauf ${w}`),
    ...(found.hscroll ? ['Seite scrollt seitlich'] : []),
    ...page.errors.map((e) => `Fehler ${String(e).split('\n')[0]}`),
  ];
}
