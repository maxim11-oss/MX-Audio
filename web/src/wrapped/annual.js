import { count } from '../format.js';
import { around, disc, image, mark, mix, phase, pop, smooth, spring, TAU, times } from './draw.js';
import { artistCard, fade, featureName, flare, line, odometer, packet, sleeve } from './objects.js';
import { plain } from './type.js';

const year = (info) => info.dateText.match(/\d{4}/g)?.at(-1) || '';
const white = '#faf9f7';

export function intro({ ctx, w, H, wide, info, ink, t }) {
  const x = w * (wide ? .72 : .5), y = H * (wide ? .5 : .394);
  const r = (wide ? Math.min(449, w * .238) : Math.min(436, H * .203)) * (.76 + .24 * smooth(t, 0, 1));
  // Staub in zwei Umlaufbahnen, nach hinten von der Kugel verdeckt.
  ctx.save();
  if (wide) {
    ctx.beginPath();
    ctx.rect(.459 * w, 0, w, H);
    ctx.clip();
  }
  around(ctx, x, y, -.36, () => {
    for (let i = 1; i < 180; i++) {
      const a = i * 2.4 + t * (.17 + i % 4 * .04);
      const dx = Math.cos(a) * r * (1.09 + .65 * Math.sin(i * 53) ** 2);
      const dy = Math.sin(a) * r * (.32 + .23 * Math.cos(i * 6.7));
      if (dx * dx + dy * dy < r * r) continue;
      disc(ctx, i % 3 ? '#c1dfff77' : '#ffedca', dx, dy, 1 + (i % 5) * .55);
    }
    for (let i = 0; i < 3; i++) {
      const rx = r * (1.33 + .07 * i), ry = r * (.23 + .035 * i);
      const a = i * 2.4 + t * .89;
      ctx.strokeStyle = ['#b2cfff55', '#d2f8f5aa', '#b2cfff55'][i];
      ctx.lineWidth = i === 1 ? 2 : 1;
      ctx.beginPath();
      const behind = Math.acos(Math.sqrt((r * r - ry * ry) / (rx * rx - ry * ry)));
      ctx.ellipse(0, 0, rx, ry, 0, -behind, Math.PI + behind);
      ctx.stroke();
      if (Math.sin(a) > 0 || Math.abs(Math.cos(a)) > Math.cos(behind)) {
        disc(ctx, white, rx * Math.cos(a), ry * Math.sin(a), i === 1 ? 9 : 5);
        if (i === 1) flare(ctx, rx * Math.cos(a), ry * Math.sin(a), 51);
      }
    }
  });
  ctx.restore();
  const cx = w * (wide ? .251 : .5), cy = H * (wide ? .515 : .736);
  const width = w * (wide ? .403 : .84);
  const size = Math.min(width * .211, H * (wide ? .158 : .074));
  fade(ctx, .66 + .34 * smooth(t, 0, .6), () => {
    mark(ctx, cx - 74, cy - size * 1.29, 48, ink);
    line(ctx, year(info), cx + 47, cy - size * 1.29, 165, 51, ink);
    line(ctx, info.whose, cx, cy - size * .29, width, size, white, 850, 'center', 'expanded', phase(t, .25, 1.15));
    line(ctx, 'in Musik', cx, cy + size * .64, width, size, ink, 850, 'center', 'expanded', phase(t, .6, 1.15));
    line(ctx, info.dateText, cx, cy + size * 1.43, width, 40, white, 540, 'center', 'normal');
  });
}

export function minutes({ ctx, w, H, wide, info, ink, t }) {
  const x = w / 2, y = H / 2;
  const speed = info.kind === 'week' ? 1.6 : info.kind === 'month' ? 1.2 : 1;
  t *= speed;
  const size = Math.min(w * (wide ? .149 : .244), H * (wide ? .197 : .16));
  const width = w * (wide ? .485 : .89);
  line(ctx, info.minutesLead, x, y - size * .82, width, 49, ink, 730);
  odometer(ctx, count(info.minutes), x, y - size * .079, width, size, ink, 900, 'normal', phase(t, .3, 2.6));
  line(ctx, info.unit, x, y + size * .56, width, 76, white, 850, 'center', 'expanded', phase(t, .9, 1));
  fade(ctx, smooth(t, 2.48, .47), () => {
    if (info.minutes >= 60) line(ctx, info.timeText, x, y + size * 1.09, width, 40, ink, 630, 'center', 'normal');
    line(ctx, info.songsText || info.playsText, x, y + size * 1.09 + 51, width, 40, ink, 600, 'center', 'normal');
  });
}

export function activity({ ctx, w, H, wide, info, ink, t }) {
  const x = w * (wide ? .313 : .5), y = H * (wide ? .5 : .445);
  const r = wide ? Math.min(433, w * .245) : Math.min(482, H * .236);
  const { daily, best, activeDays } = info;
  const peak = Math.max(1, ...daily);
  const reveal = pop(t, .35, 2.55);
  const a = TAU * best.index / daily.length - Math.PI / 2;
  ctx.lineWidth = 3;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  daily.slice(0, Math.round(reveal * daily.length)).forEach((value, i) => {
    if (!value) return;
    const angle = TAU * i / daily.length - Math.PI / 2;
    const dx = Math.cos(angle) * r, dy = Math.sin(angle) * r;
    // Jeder Strahl schnellt heraus und schwingt wie eine Saite nach.
    const age = reveal * daily.length - i;
    const dance = .021 * Math.sin(i * .37 - t * 6) * Math.sin(i * .13 + t * 2.3) + .15 * Math.exp(-age * .07) * (reveal < 1 ? 1 : 0);
    const length = .65 + .13 * Math.sqrt(value / peak) + dance;
    ctx.moveTo(x + .63 * dx, y + .63 * dy);
    ctx.lineTo(x + length * dx, y + length * dy);
  });
  ctx.stroke();
  if (reveal > best.index / daily.length) flare(ctx, x + .78 * r * Math.cos(a), y + .78 * r * Math.sin(a), 43);
  line(ctx, count(Math.round(activeDays * reveal)), x, y - r * .05, r * .99, r * .435, white, 900, 'center', 'normal');
  line(ctx, 'Hörtage', x, y + r * .24, r * .91, Math.max(40, r * .13), ink, 800);
  const cx = wide ? w * .788 : w / 2, cy = wide ? H * .5 : Math.max(y + r * 1.54, H * .79);
  const width = w * (wide ? .35 : .85);
  fade(ctx, smooth(t, 1.12, .48), () => {
    line(ctx, best.lead, cx, cy - 105, width, 45, ink);
    const [date, time] = best.text.split(', ');
    line(ctx, date, cx, cy - 9, width, 78, white, 870, 'center', 'expanded', phase(t, 1.2, .9));
    line(ctx, time + ' Musik', cx, cy + 84, width, 45, ink, 660);
  });
}

// Erst alle Hüllen von hinten nach vorn, dann kehren sie an ihre Plätze im Gruppenbild zurück.
const positions = [[-.21, -.12, -.103, .49], [.189, -.105, .092, .44], [.334, .128, -.08, .31], [-.029, .171, .057, .35], [-.311, .158, -.133, .29]];
export function tracks({ ctx, w, h, top, H, wide, info, art, t, ink }) {
  const { tracks } = info;
  const x = w * (wide ? .296 : .5), y = wide ? H * .5 : top + h * .331;
  const d = Math.min(wide ? w * .48 : w * .9, h * (wide ? .99 : .465));
  const cx = wide ? w * .756 : w / 2, cy = wide ? H * .506 : top + h * .724;
  const width = w * (wide ? .396 : .82);
  const done = tracks.length === 1 ? 0 : smooth(t, 4.99, .84);
  const step = 3.12 / Math.max(1, tracks.length - 1);
  const index = Math.max(0, tracks.length - 1 - Math.floor(Math.max(0, t - .55) / step));
  const entry = tracks[index];
  const arrive = tracks.length === 1 ? .3 : .55 + step * (tracks.length - 1 - index);
  // Nach der Auflösung springt jede Hülle der Reihe nach an, ihr Platz in der Liste leuchtet mit.
  const beats = tracks.map((_, i) => tracks.length === 1 ? 0 : Math.sin(Math.PI * phase(t, 6.35 + .4 * i, .55)));
  line(ctx, tracks.length === 1 || (!index && done < .5) ? info.songLead : info.songsLead, cx, wide ? top + h * .132 : top + h * .066, width, wide ? 66 : 74, ink, 875);
  for (let i = 0; i < tracks.length; i++) {
    const turn = i ? smooth(t, .55 + step * (tracks.length - i) - .32, .48) : 0;
    const [dx, dy, angle, scale] = tracks.length === 2 ? [[-.16, -.09, -.12, .63], [.2, .14, .09, .49]][i] : positions[i];
    const fly = turn * (1 - done);
    if (fly >= 1) continue;
    const z = Math.min(0, i - index);
    const shift = (1 - pop(t, .22, .7)) * d;
    const px = x + d * mix(z * .018, dx, done) - d * fly * 1.56;
    const py = y + d * mix(z * .019, dy, done) + d * fly * .24 + shift;
    const size = d * mix(.704 + Math.min(z, 0) * .014, scale, done) * (1 + .13 * beats[i]);
    const tilt = mix(Math.sin(i * 5 + t * .48) * .088 - .046, angle, done);
    fade(ctx, 1 - fly, () => {
      around(ctx, px, py - d * .035 * beats[i], tilt - fly * .76 + .07 * beats[i], () => {
        ctx.transform(1 - .78 * fly, .16 * Math.sin(fly * Math.PI), 0, 1, 0, 0);
        sleeve(ctx, art.tracks[i], 0, 0, size, 0, .5 + .5 * Math.sin(t * 2 + i));
      });
    });
  }
  fade(ctx, tracks.length === 1 ? 1 : 1 - smooth(t, 4.95, .26), () => {
    if (tracks.length > 1) line(ctx, 'Platz ' + (index + 1), cx, cy - 154, width, 46, ink);
    featureName(ctx, entry.name, cx, cy - 27, width, 105, false, phase(t, arrive, index || tracks.length === 1 ? .42 : .7));
    line(ctx, [entry.sub, times(entry.plays)].filter(Boolean).join('  ·  '), cx, cy + 88, width, 46, ink, 650, 'center', 'normal');
  });
  if (tracks.length === 1) return;
  const gap = Math.min(wide ? 126 : 160, h * (wide ? .139 : .08));
  const left = cx - width / 2;
  tracks.forEach(({ name, sub, plays }, i) => {
    fade(ctx, smooth(t, 5.21 + .11 * i, .3), () => {
      ctx.translate((1 - spring(t, 5.21 + .11 * i, .85)) * width * .3, 0);
      const yy = cy + (i - (tracks.length - 1) / 2) * gap + (wide ? 60 : 0);
      line(ctx, String(i + 1).padStart(2, '0'), left, yy - 15, 70, 40 + 14 * beats[i], ink, 710, 'left', 'normal');
      line(ctx, plain(name), left + 91, yy - 22, width - 95, 49, beats[i] > .35 ? ink : white, 815, 'left');
      line(ctx, [sub, times(plays)].filter(Boolean).join('  ·  '), left + 91, yy + 28, width - 95, 40, ink, 560, 'left', 'normal');
    });
  });
}

export function artists({ ctx, w, H, h, top, wide, info, art, t, ink }) {
  const { artists } = info;
  const x = wide ? .731 * w : w / 2, y = wide ? H * .515 : top + h * .584;
  const d = wide ? Math.min(544, w * .313, h * .585) : Math.min(729, h * .475);
  const start = 2.38;
  const step = 3.94 / Math.max(1, artists.length - 1);
  const index = Math.max(0, artists.length - 1 - Math.floor(Math.max(0, t - start) / step));
  const last = smooth(t, artists.length === 1 ? 2.13 : 6.28, .5);
  const spread = wide && artists.length > 1 ? smooth(t, 2.38, .92) : 0;
  const cx = wide ? .282 * w : x, cy = wide ? H * (.449 - .206 * spread) : top + h * .111;
  const width = w * (wide ? .471 : .91);
  const title = info.guest ? 'Top-Künstler' : 'Deine Top-Künstler';
  line(ctx, last > .5 ? info.artistLead : title, cx, cy, width, wide ? 75 : 64, ink, 840);
  fade(ctx, smooth(t, 1.9, .4), () => {
    line(ctx, 'Platz ' + (index + 1), cx, cy + (wide ? 107 : 96), width, wide ? 86 : 53, white, 870);
  });
  const rise = pop(t, 1.47, 1.1);
  if (rise > 0) {
    for (let i = 0; i < artists.length; i++) {
      const fly = i ? smooth(t, start + step * (artists.length - i) - .32, .59) : 0;
      if (!wide && fly === 1) continue;
      const z = Math.min(0, i - index);
      const slot = (artists.length / 2 - i) / Math.max(1, artists.length - 2);
      const turn = Math.sin(fly * Math.PI);
      const angle = mix(z * .049 + .041 * Math.sin(t * 2.2 + i) - .046, slot * .58, fly) - turn * .35;
      const px = mix(x - d * z * .024, wide ? cx + slot * w * .324 : -d, fly);
      const py = mix(y - d * ((1 - rise) * .354 + z * .016), H * (.633 + .19 * slot ** 2), fly) - d * .13 * turn;
      const scale = mix(d, Math.min(d * .594, w * .177), fly) / 600;
      fade(ctx, rise * (wide ? 1 : 1 - fly), () => {
        around(ctx, px, py, angle, () => {
          const tilt = .224 * Math.sin(t * 2.12 + i) + .98 * turn;
          ctx.transform(scale * Math.cos(tilt), scale * .092 * Math.sin(tilt), 0, scale, 0, 0);
          artistCard(ctx, artists[i], art.artists[i], i + 1, year(info), t, tilt, fly);
        });
      });
    }
  }
  if (t < 2.55) packet(ctx, x, y + (1 - pop(t, .23, .95)) * H, d * 1.1, t, year(info));
  fade(ctx, last, () => {
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4;
      const pulse = .5 + .5 * Math.cos(t * 5.2 + i * 7);
      flare(ctx, x + Math.cos(a) * d * .719, y + Math.sin(a) * d * .84, (24 + i % 4 * 19) * pulse, .13);
    }
  });
}

export function summary({ ctx, w, H, h, top, wide, info, art, t, ink, exporting }) {
  const lists = [[info.artists, 'Top-Künstler'], [info.tracks, 'Top-Titel']].filter(([rows]) => rows.length);
  const split = wide && lists.length > 0;
  const x = split ? w * .248 : w / 2;
  const showDate = !wide && !exporting && info.kind !== 'year';
  const y = top + h * (split || !lists.length ? .406 : showDate ? .323 : .299);
  const width = split ? w * .407 : w * .886;
  const size = Math.min(width * .55, h * (wide ? .445 : .286));
  const arrival = pop(t, .33, .9);
  line(ctx, info.posterTitle || info.title, x, top + .071 * h, width, wide ? 64 : 72, white, 860, 'center', 'expanded', phase(t, .3, 1));
  const hero = art.hero || art.tracks.find(Boolean) || art.album;
  fade(ctx, arrival, () => {
    const d = size * (.72 + .28 * arrival);
    disc(ctx, ink, x, y, d * .512);
    image(ctx, hero, x, y, d, true);
    if (art.tracks[0] && hero !== art.tracks[0]) sleeve(ctx, art.tracks[0], x + d * .379, y + d * .214, d * .47, .144, .45);
    flare(ctx, x - d * .391, y - d * .312, 64);
  });
  const number = info.minutes ? info.minutesText : '< 1';
  const base = y + size * .5 + (wide ? h * .109 : h * .078);
  odometer(ctx, number, x, base, width, wide ? h * .139 : Math.min(159, h * .097), ink, 900, 'normal', phase(t, .3, 1.5));
  line(ctx, info.unit, x, base + (wide ? h * .11 : h * .067), width, 45, white, 750);
  if (wide && !exporting) {
    mark(ctx, x - 204, top + h * .95, 40, ink);
    line(ctx, 'MX Audio  /  ' + (info.short || year(info)), x + 24, top + h * .95, 393, 36, ink, 750, 'center', 'normal');
  }
  if (showDate) {
    line(ctx, info.dateText, x, top + .125 * h, width, 40, ink, 620, 'center', 'normal');
  }
  const col = (split ? w * .478 : width) / Math.max(1, lists.length);
  const left = split ? .483 * w : (w - width) / 2;
  const step = Math.min(128, h * (wide ? .119 : .054));
  lists.forEach(([rows, title], i) => {
    const tx = left + i * col, ty = top + h * (split ? .208 : .674);
    line(ctx, title, tx, ty, col * .95, 46, ink, 860, 'left');
    rows.forEach((entry, j) => fade(ctx, smooth(t, .74 + j * .09, .41), () => {
      const yy = ty + (j + 1) * step;
      line(ctx, j + 1, tx, yy, 47, 40, ink, 660, 'left', 'normal');
      line(ctx, plain(entry.name), tx + 51, yy, col * .94 - 51, 41, white, 710, 'left', 'normal');
    }));
  });
}

