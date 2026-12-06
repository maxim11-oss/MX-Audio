// Die Woche als Plattenhülle (Statistik → Woche → „Woche als Bild“, WeekSleeve.jsx). Ein Bild 1080 × 1920 (Story, 9:16) wie ein Foto
// von oben: eine farbige Schallplatte ragt aus der Rückseite ihrer Hülle, das Etikett ist das Top-Album der Woche, dahinter
// liegt dasselbe Cover groß und unscharf als Licht. Auf der Hülle steht die Woche wie eine Trackliste: groß der Song der
// Woche (A1), darunter Seite A die weiteren Top-Songs, Seite B die Top-Künstler, die Minuten als Aufkleber.
// Die Rillen der Platte haben fünf Pausen, so weit auseinander wie die Wiedergaben der fünf Top-Songs.
// Nur Zeichnen, keine Daten holen: Das macht WeekSleeve.jsx. Bilder müssen schon geladen sein (Leinwand nicht gesperrt).
// Schriftgrößen sind auf das Handy ausgelegt: Das Bild wird dort rund 360 px breit gezeigt, also gut ein Drittel.

export const SIZE = { width: 1080, height: 1920 };
// Bei Storys liegen oben (Profil, Fortschritt, ~220 px) und unten (Antwortfeld, ~240 px) Bedienelemente über dem Bild:
// Dort steht nur Deko (Platte oben, Rand der Hülle unten), alles Lesbare liegt dazwischen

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

// Farben aus dem Farbton des Top-Covers. Ein graues Cover (tone 0) gibt ungefärbten Karton und schwarzes Vinyl
function palette(hue = 30, tone = 0.6) {
  const sat = (n) => Math.round(n * Math.max(0.15, tone));
  const grey = tone < 0.12;
  return {
    table: `hsl(${hue} ${sat(30)}% 7%)`,
    tableLight: `hsl(${hue} ${sat(45)}% 18%)`,
    paper: `hsl(${hue} ${sat(38)}% 88%)`,
    ink: `hsl(${hue} ${sat(50)}% 11%)`,
    faded: `hsl(${hue} ${sat(24)}% 34%)`,
    sticker: `hsl(${(hue + 180) % 360} ${Math.max(60, sat(85))}% 54%)`,
    stickerInk: `hsl(${(hue + 180) % 360} 60% 10%)`,
    // Farbiges Vinyl: dunkel und satt in der Coverfarbe, nach außen fast schwarz
    vinyl: grey ? '#121214' : `hsl(${hue} ${Math.max(45, sat(80))}% 24%)`,
    vinylEdge: grey ? '#070708' : `hsl(${hue} ${Math.max(40, sat(70))}% 9%)`,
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

// Schrift so weit verkleinern, bis der Text in die Breite passt (für kurze, wichtige Zeilen statt „…“)
function shrink(ctx, text, width, size, min, font) {
  let at = size;
  ctx.font = font(at);
  while (ctx.measureText(text).width > width && at > min) {
    at -= 2;
    ctx.font = font(at);
  }
  return at;
}

// Feine Körnung über eine Fläche: einzelne helle und dunkle Punkte, wie Karton oder ein Foto
function grain(ctx, x, y, w, h, random, amount, alpha) {
  for (let i = 0; i < amount; i += 1) {
    ctx.fillStyle = random() > 0.5 ? `rgba(255,255,255,${alpha * random()})` : `rgba(0,0,0,${alpha * random()})`;
    ctx.fillRect(x + random() * w, y + random() * h, 1 + random() * 1.4, 1 + random() * 1.4);
  }
}

// Hintergrund: das Top-Cover riesig und unscharf wie farbiges Licht, nach unten dunkel. Ohne Cover (oder wo die
// Leinwand keinen Weichzeichner kennt, ältere Safari) ein dunkler Tisch mit Lichtfleck
function backdrop(ctx, colors, label, random) {
  const { width, height } = SIZE;
  ctx.fillStyle = colors.table;
  ctx.fillRect(0, 0, width, height);
  let lit = false;
  if (label && 'filter' in ctx) {
    ctx.save();
    ctx.filter = 'blur(70px) saturate(1.5)';
    ctx.globalAlpha = 0.85;
    ctx.drawImage(label, -380, -260, 1840, 1840);
    ctx.restore();
    lit = ctx.filter !== undefined;
  }
  if (!lit) {
    const light = ctx.createRadialGradient(width * 0.62, height * 0.16, 40, width * 0.5, height * 0.4, height * 0.9);
    light.addColorStop(0, colors.tableLight);
    light.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, width, height);
  }
  // Abdunkeln: oben leicht (Platte bleibt farbig), unten stark (Hülle steht davor)
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, 'rgba(0,0,0,0.25)');
  shade.addColorStop(0.45, 'rgba(0,0,0,0.5)');
  shade.addColorStop(1, 'rgba(0,0,0,0.85)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  const vignette = ctx.createRadialGradient(width / 2, height * 0.3, height * 0.2, width / 2, height * 0.4, height * 0.75);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
  grain(ctx, 0, 0, width, height, random, 22000, 0.08);
}

// Die Platte: farbiges Vinyl, Rillen, fünf Pausen zwischen den Songs, harter Glanz und das Etikett mit dem Cover
function record(ctx, { cx, cy, radius }, label, tracks, colors, random) {
  const labelRadius = radius * 0.34;
  ctx.save();
  // Schatten und ein Hauch Schein in der Coverfarbe
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 80;
  ctx.shadowOffsetY = 30;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  const body = ctx.createRadialGradient(cx, cy, labelRadius, cx, cy, radius);
  body.addColorStop(0, colors.vinyl);
  body.addColorStop(0.75, colors.vinyl);
  body.addColorStop(1, colors.vinylEdge);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.restore();

  // Rillen von außen nach innen. Die Pausen liegen dort, wo ein Song endet (Breite nach Wiedergaben)
  const outer = radius - 12;
  const inner = labelRadius + 30;
  const plays = tracks.slice(0, 5).map((t) => Math.max(1, t.plays || 1));
  const total = plays.reduce((a, b) => a + b, 0) || 1;
  const gaps = [];
  let run = 0;
  for (const p of plays.slice(0, -1)) {
    run += p;
    gaps.push(outer - (outer - inner) * (run / total));
  }
  for (let r = inner; r <= outer; r += 1.7) {
    const gap = gaps.some((g) => Math.abs(g - r) < 3.6);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = gap ? 'rgba(0,0,0,0.7)' : `rgba(255,255,255,${0.03 + random() * 0.035})`;
    ctx.lineWidth = gap ? 2.2 : 0.8;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, outer + 5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Glanz: zwei harte, gegenüberliegende Lichtkeile wie unter einer Studiolampe
  if (ctx.createConicGradient) {
    const shine = ctx.createConicGradient(-0.7, cx, cy);
    const stops = [
      [0, 0],
      [0.045, 0.32],
      [0.07, 0.08],
      [0.11, 0],
      [0.5, 0],
      [0.545, 0.2],
      [0.57, 0.05],
      [0.61, 0],
      [1, 0],
    ];
    for (const [at, a] of stops) shine.addColorStop(at, `rgba(255,255,255,${a})`);
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.arc(cx, cy, inner - 10, 0, Math.PI * 2, true);
    ctx.fillStyle = shine;
    ctx.fill();
  }

  // Etikett: das Cover, rund geschnitten und leicht gedreht, mit Rand und Mittelloch
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, labelRadius, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-0.22);
  if (label) {
    ctx.drawImage(label, -labelRadius, -labelRadius, labelRadius * 2, labelRadius * 2);
  } else {
    ctx.fillStyle = colors.sticker;
    ctx.fillRect(-labelRadius, -labelRadius, labelRadius * 2, labelRadius * 2);
  }
  ctx.rotate(0.22);
  const fade = ctx.createRadialGradient(0, 0, labelRadius * 0.55, 0, 0, labelRadius);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,0.32)');
  ctx.fillStyle = fade;
  ctx.fillRect(-labelRadius, -labelRadius, labelRadius * 2, labelRadius * 2);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, labelRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, Math.PI * 2);
  ctx.fillStyle = colors.table;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// Gezackter Aufkleber mit den Minuten, wie ein Hinweis-Sticker auf neuen Platten
function sticker(ctx, x, y, radius, info, colors) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.16);
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  ctx.beginPath();
  const points = 30;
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
  ctx.font = `700 21px ${MONO}`;
  ctx.fillText('DIESE WOCHE', 0, -radius * 0.38);
  const size = shrink(ctx, info.minutesText, radius * 1.55, 84, 36, (s) => `italic 800 ${s}px ${DISPLAY}`);
  ctx.fillText(info.minutesText, 0, size * 0.34);
  ctx.font = `700 23px ${MONO}`;
  ctx.fillText('MINUTEN', 0, radius * 0.52);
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
  ctx.font = `500 14px ${MONO}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.fillText(pattern.replace(/(\d)(\d{5})(\d{5})(\d)/, '$1 $2 $3 $4'), x, y + height + 20);
  return at - x;
}

// Der Song der Woche (A1) groß über die ganze Breite, wie der Titelsong einer Platte
function hero(ctx, x, y, width, track, colors) {
  if (!track) return;
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.faded;
  ctx.font = `700 20px ${MONO}`;
  ctx.fillText('A1 · SONG DER WOCHE', x, y);
  ctx.fillStyle = colors.ink;
  const name = fit(ctx, track.name, width);
  shrink(ctx, name, width, 92, 54, (s) => `italic 900 ${s}px ${DISPLAY}`);
  ctx.fillText(fit(ctx, track.name, width), x - 3, y + 88);
  ctx.font = `600 28px ${BODY}`;
  ctx.fillStyle = colors.ink;
  const plays = `${track.plays}× gehört`;
  ctx.fillText(fit(ctx, `${track.sub || ''}  ·  ${plays}`, width), x, y + 132);
}

// Eine Seite der Trackliste (A: weitere Songs, B: Künstler)
function side(ctx, x, y, width, letter, first, title, rows, colors) {
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.ink;
  ctx.font = `800 36px ${DISPLAY}`;
  ctx.fillText(`Seite ${letter}`, x, y);
  const head = ctx.measureText(`Seite ${letter}`).width;
  ctx.font = `600 18px ${MONO}`;
  ctx.fillStyle = colors.faded;
  ctx.fillText(fit(ctx, title.toUpperCase(), width - head - 16), x + head + 16, y - 4);
  ctx.fillStyle = colors.ink;
  ctx.fillRect(x, y + 16, width, 3);
  rows.forEach((row, i) => {
    const top = y + 70 + i * 84;
    ctx.fillStyle = colors.faded;
    ctx.font = `700 20px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${letter}${first + i}`, x, top - 2);
    ctx.fillStyle = colors.ink;
    ctx.font = `700 36px ${BODY}`;
    ctx.fillText(fit(ctx, row.name, width - 52), x + 52, top);
    ctx.fillStyle = colors.faded;
    ctx.font = `600 22px ${MONO}`;
    const plays = `×${row.plays}`;
    const playsWidth = ctx.measureText(plays).width;
    ctx.textAlign = 'right';
    ctx.fillText(plays, x + width, top + 34);
    ctx.textAlign = 'left';
    ctx.font = `500 25px ${BODY}`;
    ctx.fillText(fit(ctx, row.sub || '', width - 52 - playsWidth - 14), x + 52, top + 34);
  });
}

// Hörzeit je Tag wie ein Pegel aus kleinen Strichen. Der stärkste Tag in der Farbe des Aufklebers, Tage, die noch
// kommen, nur als gestrichelte Grundlinie
function days(ctx, x, y, width, list, colors) {
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.faded;
  ctx.font = `700 20px ${MONO}`;
  ctx.fillText('HÖRZEIT MO–SO', x, y);
  const top = y + 30;
  const base = y + 132;
  const column = width / 7;
  const max = Math.max(1, ...list.map((d) => d.minutes));
  const best = list.reduce((b, d, i) => (d.minutes > (list[b]?.minutes ?? -1) ? i : b), 0);
  list.forEach((day, i) => {
    const left = x + i * column + 9;
    const barWidth = column - 18;
    if (day.later) {
      ctx.strokeStyle = colors.faded;
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(left, base);
      ctx.lineTo(left + barWidth, base);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const steps = Math.max(day.minutes > 0 ? 1 : 0, Math.round(((base - top) / 8) * (day.minutes / max)));
      ctx.fillStyle = i === best && day.minutes > 0 ? colors.sticker : colors.ink;
      for (let s = 0; s < steps; s += 1) ctx.fillRect(left, base - (s + 1) * 8 + 3, barWidth, 5);
      if (i === best && day.minutes > 0) {
        ctx.fillStyle = colors.ink;
        ctx.font = `700 21px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(`${day.minutesText}`, left + barWidth / 2, base - steps * 8 - 8);
      }
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = i === best && day.minutes > 0 ? colors.ink : colors.faded;
    ctx.font = `${i === best ? 800 : 600} 22px ${MONO}`;
    ctx.fillText(day.label, left + barWidth / 2, base + 32);
  });
  ctx.textAlign = 'left';
}

// Die Rückseite der Hülle mit der Woche als Trackliste. Die Hülle ragt unten aus dem Bild
function sleeve(ctx, box, info, colors, random) {
  const { x, y, w, h } = box;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(-0.022);
  ctx.translate(-w / 2, -h / 2);

  // Karton mit Schatten auf der Platte und dem Hintergrund
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = -10;
  ctx.fillStyle = colors.paper;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const paper = ctx.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, 'rgba(255,255,255,0.2)');
  paper.addColorStop(1, 'rgba(0,0,0,0.1)');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  grain(ctx, 0, 0, w, h, random, 11000, 0.07);

  // Ringabrieb: die Platte hat sich über die Jahre durch den Karton gedrückt
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.42, w * 0.44, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 28;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.035)';
  ctx.lineWidth = 6;
  ctx.stroke();
  // Abgegriffene Kanten und die Öffnung oben
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(0, 0, w, 6);

  const pad = 52;
  const inner = w - pad * 2;
  ctx.fillStyle = colors.ink;
  ctx.textAlign = 'left';
  ctx.font = `700 19px ${MONO}`;
  ctx.fillText(`MX AUDIO · WOCHENPLATTE · ${info.catalog}`, pad, 54);
  ctx.fillRect(pad, 70, inner, 4);

  // Titel: die Kalenderwoche, riesig; rechts bleibt Platz für den Aufkleber
  ctx.textAlign = 'left';
  shrink(ctx, `KW ${info.week}`, inner - 250, 232, 150, (s) => `900 ${s}px ${DISPLAY}`);
  ctx.fillText(`KW ${info.week}`, pad - 8, 270);
  ctx.font = `600 25px ${MONO}`;
  ctx.fillStyle = colors.faded;
  ctx.fillText(info.dates, pad, 318);
  ctx.fillStyle = colors.ink;
  ctx.font = `700 27px ${BODY}`;
  ctx.fillText(fit(ctx, info.totals, inner), pad, 358);


  hero(ctx, pad, 430, inner, info.tracks[0], colors);
  ctx.fillStyle = colors.ink;
  ctx.fillRect(pad, 594, inner, 2);

  days(ctx, pad, 646, inner, info.days, colors);

  const column = (inner - 44) / 2;
  side(ctx, pad, 880, column, 'A', 2, 'Top-Songs', info.tracks.slice(1, 5), colors);
  side(ctx, pad + column + 44, 880, column, 'B', 1, 'Top-Künstler', info.artists.slice(0, 4), colors);

  // Fußzeile: Strichcode, Top-Album, Begleittext
  const foot = 1306;
  ctx.fillStyle = colors.ink;
  ctx.fillRect(pad, foot - 40, inner, 3);
  const codeWidth = barcode(ctx, pad, foot - 16, 62, info.code, colors.ink);
  const textX = pad + codeWidth + 30;
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.faded;
  ctx.font = `700 17px ${MONO}`;
  ctx.fillText('ETIKETT', textX, foot);
  ctx.fillStyle = colors.ink;
  ctx.font = `italic 700 29px ${DISPLAY}`;
  ctx.fillText(fit(ctx, info.album, w - pad - textX), textX, foot + 34);
  ctx.font = `500 20px ${BODY}`;
  ctx.fillStyle = colors.faded;
  ctx.fillText(fit(ctx, info.notes.join('  ·  '), w - pad - textX), textX, foot + 64);
  // Der Aufkleber zuletzt: Er klebt über der Oberkante der Hülle und ragt auf die Platte
  sticker(ctx, w - pad - 112, 34, 150, info, colors);
  ctx.restore();
}

// Ganzes Bild auf die Leinwand. info: siehe WeekSleeve.jsx (sleeveInfo), art: { label, hue, tone }
export function drawWeekSleeve(canvas, info, art = {}) {
  canvas.width = SIZE.width;
  canvas.height = SIZE.height;
  const ctx = canvas.getContext('2d');
  const random = seeded(info.week * 7919 + info.year);
  const colors = palette(art.hue, art.tone);
  backdrop(ctx, colors, art.label || null, random);
  record(ctx, { cx: 610, cy: 300, radius: 500 }, art.label || null, info.tracks, colors, random);
  sleeve(ctx, { x: 34, y: 420, w: 1012, h: 1560 }, info, colors, random);
  return canvas;
}
