import { yearRing } from './pages/stats/recapDays.js';

// Statistik als Bilderserie im Stil der großen Jahresrückblicke (Statistik → Woche/Monat → „als Bilder“, StatStory.jsx).
// Flache, kräftige Farbe aus dem buntesten Cover, schmale fette Schrift, echte Cover und Künstlerbilder groß, pro Bild
// eine Aussage. Wo etwas verspielt aussieht, zeigt es Zahlen: die Treppe unter dem Künstlerbild sind die Tage, die
// Balken die Wiedergaben, die Uhr die Hörzeiten.
// 1080 × 1920 (Story, 9:16). Oben (~200 px) und unten (~240 px) liegen bei Storys Bedienelemente: dort nichts Wichtiges.
// Jede Karte gibt es hell und dunkel; welches Schema dran ist, wechselt mit der Woche bzw. dem Monat (info.seed).
// Nur Zeichnen: Bilder (HTMLImageElement) müssen geladen und, zum Speichern, ohne CORS-Sperre sein.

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

// Zeilenumbruch nach Wörtern, höchstens max Zeilen (die letzte mit „…“). Die Schrift muss schon gesetzt sein
function wrap(ctx, text, width, max) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  lines.push(line);
  if (lines.length > max) lines.splice(max - 1, lines.length, lines.slice(max - 1).join(' '));
  return lines.map((l) => fit(ctx, l, width));
}

// Farben: kräftig im Farbton des buntesten Covers. Sind alle Cover grau, das Orange von MX Audio (App-Symbol)
export const BRAND = { hue: 16, tone: 0.85 };
export function cardColors(hue = BRAND.hue, tone = BRAND.tone) {
  if (tone < 0.12) ({ hue, tone } = BRAND);
  return {
    ground: `hsl(${hue} ${Math.round(60 + tone * 30)}% 55%)`,
    deep: `hsl(${hue} 55% 11%)`,
    ink: `hsl(${hue} 60% 8%)`,
    pop: `hsl(${(hue + 150) % 360} 95% 72%)`,
    paper: `hsl(${hue} 40% 95%)`,
  };
}

// Schema einer Karte. Hell: Grund in Coverfarbe, dunkle Schrift. Dunkel: fast schwarz, helle Schrift, Coverfarbe als
// Hervorhebung. pop ist die Gegenfarbe für die eine wichtigste Stelle der Karte
function scheme(colors, dark) {
  return dark
    ? { dark, bg: colors.deep, fg: colors.paper, soft: 'rgba(255,255,255,0.62)', hi: colors.ground, pop: colors.pop, block: colors.ground, blockText: colors.ink }
    : { dark, bg: colors.ground, fg: colors.ink, soft: 'rgba(0,0,0,0.58)', hi: colors.ink, pop: colors.pop, block: colors.ink, blockText: colors.pop };
}

// Bild mittig beschnitten einsetzen, ohne Bild eine Fläche
function picture(ctx, image, x, y, w, h, fallback) {
  if (!image) {
    ctx.fillStyle = fallback;
    ctx.fillRect(x, y, w, h);
    return;
  }
  const scale = Math.max(w / image.width, h / image.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, w, h);
}

// Leinwand vorbereiten. Hell oder dunkel wechselt je Zeitraum und versetzt von Karte zu Karte, damit in einer Serie
// nie zwei gleiche hintereinander stehen und dieselbe Karte nächste Woche anders aussieht
function begin(canvas, info, art, index) {
  canvas.width = SIZE.width;
  canvas.height = SIZE.height;
  const ctx = canvas.getContext('2d');
  const s = scheme(cardColors(art.hue, art.tone), ((info.seed || 0) + index) % 2 === 1);
  ctx.fillStyle = s.bg;
  ctx.fillRect(0, 0, W, SIZE.height);
  mono(ctx, 700, 26);
  ctx.fillStyle = s.fg;
  ctx.textAlign = 'left';
  ctx.fillText('MX AUDIO', 72, 150);
  ctx.textAlign = 'right';
  ctx.fillText(info.periodShort, W - 72, 150);
  ctx.textAlign = 'left';
  return { ctx, s };
}

// Große Überschrift: auf dunklem Grund in der Gegenfarbe, auf hellem dunkel
function heading(ctx, s, lines, y = 330, size = 150) {
  ctx.fillStyle = s.dark ? s.pop : s.fg;
  font(ctx, 800, size);
  lines.forEach((line, i) => ctx.fillText(line, 64, y + i * size * 0.93));
}

// ── 1 · Minuten und Hörzeit pro Tag ──
export function drawMinutes(canvas, info, art = {}) {
  const { ctx, s } = begin(canvas, info, art, 0);
  font(ctx, 700, 58, false);
  ctx.fillStyle = s.fg;
  ctx.fillText('Deine Hörzeit', 72, 352);
  biggest(ctx, info.minutesText, W - 144, 360, 140);
  ctx.fillStyle = s.dark ? s.pop : s.fg;
  ctx.fillText(info.minutesText, 60, 715);
  font(ctx, 700, 74);
  ctx.fillStyle = s.fg;
  ctx.fillText(info.minutesText === '1' ? 'Minute gehört' : 'Minuten gehört', 72, 822);

  const days = info.days || [];
  const weekly = days.length <= 7;
  const base = 1565;
  const height = 465;
  const gap = weekly ? 22 : 8;
  const bar = (W - 144 - gap * (days.length - 1)) / Math.max(1, days.length);
  const most = Math.max(1, ...days.map((d) => d.minutes));
  const best = days.reduce((b, d, i) => (d.minutes > (days[b]?.minutes ?? -1) ? i : b), 0);
  font(ctx, 700, 38, false);
  ctx.fillStyle = s.fg;
  ctx.fillText('Hörzeit pro Tag', 72, 1000);
  days.forEach((day, i) => {
    const x = 72 + i * (bar + gap);
    if (day.later) {
      ctx.strokeStyle = s.soft;
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, base - 22, bar - 3, 20);
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = s.dark ? '#ffffff12' : '#00000012';
      ctx.fillRect(x, base - height, bar, height);
      const tall = Math.max(day.minutes > 0 ? 10 : 4, Math.round(height * (day.minutes / most)));
      const top = i === best && day.minutes > 0;
      ctx.fillStyle = top ? (s.dark ? s.pop : s.fg) : s.dark ? s.hi : 'rgba(0,0,0,0.28)';
      ctx.fillRect(x, base - tall, bar, tall);
      if (top || (weekly && day.minutes > 0)) {
        mono(ctx, 800, days.length > 10 ? 28 : 34);
        ctx.fillStyle = s.fg;
        const align = weekly ? 'center' : i > days.length / 2 ? 'right' : 'left';
        ctx.textAlign = align;
        ctx.fillText(weekly ? String(day.minutes) : day.minutesText, align === 'center' ? x + bar / 2 : align === 'left' ? x : x + bar, base - tall - 18);
        ctx.textAlign = 'left';
      }
    }
    if (days.length <= 10 || i === 0 || (i + 1) % 7 === 0 || i === best) {
      mono(ctx, i === best ? 800 : 600, 26);
      ctx.fillStyle = i === best ? s.fg : s.soft;
      ctx.textAlign = 'center';
      ctx.fillText(day.label.toUpperCase(), x + bar / 2, base + 44);
      ctx.textAlign = 'left';
    }
  });
  if (weekly && days.some((day) => day.later)) {
    ctx.strokeStyle = s.soft;
    ctx.setLineDash([8, 8]);
    ctx.lineWidth = 3;
    ctx.strokeRect(74, 1684, 33, 22);
    ctx.setLineDash([]);
    font(ctx, 600, 32, false);
    ctx.fillStyle = s.soft;
    ctx.fillText('Kommende Tage', 125, 1707);
  }
  return canvas;
}

// ── 2 · Top-Songs: Platz 1 mit riesiger Eins hinter dem Cover, darunter 2 bis 5 mit Balken nach Wiedergaben ──
export function drawTopSongs(canvas, info, art = {}) {
  const { ctx, s } = begin(canvas, info, art, 1);
  heading(ctx, s, ['Deine', 'Top-Songs']);
  const tracks = info.tracks.slice(0, 5);
  const images = art.tracks || [];
  const most = Math.max(1, ...tracks.map((t) => t.plays || 0));
  const first = tracks[0];
  if (first) {
    font(ctx, 800, 560);
    ctx.fillStyle = s.dark ? s.hi : 'rgba(0,0,0,0.85)';
    ctx.fillText('1', 34, 930);
    picture(ctx, images[0], 220, 560, 360, 360, s.soft);
    const textX = 620;
    const textW = W - textX - 72;
    font(ctx, 800, 60);
    ctx.fillStyle = s.fg;
    const lines = wrap(ctx, first.name, textW, 3);
    lines.forEach((l, i) => ctx.fillText(l, textX, 640 + i * 62));
    const below = 640 + lines.length * 62;
    font(ctx, 600, 32, false);
    ctx.fillStyle = s.soft;
    ctx.fillText(fit(ctx, first.sub || '', textW), textX, below + 2);
    mono(ctx, 700, 30);
    ctx.fillStyle = s.fg;
    ctx.fillText(`${first.plays}× gehört`, textX, below + 52);
    ctx.fillStyle = s.dark ? s.pop : s.fg;
    ctx.fillRect(textX, below + 74, textW, 10);
  }
  tracks.slice(1).forEach((track, i) => {
    const y = 980 + i * 168;
    picture(ctx, images[i + 1], 72, y, 140, 140, s.soft);
    font(ctx, 800, 72);
    ctx.fillStyle = s.dark ? s.hi : s.soft;
    ctx.fillText(String(i + 2), 240, y + 92);
    font(ctx, 800, 48);
    ctx.fillStyle = s.fg;
    ctx.fillText(fit(ctx, track.name, W - 330 - 72 - 110), 330, y + 64);
    font(ctx, 600, 30, false);
    ctx.fillStyle = s.soft;
    ctx.fillText(fit(ctx, track.sub || '', W - 330 - 72 - 110), 330, y + 108);
    mono(ctx, 700, 30);
    ctx.textAlign = 'right';
    ctx.fillStyle = s.fg;
    ctx.fillText(`${track.plays}×`, W - 72, y + 64);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = s.fg;
    ctx.fillRect(330, y + 128, (W - 330 - 72) * ((track.plays || 0) / most), 6);
    ctx.globalAlpha = 1;
  });
  return canvas;
}

// ── 3 · Top-Künstler: Platz 1 als großes Bild mit Namensblock, 2 bis 5 als Reihe kleiner Bilder ──
export function drawTopArtists(canvas, info, art = {}) {
  const { ctx, s } = begin(canvas, info, art, 2);
  heading(ctx, s, ['Deine', 'Top-Künstler']);
  const artists = info.artists.slice(0, 5);
  const images = art.artists || [];
  const first = artists[0];
  if (first) {
    picture(ctx, images[0], 72, 520, W - 144, 680, s.soft);
    font(ctx, 800, 100);
    const name = fit(ctx, first.name, W - 220);
    const w = ctx.measureText(name).width + 60;
    ctx.fillStyle = s.block;
    ctx.fillRect(72, 1150, w, 130);
    ctx.fillStyle = s.blockText;
    ctx.fillText(name, 102, 1250);
    mono(ctx, 700, 30);
    ctx.fillStyle = s.fg;
    const meta = [first.time, `${first.plays}×`].filter(Boolean).join(' · ');
    if (72 + w + 24 + ctx.measureText(meta).width < W - 72) ctx.fillText(meta, 72 + w + 24, 1236);
  }
  const rest = artists.slice(1);
  const size = (W - 144 - 3 * 28) / 4;
  rest.forEach((artist, i) => {
    const x = 72 + i * (size + 28);
    picture(ctx, images[i + 1], x, 1330, size, size, s.soft);
    font(ctx, 800, 44);
    ctx.fillStyle = s.dark ? s.hi : s.fg;
    ctx.fillText(String(i + 2), x, 1330 + size + 50);
    font(ctx, 700, 34);
    ctx.fillStyle = s.fg;
    ctx.fillText(fit(ctx, artist.name, size - 36), x + 34, 1330 + size + 50);
    font(ctx, 600, 26, false);
    ctx.fillStyle = s.soft;
    ctx.fillText(fit(ctx, artist.time || '', size), x, 1330 + size + 86);
  });
  return canvas;
}

// ── 4 · Hörzeiten: eine 24-Stunden-Uhr, jeder Strahl so lang wie die Musik in dieser Stunde, dazu der Hörtyp ──
export function drawClock(canvas, info, art = {}) {
  const { ctx, s } = begin(canvas, info, art, 3);
  const byHour = info.hours || new Array(24).fill(0);
  const most = Math.max(1, ...byHour);
  const peak = byHour.reduce((b, v, h) => (v > byHour[b] ? h : b), 0);
  font(ctx, 800, 150);
  heading(ctx, s, wrap(ctx, `Du bist ${info.listener || 'Hörer'}.`, W - 144, 2));

  const cx = W / 2;
  const cy = 1090;
  const inner = 130;
  const outer = 400;
  ctx.strokeStyle = s.soft;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, inner, 0, Math.PI * 2);
  ctx.stroke();
  for (let h = 0; h < 24; h += 1) {
    const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
    const len = Math.max(inner + 30, inner + 12 + (outer - inner - 12) * (byHour[h] / most));
    const hit = h === peak && byHour[h] > 0;
    ctx.strokeStyle = hit ? (s.dark ? s.pop : s.fg) : s.dark ? s.hi : 'rgba(0,0,0,0.3)';
    ctx.globalAlpha = byHour[h] > 0 ? 1 : 0.3;
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (inner + 14), cy + Math.sin(a) * (inner + 14));
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  mono(ctx, 700, 30);
  ctx.fillStyle = s.soft;
  ctx.textAlign = 'center';
  for (const h of [0, 6, 12, 18]) {
    const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(String(h), cx + Math.cos(a) * (outer + 50), cy + Math.sin(a) * (outer + 50) + 10);
  }
  // In der Mitte die stärkste Stunde
  font(ctx, 800, 110);
  ctx.fillStyle = s.fg;
  ctx.fillText(String(peak), cx, cy + 28);
  mono(ctx, 700, 24);
  ctx.fillStyle = s.soft;
  ctx.fillText('UHR', cx, cy + 66);
  ctx.textAlign = 'left';

  font(ctx, 700, 46, false);
  ctx.fillStyle = s.fg;
  (info.clockNotes || []).slice(0, 3).forEach((line, i) => ctx.fillText(fit(ctx, line, W - 144), 72, 1560 + i * 62));
  return canvas;
}

// ── 5 · Übersicht: Künstlerbild mit Treppe aus den Tagen, Listen, Minuten und Album. Die Karte zum Teilen ──
export function drawSummary(canvas, info, art = {}) {
  const { ctx, s } = begin(canvas, info, art, 4);
  const top = info.artists[0];
  const days = info.days || [];
  const stepTop = 700;
  const stepRange = 190;
  const step = (W - 72) / Math.max(1, days.length);
  const most = Math.max(1, ...days.map((d) => d.minutes));
  const bottom = (d) => stepTop + (d.later ? 0 : Math.round(stepRange * (d.minutes / most)));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(72, 190);
  ctx.lineTo(W, 190);
  if (days.length) {
    for (let i = days.length - 1; i >= 0; i -= 1) {
      ctx.lineTo(72 + (i + 1) * step, bottom(days[i]));
      ctx.lineTo(72 + i * step, bottom(days[i]));
    }
  } else {
    ctx.lineTo(W, stepTop + stepRange);
    ctx.lineTo(72, stepTop + stepRange);
  }
  ctx.closePath();
  ctx.clip();
  picture(ctx, (art.artists || [])[0] || art.album, 72, 190, W - 72, stepTop + stepRange - 190, s.soft);
  ctx.restore();
  // Tage nur bei der Woche beschriften (sieben Stufen); beim Monat spricht die Treppe für sich
  if (days.length <= 7) {
    mono(ctx, 700, 22);
    ctx.textAlign = 'center';
    days.forEach((d, i) => {
      ctx.fillStyle = d.later ? s.soft : s.fg;
      ctx.fillText(d.label.toUpperCase(), 72 + i * step + step / 2, bottom(d) + 32);
    });
    ctx.textAlign = 'left';
  }
  font(ctx, 800, 96);
  const name = fit(ctx, top?.name || info.tracks[0]?.name || '', W - 200);
  ctx.fillStyle = s.block;
  ctx.fillRect(72, 190, ctx.measureText(name).width + 56, 124);
  ctx.fillStyle = s.blockText;
  ctx.fillText(name, 100, 285);

  const colW = (W - 144 - 48) / 2;
  [
    ['Top-Künstler', info.artists.slice(0, 5).map((a) => a.name)],
    ['Top-Songs', info.tracks.slice(0, 5).map((t) => t.name)],
  ].forEach(([title, names], c) => {
    if (!names.length) return;
    const x = 72 + c * (colW + 48);
    font(ctx, 700, 32, false);
    ctx.fillStyle = s.soft;
    ctx.fillText(title, x, 1040);
    names.forEach((n, i) => {
      const y = 1108 + i * 70;
      font(ctx, 800, 48);
      ctx.fillStyle = s.fg;
      ctx.fillText(String(i + 1), x, y);
      font(ctx, 700, 48);
      ctx.fillText(fit(ctx, n, colW - 48), x + 44, y);
    });
  });

  ctx.fillStyle = s.soft;
  font(ctx, 700, 32, false);
  ctx.fillText('Minuten gehört', 72, 1500);
  if (info.albumName) ctx.fillText('Top-Album', 72 + colW + 48, 1500);
  ctx.fillStyle = s.fg;
  biggest(ctx, info.minutesText, colW, 170, 90, 800);
  ctx.fillText(info.minutesText, 66, 1650);
  if (!info.albumName) return canvas;
  const ax = 72 + colW + 48;
  picture(ctx, art.album, ax, 1526, 140, 140, s.soft);
  font(ctx, 800, 42);
  ctx.fillStyle = s.fg;
  ctx.fillText(fit(ctx, info.albumName || '', colW - 160), ax + 160, 1584);
  font(ctx, 600, 30, false);
  ctx.fillStyle = s.soft;
  ctx.fillText(fit(ctx, info.albumArtist || '', colW - 160), ax + 160, 1626);
  return canvas;
}

// Die Serie in Reihenfolge: Kennung, Name für Knöpfe und Dateinamen, Zeichnung
export const CARDS = [
  { id: 'minuten', name: 'Minuten', draw: drawMinutes },
  { id: 'songs', name: 'Top-Songs', draw: drawTopSongs },
  { id: 'kuenstler', name: 'Top-Künstler', draw: drawTopArtists },
  { id: 'hoerzeiten', name: 'Hörzeiten', draw: drawClock },
  { id: 'uebersicht', name: 'Übersicht', draw: drawSummary },
];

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
