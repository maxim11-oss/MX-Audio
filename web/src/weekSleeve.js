// Die Woche als Plattenhülle (Statistik → Woche → „Woche als Bild“, WeekSleeve.jsx). Ein Bild 1080 × 1920 (Story, 9:16) wie ein Foto
// von oben: eine Schallplatte ragt aus der Rückseite ihrer Hülle, das Etikett ist das Top-Album der Woche. Auf der Hülle
// steht die Woche wie eine Trackliste: Seite A die Top-Songs, Seite B die Top-Künstler, die Minuten als Aufkleber.
// Die Rillen der Platte haben fünf Pausen, so weit auseinander wie die Wiedergaben der fünf Songs von Seite A.
// Nur Zeichnen, keine Daten holen: Das macht WeekSleeve.jsx. Bilder müssen schon geladen sein (Leinwand nicht gesperrt).

export const SIZE = { width: 1080, height: 1920 };
// Bei Storys liegen oben (Profil, Fortschritt) und unten (Antwortfeld) Bedienelemente über dem Bild: Dort steht nur
// Deko (Platte oben, Rand der Hülle unten), alles Lesbare liegt dazwischen

const DISPLAY = "'Fraunces Variable', Georgia, serif";
const BODY = "'Instrument Sans Variable', system-ui, sans-serif";
const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

// Zufall mit festem Startwert: Dieselbe Woche sieht immer gleich aus (Rillen, Abnutzung, Körnung)
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Farben aus dem Farbton des Top-Covers. Ein graues Cover (tone 0) gibt ungefärbten Karton
function palette(hue = 30, tone = 0.6) {
  const sat = (n) => Math.round(n * Math.max(0.15, tone));
  return {
    table: `hsl(${hue} ${sat(22)}% 8%)`,
    tableLight: `hsl(${hue} ${sat(26)}% 15%)`,
    paper: `hsl(${hue} ${sat(34)}% 87%)`,
    paperDark: `hsl(${hue} ${sat(30)}% 78%)`,
    ink: `hsl(${hue} ${sat(45)}% 13%)`,
    faded: `hsl(${hue} ${sat(22)}% 36%)`,
    sticker: `hsl(${(hue + 180) % 360} ${Math.max(55, sat(80))}% 52%)`,
    stickerInk: `hsl(${(hue + 180) % 360} 60% 10%)`,
  };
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

// Feine Körnung über eine Fläche: einzelne helle und dunkle Punkte, wie Karton oder ein Foto
function grain(ctx, x, y, w, h, random, amount, alpha) {
  for (let i = 0; i < amount; i += 1) {
    ctx.fillStyle = random() > 0.5 ? `rgba(255,255,255,${alpha * random()})` : `rgba(0,0,0,${alpha * random()})`;
    ctx.fillRect(x + random() * w, y + random() * h, 1 + random() * 1.4, 1 + random() * 1.4);
  }
}

function table(ctx, colors, random) {
  const { width, height } = SIZE;
  ctx.fillStyle = colors.table;
  ctx.fillRect(0, 0, width, height);
  const light = ctx.createRadialGradient(width * 0.62, height * 0.18, 40, width * 0.5, height * 0.4, height * 0.9);
  light.addColorStop(0, colors.tableLight);
  light.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, width, height);
  grain(ctx, 0, 0, width, height, random, 14000, 0.06);
}

// Die Platte: schwarzes Vinyl, Rillen, fünf Pausen zwischen den Songs, Glanz und das Etikett mit dem Cover
function record(ctx, { cx, cy, radius }, label, tracks, colors, random) {
  const labelRadius = radius * 0.36;
  ctx.save();
  // Schatten auf den Tisch
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#0c0c0d';
  ctx.fill();
  ctx.restore();

  // Rillen von außen nach innen. Die Pausen liegen dort, wo ein Song endet (Breite nach Wiedergaben)
  const outer = radius - 10;
  const inner = labelRadius + 26;
  const plays = tracks.slice(0, 5).map((t) => Math.max(1, t.plays || 1));
  const total = plays.reduce((a, b) => a + b, 0) || 1;
  const gaps = [];
  let run = 0;
  for (const p of plays.slice(0, -1)) {
    run += p;
    gaps.push(outer - (outer - inner) * (run / total));
  }
  for (let r = inner; r <= outer; r += 1.6) {
    const gap = gaps.some((g) => Math.abs(g - r) < 3.2);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = gap ? "rgba(0,0,0,0.75)" : `rgba(255,255,255,${0.025 + random() * 0.03})`;
    ctx.lineWidth = gap ? 1.8 : 0.8;
    ctx.stroke();
  }
  // Auslaufrille und Rand
  ctx.beginPath();
  ctx.arc(cx, cy, outer + 4, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Glanz: zwei gegenüberliegende Lichtkeile wie unter einer Lampe
  if (ctx.createConicGradient) {
    const shine = ctx.createConicGradient(-0.6, cx, cy);
    const stops = [
      [0, 0],
      [0.06, 0.16],
      [0.12, 0],
      [0.5, 0],
      [0.56, 0.11],
      [0.62, 0],
      [1, 0],
    ];
    for (const [at, a] of stops) shine.addColorStop(at, `rgba(255,255,255,${a})`);
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.arc(cx, cy, inner - 8, 0, Math.PI * 2, true);
    ctx.fillStyle = shine;
    ctx.fill();
  }

  // Etikett: das Cover, rund geschnitten, mit hellem Rand und Mittelloch
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, labelRadius, 0, Math.PI * 2);
  ctx.clip();
  if (label) {
    ctx.drawImage(label, cx - labelRadius, cy - labelRadius, labelRadius * 2, labelRadius * 2);
  } else {
    ctx.fillStyle = colors.sticker;
    ctx.fillRect(cx - labelRadius, cy - labelRadius, labelRadius * 2, labelRadius * 2);
  }
  const fade = ctx.createRadialGradient(cx, cy, labelRadius * 0.6, cx, cy, labelRadius);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = fade;
  ctx.fillRect(cx - labelRadius, cy - labelRadius, labelRadius * 2, labelRadius * 2);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fillStyle = colors.table;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// Gezackter Aufkleber mit den Minuten, wie ein Hinweis-Sticker auf neuen Platten
function sticker(ctx, x, y, radius, info, colors) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.14);
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  const points = 28;
  for (let i = 0; i <= points * 2; i += 1) {
    const r = i % 2 ? radius : radius * 0.9;
    const a = (i / (points * 2)) * Math.PI * 2;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = colors.sticker;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.textAlign = 'center';
  ctx.fillStyle = colors.stickerInk;
  ctx.font = `600 17px ${MONO}`;
  ctx.fillText('DIESE WOCHE', 0, -radius * 0.36);
  let size = 64;
  ctx.font = `italic 800 ${size}px ${DISPLAY}`;
  while (ctx.measureText(info.minutesText).width > radius * 1.5 && size > 30) {
    size -= 2;
    ctx.font = `italic 800 ${size}px ${DISPLAY}`;
  }
  ctx.fillText(info.minutesText, 0, size * 0.32);
  ctx.font = `600 19px ${MONO}`;
  ctx.fillText('MINUTEN', 0, radius * 0.5);
  ctx.restore();
}

// Strichcode aus den Ziffern der Minuten und der Woche: sieht echt aus, bedeutet aber nichts
function barcode(ctx, x, y, height, digits, color) {
  const pattern = String(digits).replace(/\D/g, '').padEnd(12, '7').slice(0, 12);
  let at = x;
  const bar = (w, on) => {
    if (on) {
      ctx.fillStyle = color;
      ctx.fillRect(at, y, w, height);
    }
    at += w;
  };
  bar(2, true);
  bar(2, false);
  bar(2, true);
  for (const d of pattern) {
    const n = Number(d);
    bar(1 + (n % 3), true);
    bar(1 + ((n + 1) % 2) * 2, false);
    bar(1 + (n % 2) * 2, true);
    bar(2, false);
  }
  bar(2, true);
  bar(2, false);
  bar(2, true);
  ctx.font = `500 13px ${MONO}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.fillText(pattern.replace(/(\d)(\d{5})(\d{5})(\d)/, '$1 $2 $3 $4'), x, y + height + 18);
  return at - x;
}

// Eine Seite der Trackliste (A: Songs, B: Künstler)
function side(ctx, x, y, width, letter, title, rows, colors) {
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.ink;
  ctx.font = `800 30px ${DISPLAY}`;
  ctx.fillText(`Seite ${letter}`, x, y);
  const head = ctx.measureText(`Seite ${letter}`).width;
  ctx.font = `500 16px ${MONO}`;
  ctx.fillStyle = colors.faded;
  ctx.fillText(title.toUpperCase(), x + head + 18, y - 3);
  ctx.fillRect(x, y + 14, width, 2);
  rows.slice(0, 5).forEach((row, i) => {
    const top = y + 62 + i * 70;
    ctx.fillStyle = colors.faded;
    ctx.font = `600 18px ${MONO}`;
    ctx.fillText(`${letter}${i + 1}`, x, top);
    ctx.fillStyle = colors.ink;
    ctx.font = `700 31px ${BODY}`;
    ctx.fillText(fit(ctx, row.name, width - 48), x + 48, top);
    ctx.fillStyle = colors.faded;
    ctx.font = `500 19px ${MONO}`;
    const plays = `×${row.plays}`;
    const playsWidth = ctx.measureText(plays).width;
    ctx.textAlign = 'right';
    ctx.fillText(plays, x + width, top + 30);
    ctx.textAlign = 'left';
    ctx.font = `500 21px ${BODY}`;
    ctx.fillText(fit(ctx, row.sub || '', width - 48 - playsWidth - 16), x + 48, top + 30);
  });
}

// Hörzeit je Tag wie ein Pegel aus kleinen Strichen. Der stärkste Tag in der Farbe des Aufklebers, Tage, die noch
// kommen, nur als gestrichelte Grundlinie
function days(ctx, x, y, width, list, colors) {
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.faded;
  ctx.font = `500 16px ${MONO}`;
  ctx.fillText('HÖRZEIT MO–SO', x, y);
  const top = y + 22;
  const base = y + 118;
  const column = width / 7;
  const max = Math.max(1, ...list.map((d) => d.minutes));
  const best = list.reduce((b, d, i) => (d.minutes > (list[b]?.minutes ?? -1) ? i : b), 0);
  list.forEach((day, i) => {
    const left = x + i * column + 10;
    const barWidth = column - 20;
    if (day.later) {
      ctx.strokeStyle = colors.faded;
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(left, base);
      ctx.lineTo(left + barWidth, base);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const steps = Math.max(day.minutes > 0 ? 1 : 0, Math.round(((base - top) / 7) * (day.minutes / max)));
      ctx.fillStyle = i === best && day.minutes > 0 ? colors.sticker : colors.ink;
      for (let s = 0; s < steps; s += 1) ctx.fillRect(left, base - (s + 1) * 7 + 3, barWidth, 4);
      if (i === best && day.minutes > 0) {
        ctx.fillStyle = colors.ink;
        ctx.font = `700 17px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(`${day.minutesText}`, left + barWidth / 2, base - steps * 7 - 8);
      }
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = i === best && day.minutes > 0 ? colors.ink : colors.faded;
    ctx.font = `${i === best ? 700 : 500} 18px ${MONO}`;
    ctx.fillText(day.label, left + barWidth / 2, base + 26);
  });
  ctx.textAlign = 'left';
}

// Die Rückseite der Hülle mit der Woche als Trackliste. Die Hülle ragt unten aus dem Bild
function sleeve(ctx, box, info, colors, random) {
  const { x, y, w, h } = box;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(-0.018);
  ctx.translate(-w / 2, -h / 2);

  // Karton mit Schatten auf der Platte und dem Tisch
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = -6;
  ctx.fillStyle = colors.paper;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const paper = ctx.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, 'rgba(255,255,255,0.18)');
  paper.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  grain(ctx, 0, 0, w, h, random, 9000, 0.07);

  // Ringabrieb: die Platte hat sich über die Jahre durch den Karton gedrückt
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.52, w * 0.43, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 26;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.035)';
  ctx.lineWidth = 6;
  ctx.stroke();
  // Abgegriffene Kanten und die Öffnung oben
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 0, w, 5);

  const pad = 60;
  const inner = w - pad * 2;
  ctx.fillStyle = colors.ink;
  ctx.textAlign = 'left';
  ctx.font = `600 17px ${MONO}`;
  ctx.fillText('MX AUDIO · WOCHENPLATTE · STEREO', pad, 52);
  ctx.textAlign = 'right';
  ctx.fillText(info.catalog, w - pad, 52);
  ctx.fillRect(pad, 66, inner, 3);

  // Titel: die Kalenderwoche, riesig
  ctx.textAlign = 'left';
  ctx.font = `900 188px ${DISPLAY}`;
  ctx.fillText(`KW ${info.week}`, pad - 6, 236);
  ctx.font = `500 22px ${MONO}`;
  ctx.fillStyle = colors.faded;
  ctx.fillText(info.dates, pad, 284);
  ctx.fillStyle = colors.ink;
  ctx.font = `600 22px ${BODY}`;
  ctx.fillText(info.totals, pad, 318);

  sticker(ctx, w - pad - 112, 186, 128, info, colors);

  days(ctx, pad, 372, inner, info.days, colors);

  const column = (inner - 48) / 2;
  side(ctx, pad, 562, column, 'A', 'Top-Songs', info.tracks, colors);
  side(ctx, pad + column + 48, 562, column, 'B', 'Top-Künstler', info.artists, colors);

  // Fußzeile: Strichcode, Top-Album, Begleittext
  const foot = 990;
  ctx.fillStyle = colors.ink;
  ctx.fillRect(pad, foot - 34, inner, 2);
  const codeWidth = barcode(ctx, pad, foot - 14, 54, info.code, colors.ink);
  const textX = pad + codeWidth + 32;
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.ink;
  ctx.font = `600 15px ${MONO}`;
  ctx.fillText('ETIKETT', textX, foot);
  ctx.font = `italic 700 24px ${DISPLAY}`;
  ctx.fillText(fit(ctx, info.album, w - pad - textX), textX, foot + 28);
  ctx.font = `500 16px ${BODY}`;
  ctx.fillStyle = colors.faded;
  ctx.fillText(fit(ctx, info.notes.join('  ·  '), w - pad - textX), textX, foot + 54);
  ctx.restore();
}

// Ganzes Bild auf die Leinwand. info: siehe WeekSleeve.jsx (sleeveInfo), art: { label, hue, tone }
export function drawWeekSleeve(canvas, info, art = {}) {
  canvas.width = SIZE.width;
  canvas.height = SIZE.height;
  const ctx = canvas.getContext('2d');
  const random = seeded(info.week * 7919 + info.year);
  const colors = palette(art.hue, art.tone);
  table(ctx, colors, random);
  record(ctx, { cx: 570, cy: 430, radius: 450 }, art.label || null, info.tracks, colors, random);
  sleeve(ctx, { x: 40, y: 690, w: 1000, h: 1300 }, info, colors, random);
  return canvas;
}
