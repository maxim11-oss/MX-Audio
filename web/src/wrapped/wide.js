// Querformat am PC. Die Höhe bleibt 1080, die Breite wächst mit dem Fenster.
import { block, body, drawBlock, drawLine, fitLine, plain } from './type.js';
import { BLACK, INK, melt, SOFT } from './color.js';
import { count } from '../format.js';
import { between, clamp, driftAt, framed, glide, ground, mix, out, part, picture, punch, roll, rollEnd, say, scenery, slam, soft, times, tint, vinyl } from './draw.js';

const TAU = Math.PI * 2;
const days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const margin = (f) => f.width * 0.057;
const middle = (f) => (f.H + f.top - f.bottom) / 2;
export const horizon = 592;

// Schriftzug und Zählwerk teilen sich den Horizont. Die Sonne bleibt über ihrer Spiegelung.
export function sign(f, text) {
  const x = margin(f);
  const y = horizon - (f.info.kind === 'week' ? 75 : 125);
  const height = y - f.top - 32;
  const line = fitLine(f.ctx, text, f.width * 0.56, height);
  if (line.up > height) return { x, y, line: fitLine(f.ctx, text, f.width * 0.56, height * line.cap / line.up) };
  return { line, x, y };
}
function sink(f, text) {
  const { line, x, y } = sign(f, text);
  drawLine(f.ctx, line, x, y + part(f.t, 0, 0.5) ** 3 * (line.up + 260), INK);
}
export function wideIntro(f) {
  const { ctx, t, info, width } = f;
  const { x, y, line } = sign(f, info.label);
  const r = info.kind === 'week' ? 177 : 116;
  const rise = soft(part(t, 0.7, 1.9));
  scenery(f, 'main', horizon, {
    push: driftAt(t, 5) * 1.6,
    sun: info.kind === 'year' ? null : { x: width * 0.79, y: mix(-r - 70, r * 0.45, rise), r },
    between: () => drawLine(ctx, line, x, y + (1 - out(part(t, 0.05, 1.5))) * (line.up + 260), INK),
  });
  const right = width - x;
  const opts = { align: 'right', size: 124, weight: 900, width: width * 0.67 };
  say(f, info.lines[0], right, 878, INK, { ...opts, at: 1.05 });
  say(f, info.lines[1], right, 996, INK, { ...opts, at: 1.2 });
  say(f, info.dates, x, 988, INK, { at: 1.35, size: 48, width: width * 0.5 });
}
export function wideMinutes(f) {
  const { ctx, t, info, width } = f;
  const follows = f.from === 'auftakt';
  const start = follows ? 0.35 : 0.1;
  const lock = start + rollEnd(info.minutesText);
  const { x, y, line } = sign(f, info.minutesText);
  const r = info.kind === 'week' ? 177 : 116;
  scenery(f, 'main', horizon, {
    push: (follows ? 0 : driftAt(t)) + punch(t, lock, 0.5),
    sun: { x: width * 0.79, y: mix(r * 0.45, -r - 70, glide(part(t, start, lock - start))), r },
    between: () => {
      if (follows && t < 0.6) sink(f, info.label);
      if (t > start) roll(ctx, line, x, y, t - start, INK);
    },
  });
  slam(f, info.minutes === 1 ? 'Minute' : 'Minuten', 942, 156, tint(f, 'main').accent, lock, x, width * 0.43);
  const opts = { align: 'right', width: width * 0.4 };
  if (info.minutes >= 60) say(f, info.timeText, width - x, 885, INK, { ...opts, at: lock + 0.3, size: 60 });
  say(f, info.playsText, width - x, 954, SOFT, { ...opts, at: lock + 0.45, size: 46 });
}

// Zeichenfläche und Blende verwenden dieselben Plätze.
function dayGrid(f) {
  const x = margin(f);
  const base = f.info.kind === 'year' ? 744 : 810;
  const top = f.top + 105;
  const step = f.width * 0.45 / 7;
  if (f.info.kind !== 'month') return { x, base, top, step };
  const { offset, values } = f.info.days;
  const row = Math.min(step, (990 - top) / Math.ceil((offset + values.length) / 7));
  const cell = (i) => ({
    cx: x + ((i + offset) % 7 + 0.5) * step,
    cy: top + (Math.floor((i + offset) / 7) + 0.5) * row,
  });
  return { x, base, top, step, row, cell };
}

export function wideDays(f) {
  const { ctx, info, t, width } = f;
  const year = info.kind === 'year';
  const month = info.kind === 'month';
  const data = year ? info.weekday : info.days;
  const { values } = data;
  const peak = year ? data.index : data.peak;
  const max = values[peak];
  const follows = f.from === 'minuten';
  const start = year ? 0.15 : follows ? 0.3 : 0.05;
  const duration = year ? 1.95 : 1.9;
  const lock = start + duration;
  const level = part(t, start, duration) ** 1.25;
  const second = Math.max(0, ...values.filter((_, i) => i !== peak)) / max;
  const alone = clamp((level - second) / Math.max(0.001, 1 - second));
  const mood = year ? 'artist' : 'main';
  const { accent } = tint(f, mood);
  const { x, base, top, step, row, cell } = dayGrid(f);
  const line = mix(horizon, month ? 560 : base + (year ? 130 : 0), follows ? glide(part(t, 0, 0.9)) : 1);
  const height = (i) => Math.min(values[i] / max, level) * (base - top);
  scenery(f, mood, line, {
    push: (follows ? 0 : driftAt(t)) + punch(t, lock, 0.4),
    shade: (month ? 0.5 : 0.25) * part(t, 0, 0.6),
    between: () => {
      if (follows && t < 0.6) sink(f, info.minutesText);
      if (month) return;
      values.forEach((v, i) => {
        if (!v) return;
        ctx.fillStyle = i === peak && level > second ? accent : INK;
        ctx.globalAlpha = i === peak ? 1 : 1 - 0.45 * alone;
        const y = year ? base : line;
        ctx.fillRect(x + i * step + 8, y - height(i), step - 16, height(i) + (year ? 285 : 30));
      });
      ctx.globalAlpha = 1;
    },
  });
  days.forEach((name, i) => {
    const y = month ? top - 28 : year ? base - height(i) - 22 : base + 72;
    say(f, name, x + (i + 0.5) * step, y, !month && i === peak && t >= lock ? accent : INK, { align: 'center', size: month ? 36 : 43, at: start + i * 0.04 });
  });
  if (month) values.forEach((v, i) => {
    const { cx, cy } = cell(i);
    const r = row * (0.28 + 0.19 * Math.sqrt(v / max));
    const now = Math.min(r, row * 0.47 * level);
    ctx.save();
    if (v && now) {
      ctx.fillStyle = i === peak && level > second ? accent : INK;
      ctx.globalAlpha = i === peak ? 1 : 1 - 0.35 * alone;
      ctx.beginPath();
      ctx.arc(cx, cy, now, 0, TAU);
      ctx.fill();
    }
    const size = Math.min(37, row * 0.34);
    body(ctx, size, 700);
    ctx.globalAlpha = v ? clamp((now / r) * 2 - 1) : part(t, start, 0.5);
    ctx.fillStyle = v ? '#141014' : SOFT;
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), cx, cy + size * 0.35);
    ctx.restore();
  });
  const left = width * 0.555;
  const room = width - left - x;
  say(f, year ? data.lead : info.daysLead, left, 391, INK, { at: start, size: 54, width: room });
  slam(f, year ? data.label : data.day, 638, 144, accent, lock - 0.05, left, room);
  say(f, year ? data.text : `${data.date}, ${data.duration} Musik`, left, 732, INK, { at: lock + 0.25, size: 47, width: room });
  if (year) say(f, data.month, left, 798, SOFT, { at: lock + 0.3, size: 42, width: room });
}

export function wideDayHole(f, k) {
  const { peak } = f.info.days;
  const { x, base, top, step, row, cell } = dayGrid(f);
  if (!cell) return (ctx) => ctx.rect((x + peak * step + 8) * (1 - k), top * (1 - k), mix(step - 16, f.width, k), mix(base - top, f.H, k));
  const { cx, cy } = cell(peak);
  const r = row * 0.47 + k * Math.hypot(f.width, f.H);
  return (ctx) => {
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, TAU);
  };
}

// Bei mehr als 14 Wörtern begrenzt block() die Umbruchsuche. Dann die Zeilen selbst aufteilen.
function headline(name, lines = 3) {
  const title = plain(name);
  const words = title.split(' ');
  if (words.length <= 14) return title;
  const rows = [];
  while (words.length) {
    const n = Math.ceil(words.length / (lines - rows.length));
    rows.push(words.splice(0, n).join(' '));
  }
  return rows;
}

// Titel, Album und Künstler: gleiche Schrift, der freie Raum liegt jeweils auf der anderen Seite.
function caption(f, left, width, lead, name, sub, plays, mood, at) {
  const title = block(f.ctx, headline(name), width, 374);
  const head = middle(f) - title.bottom / 2 - 20;
  say(f, lead, left, head - 60, INK, { at: 0.25, size: 52, width });
  drawBlock(f.ctx, title, left, head, INK, (i) => out(part(f.t, at + i * 0.1, 0.8)));
  const base = head + title.bottom + 97;
  const right = times(plays);
  body(f.ctx, 52, 800);
  const room = width - f.ctx.measureText(right).width - 40;
  say(f, sub, left, base, INK, { at: at + 0.4, size: 52, width: room });
  say(f, right, left + width, base, tint(f, mood).accent, { at: at + 0.5, size: 52, weight: 800, align: 'right' });
}
const songPlace = (f) => ({
  x: f.width * 0.259, y: middle(f), size: Math.min(f.width * 0.405, 810), angle: f.info.kind === 'week' ? -0.055 : 0.05,
});
export function wideSong(f) {
  const { ctx, art, info, t, width } = f;
  const song = info.tracks[0];
  const k = glide(part(t, 0.3, 1.35));
  scenery(f, 'main', 666, { shade: 0.22 });
  const near = { x: width / 2, y: f.H / 2, size: width * 1.35 };
  framed(f, art.tracks[0], between(near, songPlace(f), k), { zoom: 1 + 0.03 * driftAt(t), rim: 0.018 * k, label: tint(f, 'main').sun });
  if (k < 1) melt(ctx, BLACK, f.top + 260, 0, width, 0.75 * (1 - k));
  caption(f, width * 0.52, width * 0.48 - margin(f), info.songLead, song.name, song.sub, song.plays, 'main', 1.35);
}

export function wideBands(f) {
  const n = f.info.tracks.length;
  const h = Math.min(205, (f.H - f.top - 165) / n);
  const start = middle(f) + 55 - n * h / 2;
  return f.info.tracks.map((song, i) => ({ y: start + i * h, h, w: f.width * song.plays / f.info.tracks[0].plays }));
}
export function wideSongs(f) {
  const { ctx, info, art, width, t } = f;
  const bands = wideBands(f);
  const left = margin(f);
  ground(f);
  say(f, info.songsLead, left, bands[0].y - 38, INK, { size: 61, weight: 800, at: 0.2 });
  for (let i = bands.length - 1; i >= 0; i--) {
    const { y, h, w } = bands[i];
    const song = info.tracks[i];
    const at = 0.3 + i * 0.13;
    const g = out(part(t, at, 0.8));
    ctx.fillStyle = art.trackColors[i].band;
    ctx.fillRect(0, y, w * g, h - 5);
    const cy = y + (h - 5) / 2;
    const place = { x: left + 95 + (h - 5) / 2, y: cy, size: h - 5 };
    const x = left + 130 + h;
    const size = i ? 64 : 78;
    say(f, String(i + 1), left, cy + 22, INK, { at, size: 65, weight: 900 });
    say(f, plain(song.name), x, cy + size * (song.sub ? 0.02 : 0.35), INK, { at: at + 0.18, size, weight: 900, width: width - left - x - 310 });
    say(f, song.sub, x, cy + 52, SOFT, { at: at + 0.26, size: 40, width: width - left - x - 310 });
    say(f, times(song.plays), width - left, cy + 17, INK, { at: at + 0.3, size: 48, weight: 800, align: 'right', width: 285 });
    if (i === 0 && f.from === 'song') framed(f, art.tracks[0], between(songPlace(f), place, glide(part(t, 0.02, 0.75)), -60), { rim: 0.018 * (1 - part(t, 0.1, 0.6)) });
    else if (g > 0) framed(f, art.tracks[i], { ...place, x: place.x - width * 0.35 * (1 - g) }, { rim: 0 });
  }
}

export function wideAlbumPlaces(f) {
  const size = Math.min(742, f.width * 0.323);
  const y = middle(f);
  const x = f.width * 0.7;
  const alone = !f.art.album;
  return {
    sleeve: { x: x - size * 0.24, y, size, angle: -0.07 },
    record: { x: alone ? x : x + size * 0.31, y, r: size * (alone ? 0.61 : 0.485) },
  };
}
export function wideAlbum(f) {
  const { ctx, info, art, t, width } = f;
  const { sleeve, record } = wideAlbumPlaces(f);
  const turn = Math.min(8, t) * 2.1 - 16.8;
  scenery(f, 'album', 650, { shade: 0.22 });
  if (art.album) {
    const g = out(part(t, 0.15, 0.95));
    const x = sleeve.x + (1 - g) * width * 0.65;
    vinyl(ctx, mix(x + sleeve.size * 0.06, record.x, glide(part(t, 0.75, 1.2))), record.y, record.r, { face: art.album, turn });
    framed(f, art.album, { ...sleeve, x, angle: sleeve.angle - 0.22 * (1 - g) }, { rim: 0.012 });
  } else {
    const g = out(part(t, 0.1, 1.1));
    vinyl(ctx, record.x + (1 - g) * width * 0.6, record.y, record.r, { label: tint(f, 'album').sun, turn: turn + (1 - g) * 4 });
  }
  const { album } = info;
  caption(f, margin(f), width * 0.367, info.albumLead, album.name, album.artist, album.plays, 'album', 1.1);
}

const portrait = (f) => ({ x: f.width * 0.735, y: f.H / 2, size: Math.max(f.H, f.width * 0.53) });
export function wideArtist(f) {
  const { ctx, art, info, width, H, t } = f;
  const artist = info.artists[0];
  if (art.hero) {
    ground(f);
    const { x, y, size } = portrait(f);
    picture(ctx, art.hero, x - size / 2, y - size / 2, size, size, { zoom: 1 + 0.16 * driftAt(t, 7) });
    ctx.save();
    ctx.rotate(Math.PI / 2);
    ctx.translate(0, -width);
    melt(ctx, BLACK, width * 0.32, width * 0.53, H, 1, width);
    ctx.restore();
    melt(ctx, BLACK, f.top + 260, 0, width, 0.8);
  } else scenery(f, 'artist', 680, { sun: { x: width * 0.75, y: 80, r: 220 }, shade: 0.2 });
  caption(f, margin(f), width * 0.415, info.artistLead, artist.name, artist.time, artist.plays, 'artist', 0.95);
}

export function wideLineup(f) {
  const { ctx, art, info, width, t } = f;
  const { artists } = info;
  const { accent, sun } = tint(f, 'artist');
  const left = margin(f);
  const room = width * 0.39;
  const cx = width * 0.72;
  const cy = middle(f);
  const size = Math.min(width * 0.23, 560);
  const spots = [[0, 0, 1], [-0.69, 0.2, 0.62], [0.69, 0.2, 0.62], [-0.52, -0.5, 0.49], [0.52, -0.5, 0.49]];
  const place = (i) => {
    const [dx, dy, scale] = spots[i];
    return { x: cx + size * dx, y: cy + size * dy, size: size * scale, round: true };
  };
  scenery(f, 'artist', cy + size * 0.46, {
    shade: 0.2,
    between: () => {
      for (let i = artists.length - 1; i > 0; i--) {
        const g = out(part(t, 0.45 + i * 0.12, 0.9));
        const spot = place(i);
        framed(f, art.artists[i], { ...spot, y: spot.y + (1 - g) * 610 }, { alpha: clamp(g * 5), label: sun });
      }
    },
  });
  if (f.from === 'kuenstler' && art.hero) {
    const k = glide(part(t, 0.02, 0.85));
    framed(f, art.hero, between(portrait(f), place(0), k), { rim: 0.018 * k });
  } else framed(f, art.artists[0] || art.hero, { ...place(0), y: cy + (1 - out(part(t, 0.1, 0.9))) * 120 }, { alpha: clamp(t * 4), label: sun });
  const title = block(ctx, headline(artists[0].name, 2), room, 166, { maxLines: 2 });
  const step = Math.min(115, (f.H - f.top - 440) / (artists.length - 1));
  const top = cy - (title.bottom + (artists.length - 1) * step) / 2;
  say(f, info.lineupTitle, left, top - 58, INK, { size: 52, at: 0.2 });
  drawBlock(ctx, title, left, top, INK, (i) => out(part(t, 0.75 + i * 0.1, 0.8)));
  const base = top + title.bottom + 68;
  say(f, [times(artists[0].plays), artists[0].time].filter(Boolean).join(' · '), left, base, accent, { at: 1.05, size: 45, width: room });
  artists.slice(1).forEach((artist, i) => {
    const at = 1.29 + i * 0.14;
    const y = base + (i + 1) * step + 14;
    const label = times(artist.plays);
    body(ctx, 40);
    const available = room - ctx.measureText(label).width - 30;
    say(f, plain(artist.name), left, y, INK, { at, size: 69 - i * 4, weight: 900, width: available });
    say(f, label, left + room, y, SOFT, { at: at + 0.1, size: 40, align: 'right' });
  });
}

// Das Schlussbild lässt Platz für die Knöpfe. Ohne Ranglisten rückt die Zahl neben das Motiv.
export function wideSummary(f, yearSun, facts) {
  const { ctx, art, info, t, width } = f;
  const { accent, sun } = tint(f, 'main');
  const groups = [['Künstler', info.artists, art.artists], ['Titel', info.tracks, art.tracks]].filter(([, entries]) => entries.length);
  const left = margin(f);
  const room = width * (groups.length === 2 ? 0.32 : 0.39);
  const cx = left + room / 2;
  const cy = middle(f);
  const available = f.H - f.top - f.bottom;
  const label = yearSun ? info.posterTitle : info.dateText;
  const size = Math.min(available * (groups.length ? 0.59 : 0.86), room);
  const center = cy + (yearSun ? -20 : -34);
  const rise = out(part(t, 0, 1.1));
  scenery(f, 'main', yearSun ? center + size / 2 + 88 : cy + 10, {
    shade: 0.32,
    between: () => yearSun?.(cx, center + (1 - rise) * 760, size / 1000, part(t, 0.3, 1.2)),
  });
  if (groups.length) {
    say(f, label, cx, cy - available * 0.38, INK, { at: 0.1, size: yearSun ? 63 : 50, weight: 900, width: room, align: 'center' });
  } else {
    const title = block(ctx, label, room, 234);
    const head = cy - title.bottom / 2 - (yearSun && facts.length ? 90 : 0);
    drawBlock(ctx, title, yearSun ? width * 0.525 : left, head, INK, (i) => out(part(t, 0.1 + i * 0.1, 0.7)));
  }
  const x = groups.length ? cx : width * 0.72;
  if (yearSun) {
    facts.forEach((fact, i) => say(f, fact, x, (groups.length ? cy + available * 0.32 : cy + 135) + i * 57, i ? INK : accent, { at: 1.25 + i * 0.08, size: 44, weight: 800, width: room, align: 'center' }));
  } else {
    const covers = info.tracks.slice(0, 3);
    const side = Math.min(room * 0.51, available * 0.35);
    for (const i of [1, 2, 0]) {
      if (i >= covers.length) continue;
      const dir = [0, -1, 1][i];
      const g = out(part(t, i ? 0.17 : 0.05, 0.9));
      const spread = covers.length === 2 ? dir + 0.5 : dir;
      framed(f, art.tracks[i], { x: cx + spread * side * 0.55 * g, y: cy - 92 + Math.abs(dir) * 22 + (1 - g) * 170, size: i ? side * 0.86 : side, angle: dir * 0.16 * g }, { alpha: clamp(g * 3), label: sun });
    }
    const figure = fitLine(ctx, info.minutesText, room, available * 0.185);
    const base = cy + (covers.length ? available * 0.295 : 55);
    drawLine(ctx, figure, x - figure.width / 2, base, INK, out(part(t, 0.25, 0.7)));
    say(f, info.facts, x, base + 65, INK, { at: 0.6, size: 40, width: room, align: 'center' });
  }
  if (!groups.length) return;
  const gap = width * 0.038;
  const start = left + room + gap;
  const col = (width - start - left + gap) / groups.length - gap;
  const step = Math.min(136, available * 0.15);
  const rows = Math.max(info.artists.length, info.tracks.length);
  const top = cy - rows * step / 2 + 46;
  groups.forEach(([heading, entries, images], c) => {
    const pos = start + c * (col + gap);
    say(f, heading, pos, top - 40, accent, { at: 0.6, size: 47, weight: 800 });
    entries.forEach((entry, i) => {
      const at = 0.7 + i * 0.09 + c * 0.04;
      const pic = Math.min(step * 0.76, col * 0.24);
      const y = top + (i + 0.5) * step;
      framed(f, images[i], { x: pos + pic / 2, y, size: pic, round: images === art.artists }, { alpha: out(part(t, at, 0.6)), rim: 0 });
      const opts = { at, width: col - pic - 20 };
      say(f, plain(entry.name), pos + pic + 20, y - 2, INK, { ...opts, size: 43, weight: 800 });
      say(f, count(entry.plays), pos + pic + 20, y + 38, SOFT, { ...opts, size: 33 });
    });
  });
}
