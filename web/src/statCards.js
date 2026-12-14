import { yearRing } from './pages/stats/recapDays.js';

// Jahresposter als Bild (pages/stats/YearPoster.jsx), 1080 × 1920. Woche und Monat zeichnet wrapped/scenes.js.

export const SIZE = { width: 1080, height: 1920 };
const W = SIZE.width;
const SANS = "'Instrument Sans Variable', system-ui, sans-serif";
const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";
export const CARD_FONTS = ["800 150px 'Instrument Sans Variable'", "600 32px 'Instrument Sans Variable'", "700 26px 'JetBrains Mono Variable'"];

// Schmale, fette Schrift (Breitenachse 75 %). Ältere Browser ohne fontStretch zeichnen sie normal breit
function font(ctx, weight, size, narrow = true) {
  ctx.font = `${weight} ${size}px ${SANS}`;
  if ('fontStretch' in ctx) ctx.fontStretch = narrow ? 'condensed' : 'normal';
  if ('letterSpacing' in ctx) ctx.letterSpacing = narrow && size > 60 ? `${-size * 0.02}px` : '0px';
}

function mono(ctx, weight, size) {
  ctx.font = `${weight} ${size}px ${MONO}`;
  if ('fontStretch' in ctx) ctx.fontStretch = 'normal';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

// Text auf eine Breite kürzen, mit „…“ am Ende
function fit(ctx, text, width) {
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

// Größte Schrift, bei der text in width passt
function biggest(ctx, text, width, max, min, weight = 800) {
  let size = max;
  font(ctx, weight, size);
  while (ctx.measureText(text).width > width && size > min) {
    size -= 4;
    font(ctx, weight, size);
  }
  return size;
}

// Ohne Bildanfragen zeichnen, damit das Poster auch offline exportiert werden kann.
export function drawYear(canvas, recap) {
  canvas.width = W;
  canvas.height = SIZE.height;
  const ctx = canvas.getContext('2d');
  const lime = '#d3ff53';
  const cream = '#fff6eb';
  const violet = '#c9afff';
  ctx.fillStyle = '#211041';
  ctx.fillRect(0, 0, W, SIZE.height);
  ctx.strokeStyle = '#b88aff55';
  ctx.lineWidth = 3;
  for (let i = 0; i < 28; i++) {
    ctx.beginPath();
    ctx.ellipse(1080, 84, 442, 188, i * Math.PI / 28, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = lime;
  mono(ctx, 700, 34);
  ctx.fillText('MX AUDIO / 365', 72, 131);
  font(ctx, 800, 109);
  ctx.fillStyle = cream;
  ctx.fillText('Mein Jahr in Musik', 67, 262, W - 144);
  mono(ctx, 600, 32);
  ctx.fillStyle = violet;
  ctx.fillText(recap.period, 72, 328);

  ctx.save();
  ctx.translate(W / 2, 731);
  ctx.scale(1.86, 1.86);
  ctx.lineWidth = 1.65;
  ctx.lineCap = 'round';
  for (const { active, x1, y1, x2, y2 } of yearRing(recap.daily)) {
    ctx.strokeStyle = active ? lime : '#8465ad';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = lime;
  const minutes = Math.round(recap.seconds / 60);
  const value = minutes ? minutes.toLocaleString('de') : '< 1';
  biggest(ctx, value, 498, 176, 76);
  ctx.fillText(value, W / 2, 744, 500);
  font(ctx, 700, 37, false);
  ctx.fillStyle = cream;
  ctx.fillText((minutes === 1 ? 'Minute' : 'Minuten') + (recap.estimated ? ' (geschätzt)' : ''), W / 2, 804);
  if (recap.activeDays) {
    mono(ctx, 600, 28);
    ctx.fillStyle = violet;
    ctx.fillText(recap.activeDays === 1 ? '1 Hörtag' : `${recap.activeDays} Hörtage`, W / 2, 863);
  }
  ctx.textAlign = 'left';
  const lists = [['Top-Künstler', recap.artists], ['Top-Songs', recap.tracks]].filter(([, entries]) => entries.length);
  const column = (W - 144 + 40) / Math.max(1, lists.length);
  lists.forEach(([label, entries], i) => {
    const x = 72 + i * column;
    ctx.fillStyle = lime;
    font(ctx, 800, 53);
    ctx.fillText(label, x, 1196);
    entries.forEach((entry, rank) => {
      const y = 1284 + rank * 78;
      ctx.fillStyle = violet;
      mono(ctx, 700, 32);
      ctx.fillText(String(rank + 1), x, y);
      ctx.fillStyle = cream;
      biggest(ctx, entry.name, column - 84, 46, 34, 700);
      ctx.fillText(fit(ctx, entry.name, column - 84), x + 44, y);
    });
  });
  const fact = recap.streak ? `${recap.streak.length} Tage in Folge Musik gehört`
    : recap.albums[0] ? `Top-Album · ${recap.albums[0].name}`
    : recap.songs > 1 ? `${recap.songs.toLocaleString('de')} verschiedene Songs` : '';
  if (fact) {
    ctx.fillStyle = lime;
    ctx.fillRect(72, 1680, W - 144, 3);
    font(ctx, 800, 50);
    ctx.fillText(fit(ctx, fact, W - 144), 72, 1770);
  }
  return canvas;
}
