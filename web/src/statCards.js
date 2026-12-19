import { landscape, paintLandscape } from './wrapped/landscape.js';
import { playsText, span } from './format.js';
import { WEEKDAYS, dayLabel } from './pages/stats/common.js';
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
  const orange = '#ff8045';
  const cream = '#fff2d6';
  const peach = '#ffbe95';
  ctx.fillStyle = '#180f0e';
  ctx.fillRect(0, 0, W, SIZE.height);
  ctx.strokeStyle = '#ff814c55';
  ctx.lineWidth = 3;
  for (let i = 0; i < 28; i++) {
    ctx.beginPath();
    ctx.ellipse(1080, 84, 442, 188, i * Math.PI / 28, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = orange;
  mono(ctx, 700, 34);
  ctx.fillText('MX AUDIO / 365', 72, 131);
  font(ctx, 800, 109);
  ctx.fillStyle = cream;
  ctx.fillText('Mein Jahr in Musik', 67, 262, W - 144);
  mono(ctx, 600, 32);
  ctx.fillStyle = peach;
  ctx.fillText(recap.period, 72, 328);

  ctx.save();
  ctx.translate(W / 2, 731);
  ctx.scale(1.86, 1.86);
  ctx.lineWidth = 1.65;
  ctx.lineCap = 'round';
  for (const { active, x1, y1, x2, y2 } of yearRing(recap.daily)) {
    ctx.strokeStyle = active ? orange : '#754937';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = orange;
  const minutes = Math.round(recap.seconds / 60);
  const value = minutes ? minutes.toLocaleString('de') : '< 1';
  biggest(ctx, value, 498, 176, 76);
  ctx.fillText(value, W / 2, 744, 500);
  font(ctx, 700, 37, false);
  ctx.fillStyle = cream;
  ctx.fillText((minutes === 1 ? 'Minute' : 'Minuten') + (recap.estimated ? ' (geschätzt)' : ''), W / 2, 804);
  if (recap.activeDays) {
    mono(ctx, 600, 28);
    ctx.fillStyle = peach;
    ctx.fillText(recap.activeDays === 1 ? '1 Hörtag' : `${recap.activeDays} Hörtage`, W / 2, 863);
  }
  ctx.textAlign = 'left';
  const lists = [['Top-Künstler', recap.artists], ['Top-Titel', recap.tracks]].filter(([, entries]) => entries.length);
  const column = (W - 144 + 40) / Math.max(1, lists.length);
  lists.forEach(([label, entries], i) => {
    const x = 72 + i * column;
    ctx.fillStyle = orange;
    font(ctx, 800, 53);
    ctx.fillText(label, x, 1196);
    entries.forEach((entry, rank) => {
      const y = 1284 + rank * 78;
      ctx.fillStyle = peach;
      mono(ctx, 700, 32);
      ctx.fillText(String(rank + 1), x, y);
      ctx.fillStyle = cream;
      biggest(ctx, entry.name, column - 84, 46, 34, 700);
      ctx.fillText(fit(ctx, entry.name, column - 84), x + 44, y);
    });
  });
  const fact = recap.streak ? `${recap.streak.length} Tage in Folge Musik gehört`
    : recap.albums[0] ? `Top-Album · ${recap.albums[0].name}`
    : recap.songs > 1 ? `${recap.songs.toLocaleString('de')} verschiedene Titel` : '';
  if (fact) {
    ctx.fillStyle = orange;
    ctx.fillRect(72, 1680, W - 144, 3);
    font(ctx, 800, 50);
    ctx.fillText(fit(ctx, fact, W - 144), 72, 1770);
  }
  return canvas;
}

// Die Jahresansicht besteht aus DOM-Elementen. Für den Chat nur die ausgewählte Szene zeichnen.
export function drawYearSlide(key, recap, cover) {
  const canvas = document.createElement('canvas');
  if (key === 'summary') return drawYear(canvas, recap);
  canvas.width = W;
  canvas.height = SIZE.height;
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(1.2, 1.2);
  paintLandscape(ctx, landscape('year'), 60, key === 'intro' ? '365' : '');
  ctx.restore();
  const cream = '#fff2d6';
  const accent = '#ffb68a';
  const date = (d) => dayLabel(d, { day: 'numeric', month: 'short', year: 'numeric' });
  function line(text, y, size, color = cream, width = 930) {
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    biggest(ctx, text, width, size, 36);
    ctx.fillText(fit(ctx, text, width), W / 2, y);
  }
  if (key === 'intro') {
    line('Dein Jahr', 1380, 192);
    line('in Musik.', 1552, 192);
  } else {
    ctx.fillStyle = '#160b10a6';
    ctx.fillRect(0, 0, W, SIZE.height);
    if (key === 'minutes') {
      line(recap.estimated ? 'Geschätzte Hörzeit' : 'Deine Hörzeit', 326, 77);
      ctx.save();
      ctx.translate(W / 2, 916);
      ctx.scale(2.35, 2.35);
      ctx.lineWidth = 1.6;
      for (const { active, x1, y1, x2, y2 } of yearRing(recap.daily)) {
        ctx.strokeStyle = active ? accent : '#966253';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
      const minutes = Math.round(recap.seconds / 60);
      line(minutes.toLocaleString('de'), 950, 210, cream, 630);
      line(minutes === 1 ? 'Minute' : 'Minuten', 1040, 60, accent);
      if (recap.best) line(`${date(recap.best.date)} · ${span(recap.best.seconds)}`, 1540, 52);
      else if (recap.songs > 1) line(`${recap.songs} verschiedene Titel`, 1540, 52);
    } else if (key === 'streak') {
      const { length, start, end } = recap.streak;
      line('Deine längste Hörserie', 470, 76);
      line(String(length), 1040, 470);
      const n = Math.min(31, length);
      ctx.fillStyle = accent;
      for (let i = 0; i < n; i++) ctx.fillRect(W / 2 + (i - n / 2) * 28, 1140, 18, 54);
      line('Tage in Folge', 1360, 104);
      line(`${date(start)} – ${date(end)}`, 1480, 52, accent);
    } else if (key === 'rhythm') {
      const { weekday, weekdays, month } = recap;
      line('Dein stärkster Wochentag', 370, 64);
      line(weekday.label, 570, 146);
      WEEKDAYS.forEach((day, i) => {
        ctx.fillStyle = i === weekday.index ? accent : '#fff2d67a';
        ctx.fillRect(109 + i * 130, 1260, 82, -540 * weekdays[i] / weekday.seconds);
        font(ctx, 700, 42);
        ctx.fillText(day, 150 + i * 130, 1330);
      });
      line(span(weekday.seconds), 1500, 74);
      if (month) line(`Am meisten lief im ${month.label}.`, 1590, 48, accent);
    } else {
      const entries = key === 'album' ? recap.albums.slice(0, 1) : key === 'artist' ? recap.artists : recap.tracks;
      const first = entries[0];
      const offset = entries.length === 1 ? 180 : 0;
      line({ artist: 'Dein Top-Künstler', track: 'Dein Top-Titel', album: 'Dein Top-Album' }[key], 270 + offset, 74);
      const y = 602 + offset;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(288, y - 252, 504, 504, key === 'artist' ? 252 : 32);
      ctx.clip();
      ctx.fillStyle = '#3c1d1b';
      ctx.fillRect(288, y - 252, 504, 504);
      line('01', y + 100, 300, accent);
      if (cover?.naturalWidth) {
        // Externe Cover ohne CORS-Freigabe dürfen nicht das gesamte Bild unlesbar machen.
        const probe = document.createElement('canvas').getContext('2d');
        try {
          probe.drawImage(cover, 0, 0, 1, 1);
          probe.getImageData(0, 0, 1, 1);
          ctx.drawImage(cover, 288, y - 252, 504, 504);
        } catch { /* Platznummer als Ersatz */ }
      }
      ctx.restore();
      line(first.name, 995 + offset, 108);
      line([first.artist, playsText(first.plays)].filter(Boolean).join(' · '), 1080 + offset, 50, accent);
      entries.slice(1).forEach((item, i) => {
        const top = 1240 + i * 142;
        font(ctx, 800, 54);
        ctx.fillStyle = cream;
        ctx.textAlign = 'left';
        ctx.fillText(fit(ctx, `0${i + 2}   ${item.name}`, 739), 78, top);
        ctx.textAlign = 'right';
        ctx.fillStyle = accent;
        ctx.fillText(`${item.plays.toLocaleString('de')}×`, 1002, top, 174);
        if (item.artist) {
          ctx.textAlign = 'left';
          font(ctx, 600, 36);
          ctx.fillText(fit(ctx, item.artist, 810), 175, top + 49);
        }
      });
    }
  }
  line(recap.period, 112, 38);
  line('MX Audio   /   365', 1846, 40);
  return canvas;
}
