import { around, disc, image, mark, phase, pop, smooth, spring, TAU, times } from './draw.js';
import { fade, featureName, flare, gradient, line, sleeve } from './objects.js';

const white = '#fffaf7';
const dark = '#111119';
const labels = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

// Quadratische Bühne fürs Objekt und eigenes Schriftfeld. Im Hochformat sitzt das Motiv über der Schrift.
function stage({ w, H, wide, h, top }) {
  return {
    x: w * (wide ? .288 : .5), y: wide ? H * .515 : top + h * .329,
    d: Math.min(w * (wide ? .477 : .886), h * (wide ? .94 : .539)),
    cx: w * (wide ? .756 : .5), cy: wide ? H * .515 : top + h * .773,
    width: w * (wide ? .411 : .887),
    gap: Math.min(163, h * (wide ? .172 : .093)),
  };
}

function caption(f, lead, name, sub, extra) {
  const { ctx, ink, t } = f;
  const { cx, cy, width, gap } = stage(f);
  line(ctx, lead, cx, cy - gap * 1.06, width, 54, ink);
  featureName(ctx, name, cx, cy, width, gap * .855, false, phase(t, .45, 1.05));
  fade(ctx, smooth(t, .84, .57), () => {
    line(ctx, sub, cx, cy + gap, width, 47, ink, 710, 'center', 'normal');
    line(ctx, extra, cx, cy + gap + 63, width, 43, white, 600, 'center', 'normal');
  });
}

export function opening(f) {
  const { ctx, ink, info, wide, w, H, t } = f;
  const { x, d, cx, cy, width, gap } = stage(f);
  const week = info.kind === 'week';
  const size = Math.min(d * .28, 223);
  const yy = wide ? H / 2 : H * .365;
  const xx = wide ? x : w / 2;
  around(ctx, xx, yy, -.15 + .22 * (1 - pop(t, 0, 1.6)), () => {
    if (week) {
      line(ctx, info.short, 0, 0, d * .66, size * .72, white, 900, 'center', 'condensed');
    } else {
      mark(ctx, 0, 0, size * .69, white);
    }
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + t * .56;
      flare(ctx, Math.cos(a) * d * .46, Math.sin(a) * d * .389, 32 + 22 * Math.sin(i + t * 3));
    }
  });
  const base = wide ? cy : H * .736;
  fade(ctx, .66 + .34 * smooth(t, 0, .51), () => {
    line(ctx, info.title, cx, base - gap * .46, width, gap * .889, white, 900, 'center', 'expanded', phase(t, .2, 1));
    line(ctx, 'in Musik', cx, base + gap * .37, width, gap * .889, ink, 900, 'center', 'expanded', phase(t, .45, 1));
    line(ctx, week ? info.dates : info.dateText, cx, base + gap * 1.34, width, 46, ink, 650, 'center', 'normal');
  });
}

function calendar(f) {
  const { ctx, info: { days }, ink, t } = f;
  const { x, y, d } = stage(f);
  const max = days.values[days.peak];
  const step = d / 7.7;
  const rows = Math.ceil((days.offset + days.values.length) / 7);
  const start = y - rows * step * .47;
  const col = (index) => x + (index % 7 - 3) * step;
  labels.forEach((s, i) => line(ctx, s, col(i), start, step, 40, ink, 700));
  days.values.forEach((seconds, i) => {
    const k = spring(t, .36 + .023 * i, .8);
    const pos = days.offset + i;
    const px = col(pos), py = start + (1 + Math.floor(pos / 7)) * step * .94;
    const peak = days.peak === i;
    const r = step * (.21 + .22 * Math.sqrt(seconds / max)) * k;
    disc(ctx, peak ? ink : seconds ? '#456caa' : '#242634', px, py, Math.max(0, r));
    // Beim Aufspringen läuft um jeden Hörtag ein Ring nach außen, am stärksten Tag immer wieder.
    const ring = peak ? (t * .9) % 1 : phase(t, .42 + .023 * i, .7);
    if (seconds && k > 0 && ring > 0 && ring < 1) {
      ctx.beginPath();
      ctx.arc(px, py, step * (.3 + .32 * ring), 0, TAU);
      ctx.globalAlpha = 1 - ring;
      ctx.lineWidth = 4;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (peak) flare(ctx, px + .71 * r, py - .72 * r, 35);
    line(ctx, String(i + 1), px, py, step * .74, 40, peak ? dark : white, 780, 'center', 'normal');
  });
}

// Sieben Pegel aus der Woche bzw. den summierten Wochentagen des Jahres.
function tubes(f, values, peak) {
  const { ctx, ink, t } = f;
  const { x, y, d } = stage(f);
  const step = d / 7.7;
  const base = y + .285 * d;
  const max = Math.max(...values, 1);
  labels.forEach((s, i) => {
    const px = x + (i - 3) * step;
    const height = d * .7 * values[i] / max * Math.max(0, spring(t, .41 + i * .086, 1.5)) * (1 + .012 * Math.sin(t * 5 + i * 1.7));
    const r = step * .364;
    const color = i === peak ? ink : '#abb2d5';
    const fill = gradient(ctx, px - r, base, 2 * r, 0, [color, '#343648', color, white, color, '#54536a', color]);
    if (height) {
      ctx.beginPath();
      ctx.roundRect(px - r, base - height, 2 * r, height, r * .38);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.fillStyle = gradient(ctx, 0, base, 0, -height, ['#121216dd', '#12121622', '#12121600']);
      ctx.fill();
      // Blasen steigen in der Säule auf, im stärksten Tag dichter und schneller.
      const lively = i === peak ? 15 : 7;
      for (let j = 0; j < lively; j++) {
        const u = (j * .618034 + t * (i === peak ? .42 : .2) * (1 + j % 3 * .3)) % 1;
        ctx.globalAlpha = .75 * Math.sin(u * Math.PI);
        disc(ctx, white, px + r * .62 * Math.sin(j * 5.1 + t * 1.6), base - u * height, 2.5 + j % 4 * 1.7);
      }
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.ellipse(px, base - height + r * .25, r, r * .28, 0, 0, TAU);
      ctx.fillStyle = color;
      ctx.fill();
    } else disc(ctx, '#605874', px, base - 5, 6);
    if (i === peak) flare(ctx, px - r * .49, base - height, 48 + 20 * Math.sin(t * 4));
    line(ctx, s, px, base + step * .55, step, 43, i === peak ? ink : white, 810);
  });
}

export function days(f) {
  const { days, daysLead, weekday } = f.info;
  const { ctx } = f;
  const { x, y, d } = stage(f);
  // Die Konturen dürfen auch im 2D-Ersatz nie hinter den Kalenderzahlen aufleuchten.
  ctx.beginPath();
  ctx.roundRect(x - d * .474, y - d * .463, d * .948, d * .926, d * .102);
  ctx.fillStyle = '#121216ef';
  ctx.fill();
  if (f.info.kind === 'month') calendar(f);
  else tubes(f, days?.values || weekday.values, days ? days.peak : weekday.index);
  if (days) caption(f, daysLead, days.day, days.date, days.duration + ' Musik');
  else caption(f, weekday.lead, weekday.label, weekday.text, weekday.month);
}

export function clock(f) {
  const { ctx, ink, info, t } = f;
  const { x, y, d } = stage(f);
  const r = d * .456;
  const high = Math.max(...info.hours);
  const k = pop(t, .42, 1.6);
  around(ctx, x, y, 0, () => {
    disc(ctx, '#101019', 0, 0, r);
    for (let i = 0; i < 120; i++) {
      const a = i / 120 * TAU - TAU / 4;
      const big = i % 5 === 0;
      const dx = Math.cos(a), dy = Math.sin(a);
      const hour = i / 5;
      if (big) {
        ctx.beginPath();
        ctx.arc(0, 0, r * .631, a - .097, a + .097);
        ctx.strokeStyle = hour === info.peak ? ink : '#908fe0';
        ctx.lineWidth = 2 + r * .26 * k * info.hours[hour] / high;
        ctx.stroke();
        if (hour % 3 === 0) line(ctx, String(hour).padStart(2, '0'), r * .853 * dx, r * .853 * dy, 81, 40, white, 700, 'center', 'normal');
      }
      disc(ctx, big ? white : '#707089', r * .975 * dx, r * .975 * dy, big ? 5 : 2);
    }
    const a = (info.peak / 24 * k - .25) * TAU;
    const px = r * .63 * Math.cos(a), py = r * .63 * Math.sin(a);
    // Der Zeiger zieht einen Lichtschweif hinter sich her.
    const swing = (1 - phase(t, .42, 1.9)) * TAU * .42 * k + .16;
    for (let i = 0; i < 26; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, r * .6, a - swing * (i + 1) / 26, a - swing * i / 26 + .006);
      ctx.globalAlpha = .55 * (1 - i / 26) ** 2;
      ctx.strokeStyle = ink;
      ctx.lineWidth = r * .1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-px * .17, -py * .17);
    ctx.lineTo(px, py);
    ctx.stroke();
    disc(ctx, ink, 0, 0, 19);
    disc(ctx, dark, 0, 0, 8);
    flare(ctx, px, py, 53);
  });
  caption(f, info.listenerLead, info.listener, info.peakText);
}

export function album(f) {
  const { ctx, info, art, t, ink } = f;
  const { x, y, d } = stage(f);
  const { name, artist, plays } = info.album;
  const size = d * .658;
  const slide = pop(t, .56, info.kind === 'week' ? 1 : 1.54);
  around(ctx, x, y, -.127 + .036 * Math.sin(t * 1.4), () => {
    const r = size * .491;
    // Schall läuft als Ringe von der Platte weg.
    for (let i = 0; i < 5; i++) {
      const u = (t * .38 + i / 5) % 1;
      ctx.beginPath();
      ctx.arc(size * .222 * slide, 0, r * (1 + .42 * u), -1.15, 1.15);
      ctx.globalAlpha = (1 - u) * .8 * slide;
      ctx.strokeStyle = i % 2 ? ink : white;
      ctx.lineWidth = 2 + 7 * (1 - u);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    around(ctx, size * .222 * slide, 0, .8 * t, () => {
      disc(ctx, '#e1d8d1', 0, 0, r + 2);
      const gloss = ctx.createConicGradient(0, 0, 0);
      const cd = info.kind === 'month';
      const colors = cd ? ['#6c647a', '#ebefff', '#91e6f4', '#8182b2', '#ffd6da', '#fffcb6', '#96ffc9', '#fbf4ff', '#6c647a']
        : ['#0c0b10', '#757689', '#1d1b24', '#101019', '#555262', '#16151b', '#0c0b10'];
      colors.forEach((v, i) => gloss.addColorStop(i / (colors.length - 1), v));
      disc(ctx, gloss, 0, 0, r);
      for (let i = 0; i < (cd ? 4 : 48); i++) {
        ctx.beginPath();
        ctx.arc(0, 0, r * (.41 + i * .012), 0, TAU);
        ctx.strokeStyle = i % 9 ? '#ffffff2a' : '#050609';
        ctx.lineWidth = i % 9 ? 1.35 : 4;
        ctx.stroke();
      }
      disc(ctx, ink, 0, 0, r * .382);
      image(ctx, art.album, 0, 0, r * .689, true);
      disc(ctx, '#181820', 0, 0, r * .05);
    });
    sleeve(ctx, art.album, -size * .221 * slide, 0, size, -.052, .5 + .5 * Math.cos(t * 2));
    flare(ctx, -size * .697, -size * .474, 48);
  });
  caption(f, info.albumLead, name, artist, times(plays));
}

export function topTitle(f) {
  const { ctx, info, t, art } = f;
  const { x, y, d } = stage(f);
  const month = info.kind === 'month';
  const open = pop(t, .34, month ? 1.6 : 1.18);
  const stack = info.tracks.slice(0, month ? 5 : 3);
  for (let i = stack.length - 1; i >= 0; i--) {
    const side = i % 2 ? 1 : -1;
    const shift = side * Math.ceil(i / 2) * open;
    const size = d * (i ? .448 : .696);
    sleeve(ctx, art.tracks[i], x + d * shift * (month ? .113 : .21), y + d * (i ? -.092 : .045), size,
      i ? shift * .246 : -.066 + .044 * Math.sin(t * 2), .5 + .5 * Math.sin(t * 2 + i));
  }
  const track = stack[0];
  caption(f, info.songLead, track.name, track.sub, times(track.plays));
}

export function portrait(f) {
  const { ctx, info, t, ink, art } = f;
  const { x, y, d } = stage(f);
  const month = info.kind === 'month';
  const k = pop(t, .3, 1.28);
  const diameter = d * (.59 + .098 * k);
  for (let j = 0; j < 3; j++) {
    ctx.beginPath();
    ctx.ellipse(x, y, d * (.41 + j * .045), d * .357, t * .5 + j, 0, TAU);
    ctx.lineWidth = 2;
    ctx.strokeStyle = ink + '99';
    ctx.stroke();
  }
  // Ein Kranz aus Pegeln tanzt um das Bild.
  ctx.beginPath();
  for (let i = 0; i < 120; i++) {
    const a = i * TAU / 120 + t * .12;
    const beat = Math.abs(Math.sin(i * .55 + t * 3.1) * Math.sin(i * .21 - t * 2.2));
    const from = diameter * .535, to = from + d * (.012 + .068 * beat) * k;
    ctx.moveTo(x + from * Math.cos(a), y + from * Math.sin(a));
    ctx.lineTo(x + to * Math.cos(a), y + to * Math.sin(a));
  }
  ctx.lineWidth = 5;
  ctx.strokeStyle = ink;
  ctx.stroke();
  disc(ctx, ink, x, y, diameter * .511);
  image(ctx, art.hero, x, y, diameter, true);
  if (month) {
    info.artists.slice(1).forEach((_, i) => {
      const a = i * TAU / 4 + .25 * t;
      const px = x + d * .427 * Math.cos(a) * k, py = y + d * .427 * Math.sin(a) * k;
      disc(ctx, ink, px, py, d * .097);
      image(ctx, art.artists[i + 1], px, py, d * .183, true);
    });
  }
  flare(ctx, x - .26 * d, y - .234 * d, 72);
  const first = info.artists[0];
  caption(f, info.artistLead, first.name, first.time || times(first.plays), first.time && times(first.plays));
}

export function streak(f) {
  const { ctx, info: { streak }, t, ink, wide, w, H } = f;
  const x = w / 2, y = H / 2;
  const unit = Math.min(w * .24, H * .232);
  const progress = pop(t, .34, 2.36);
  // Ein Lichtpunkt pro Tag der Serie, innen an der umlaufenden Doppelschleife.
  for (let i = 0; i < streak.length; i++) {
    const u = (i + .5) / streak.length;
    const a = u * TAU - TAU * .25;
    const r = 1 + .057 * Math.sin(4 * a + t);
    const px = x + w * (wide ? .345 : .435) * r * Math.cos(a);
    const py = y + H * (wide ? .364 : .258) * r * Math.sin(a);
    // Ein Lichtpuls läuft durch die Kette und lässt jeden Punkt kurz anschwellen.
    const pulse = u <= progress ? Math.max(0, 1 - 7 * Math.abs(((t * .45 - u) % 1 + 1) % 1 - .5) * 1.3) : 0;
    disc(ctx, u <= progress ? pulse > .4 ? white : ink : '#414f53', px, py, Math.min(17, 4 + 135 / streak.length) * (1 + .75 * pulse));
    if (i === Math.floor(progress * (streak.length - 1))) flare(ctx, px, py, 62);
  }
  const width = w * (wide ? .56 : .734);
  line(ctx, streak.lead, x, y - unit * .987, width, 51, ink);
  line(ctx, String(Math.round(streak.length * progress)), x, y - unit * .21, width, unit * 1.06, white, 900);
  line(ctx, 'Tage in Folge', x, y + unit * .43, width, 76, ink, 900, 'center', 'expanded', phase(t, .8, 1));
  line(ctx, streak.from + ' bis ' + streak.to, x, y + unit * .935, width, 43, white, 620, 'center', 'normal');
}

export function genre({ ctx, w, H, wide, ink, t, info }) {
  const size = Math.min(w * .223, H * .205);
  const width = w * (wide ? .697 : .901);
  const y = H * .523;
  line(ctx, info.genreLead, w / 2, y - size * .94, width, 58, ink);
  const k = pop(t, .38, 1.54);
  around(ctx, w / 2, y + 23, 0, () => {
    ctx.scale(.68 + .32 * k, 1);
    // Die Schrift wirft farbige Echos, die mit der Musik auseinanderlaufen.
    for (let i = 7; i > 0; i--) {
      ctx.save();
      const far = i * (9 + 5 * Math.sin(t * 2.4 - i * .45)) * k;
      ctx.translate(0, far);
      ctx.globalAlpha *= .5 * (1 - i / 9);
      featureName(ctx, info.genre, 0, 0, width, size, false, 1, ['#ff8095', '#ffc790', '#bacc6a', '#49d5a5', '#4c8cff', '#bb376b', '#481e3c'][i - 1]);
      ctx.restore();
    }
    ctx.shadowColor = '#883e79';
    ctx.shadowOffsetY = 7;
    featureName(ctx, info.genre, 0, 0, width, size, false, phase(t, .4, 1.15));
  });
}
