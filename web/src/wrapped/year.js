import { horizon as wideHorizon, sign, wideDays, wideSummary } from './wide.js';
import { span } from '../format.js';
import { recapImage } from '../pages/stats/statsMath.js';
import { body, drawLine, fitLine, plain } from './type.js';
import { FAINT, INK, SOFT } from './color.js';
import { clamp, count, driftAt, floorOf, glide, M, mix, out, outline, part, punch, roll, rollEnd, say, scenery, slam, soft, times, tint, W } from './draw.js';
import { drawAlbum, drawArtist, drawIntro, drawLineup, drawSong, drawSongs, lists, SCENES } from './scenes.js';

// Der Jahresrückblick: dieselbe Bühne wie Woche und Monat (scenes.js), aus den Zahlen von buildRecap (statsMath.js) oder aus
// dem Rückblick, den ein Freund geschickt hat.
const TAU = Math.PI * 2;
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const some = (n, one, many) => `${count(n)} ${n === 1 ? one : many}`;
const dateOf = (date, options = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(`${date}T12:00:00Z`).toLocaleDateString('de', { timeZone: 'UTC', ...options });
// Genitiv eines Vornamens: „Maxims“, bei s, x, z am Ende „Max'“
export const genitive = (name) => (/[sxzß]$/i.test(name) ? `${name}'` : `${name}s`);

// „28 Tage, 5 Stunden und 14 Minuten“
export function inDays(minutes) {
  const parts = [
    minutes >= 1440 && some(Math.floor(minutes / 1440), 'Tag', 'Tage'),
    minutes % 1440 >= 60 && some(Math.floor((minutes % 1440) / 60), 'Stunde', 'Stunden'),
    minutes % 60 && some(minutes % 60, 'Minute', 'Minuten'),
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts.at(-1)}` : parts[0] || '0 Minuten';
}

// owner: Name des Freundes, wenn es sein Rückblick ist. Dann steht nirgends „Dein“
export function yearInfo(recap, owner = null) {
  const yours = (own, other) => (owner ? other : own);
  const whose = owner ? `${genitive(owner)} Jahr` : 'Dein Jahr';
  const minutes = Math.round(recap.seconds / 60);
  const { streak, best, weekday, month } = recap;
  const album = recap.albums[0];
  return {
    kind: 'year',
    whose,
    guest: Boolean(owner),
    label: '365',
    lines: [whose, 'in Musik.'],
    dates: recap.period,
    dateText: recap.period,
    fileTitle: recap.period,
    title: `${whose} in Musik`,
    // Das Schlussbild ist zum Verschicken da: Dort spricht, wem das Jahr gehört
    posterTitle: owner ? `${whose} in Musik` : 'Mein Jahr in Musik',
    minutes,
    minutesText: count(minutes),
    unit: (minutes === 1 ? 'Minute' : 'Minuten') + (recap.estimated ? ' (geschätzt)' : ''),
    minutesLead: recap.estimated ? 'Geschätzte Hörzeit' : yours('Deine Hörzeit', 'Hörzeit'),
    timeText: inDays(minutes),
    daily: recap.daily,
    best: best && { index: recap.daily.indexOf(Math.max(...recap.daily)), lead: recap.activeDays > 1 ? yours('Dein Rekordtag', 'Rekordtag') : yours('Dein Hörtag', 'Hörtag'), text: `${dateOf(best.date, { day: 'numeric', month: 'short', year: 'numeric' })}, ${best.seconds < 30 ? 'unter einer Minute' : span(best.seconds)}` },
    songsText: recap.songs > 1 ? `${count(recap.songs)} verschiedene Titel` : '',
    streak: streak && { ...streak, lead: yours('Deine längste Hörserie', 'Längste Hörserie'), from: dateOf(streak.start), to: dateOf(streak.end), at: streakAt(recap) },
    weekday: weekday && {
      ...weekday,
      values: recap.weekdays,
      lead: yours('Dein stärkster Wochentag', 'Stärkster Wochentag'),
      text: `${weekday.label}s insgesamt ${span(weekday.seconds)} Musik`,
      month: month ? `Am meisten lief im ${month.label}` : '',
    },
    songLead: yours('Dein Titel des Jahres', 'Titel des Jahres'),
    songsLead: yours('Deine Top-Titel', 'Top-Titel'),
    artistLead: yours('Dein Künstler des Jahres', 'Künstler des Jahres'),
    lineupLead: 'Line-up',
    lineupTitle: yours('Dein Line-up', 'Line-up'),
    albumLead: yours('Dein Top-Album', 'Top-Album'),
    genre: recap.genres?.[0]?.[0] || '',
    tracks: recap.tracks.map((t) => ({ name: t.name, sub: t.artist || '', plays: t.plays, image: recapImage('track', t) })),
    artists: recap.artists.map((a) => ({ name: a.name, plays: a.plays, time: a.time >= 60 ? span(a.time) : '', image: recapImage('artist', a), covers: [] })),
    album: album?.name?.trim() ? { name: album.name, artist: album.artist || '', plays: album.plays, image: recapImage('album', album) } : null,
  };
}

// Wo die Serie in den 365 Tagen liegt: der einzige Lauf dieser Länge zwischen ihren Rändern
function streakAt({ daily, streak }) {
  let run = 0;
  for (let i = 0; i < daily.length; i++) {
    run = daily[i] > 0 ? run + 1 : 0;
    if (run === streak.length) return i - run + 1;
  }
  return Math.max(0, daily.length - streak.length);
}

// ── Sonne mit 365 Strahlen: jeder ein Tag, oben beginnt der älteste ──
const DISC = 322;
function sunOf365(f, x, y, size, shown, mood = 'main') {
  const { ctx, info } = f;
  const { daily, best } = info;
  const palette = tint(f, mood);
  const peak = Math.max(1, ...daily);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  if (best) {
    const rays = (from, to) => {
      ctx.beginPath();
      for (let i = from; i < to; i++) {
        const angle = (i * TAU) / daily.length;
        const grown = out(clamp((shown * (daily.length + 60) - i) / 60));
        const end = DISC + 16 + (daily[i] ? 24 + 136 * Math.sqrt(daily[i] / peak) : 5) * grown;
        if (grown <= 0) break;
        ctx.moveTo(Math.sin(angle) * (DISC + 16), -Math.cos(angle) * (DISC + 16));
        ctx.lineTo(Math.sin(angle) * end, -Math.cos(angle) * end);
      }
      ctx.stroke();
    };
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3.6;
    rays(0, daily.length);
    if (shown >= 1) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 11;
      rays(best.index, best.index + 1);
    }
  }
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(0, 0, DISC, 0, TAU);
  ctx.fill();
  ctx.restore();
}
const DARK = '#141014';
const sunPlace = (f) => f.width > W
  ? { x: f.width * 0.27, y: (f.H + f.top) / 2, scale: Math.min(0.82, f.width * 0.00044) }
  : { x: W / 2, y: f.top + 110 + (floorOf(f) - f.H * 0.16 - f.top - 110) / 2 };

function drawYearMinutes(f) {
  const { ctx, info, H, t } = f;
  const { x, y, scale = 1 } = sunPlace(f);
  const wide = f.width > W;
  const foot = floorOf(f);
  const follows = f.from === 'intro';
  const start = follows ? 0.55 : 0.25;
  const line = fitLine(ctx, info.minutesText, DISC * 1.72, 190);
  const lock = start + Math.max(1.7, rollEnd(info.minutesText));
  const horizon = wide ? wideHorizon : H * 0.47;
  const rise = out(part(t, follows ? 0.1 : 0, 1.1));
  const cy = mix(horizon + DISC + 140, y, rise);
  const size = scale * (1 + punch(t, lock, 0.05));
  scenery(f, 'main', mix(horizon, wide ? H : foot - H * 0.17, glide(part(t, 0, 1.1))), {
    push: punch(t, lock, 0.4),
    between: () => {
      if (follows && t < 0.6) {
        const old = wide ? sign(f, info.label) : { line: fitLine(ctx, info.label, W - 2 * M, H * 0.27), x: M, y: horizon + 40 };
        drawLine(ctx, old.line, old.x, old.y + part(t, 0, 0.5) ** 3 * (wide ? old.line.up + 260 : old.line.cap * 1.3), INK);
      }
      sunOf365(f, x, cy, size, part(t, start, lock - start));
    },
  });
  ctx.save();
  ctx.translate(x, cy);
  ctx.scale(size, size);
  if (t > start) roll(ctx, line, -line.width / 2, line.cap * 0.38, t - start, DARK);
  ctx.globalAlpha = part(t, start, 0.4);
  body(ctx, 54, 800);
  ctx.fillStyle = DARK;
  ctx.textAlign = 'center';
  ctx.fillText(info.unit, 0, line.cap * 0.38 + 84, DISC * 1.6);
  ctx.restore();
  if (wide) {
    const left = f.width * 0.53;
    const width = f.width * 0.41;
    say(f, info.minutesLead, left, y - 170, INK, { at: 0.3, size: 59, weight: 900, width });
    if (info.minutes >= 60) say(f, info.timeText, left, y - 70, INK, { at: lock, size: 60, weight: 800, width });
    if (info.best) {
      say(f, info.best.lead, left, y + 71, tint(f, 'main').accent, { at: lock + 0.2, size: 54, weight: 900 });
      say(f, info.best.text, left, y + 140, INK, { at: lock + 0.25, size: 47, width });
      say(f, 'Jeder Strahl ist ein Tag auf Jellyfin', left, y + 216, SOFT, { at: lock + 0.35, size: 40, width });
    } else say(f, info.songsText, left, y + 48, SOFT, { at: lock + 0.2, size: 48, width });
    return;
  }
  say(f, info.minutesLead, M, f.top + 66, INK, { size: 58, at: 0.3 });
  if (info.minutes >= 60) say(f, info.timeText, M, foot - 146, INK, { size: 62, weight: 900, at: lock });
  if (info.best) {
    say(f, `${info.best.lead}: ${info.best.text}`, M, foot - 66, tint(f, 'main').accent, { size: 46, at: lock + 0.2 });
    say(f, 'Jeder Strahl ist ein Tag auf Jellyfin', M, foot, SOFT, { size: 40, at: lock + 0.35 });
  } else say(f, info.songsText, M, foot - 66, SOFT, { size: 46, at: lock + 0.2 });
}

// Zwei Takte in einer Szene: erst die Eins allein und groß, dann die ganze Liste
const TURN = 3.4;
const twoBeats = (first, second, many, name) => (f) => {
  if (f.t < TURN || !many(f.info)) return first(f);
  second({ ...f, t: f.t - TURN, from: name });
  const over = 1 - soft(part(f.t, TURN, 0.22));
  if (over > 0) {
    // Der erste Takt vergeht wie bei einem Szenenwechsel; das Bild dafür zeichnet er selbst noch einmal
    const layer = layerFor(f);
    const k = f.ctx.canvas.width / f.width;
    layer.setTransform(k, 0, 0, k, 0, 0);
    first({ ...f, ctx: layer, t: TURN });
    f.ctx.save();
    f.ctx.globalAlpha = over;
    f.ctx.drawImage(layer.canvas, 0, 0, f.width, f.H);
    f.ctx.restore();
  }
  return undefined;
};
let spare;
function layerFor({ ctx }) {
  const { width, height } = ctx.canvas;
  spare ??= document.createElement('canvas');
  if (spare.width !== width || spare.height !== height) Object.assign(spare, { width, height });
  return spare.getContext('2d');
}
const manySongs = (info) => info.tracks.length > 1;
const manyArtists = (info) => info.artists.length > 1;

// ── Serie: das ganze Jahr als Reihe von Strichen, die Kamera fährt an die Serie heran und zählt sie ab ──
function drawStreak(f) {
  const { ctx, info, H, t, width } = f;
  const wide = width > W;
  const { daily, streak } = info;
  const foot = floorOf(f);
  const mood = 'uhr';
  const { accent } = tint(f, mood);
  const zoom = glide(part(t, 0.45, 1.1));
  const steps = part(t, 1.35, 1.25) ** 1.4;
  const lock = 2.6;
  const reached = Math.max(t > 1.35 ? 1 : 0, Math.ceil(streak.length * steps));
  const full = (width - 2 * M) / daily.length;
  const near = Math.min(46, (width - 2 * M) / streak.length);
  const step = full * (Math.max(near, full) / full) ** zoom;
  const middle = streak.at + streak.length / 2;
  // Welcher Tag in der Bildmitte steht: am Anfang die Mitte des Jahres, am Ende die Mitte der Serie
  const share = step === full ? 0 : (1 / full - 1 / step) / (1 / full - 1 / Math.max(near, full * 1.0001));
  const center = mix(daily.length / 2, middle, clamp(share));
  const base = wide ? 910 : foot - H * 0.275;
  const peak = Math.max(1, ...daily);
  const tall = H * (wide ? 0.2 : 0.125);
  scenery(f, mood, base, {
    push: driftAt(t) + punch(t, lock, 0.4),
    shade: 0.2,
    between: null,
  });
  daily.forEach((seconds, i) => {
    const x = width / 2 + (i + 0.5 - center) * step;
    if (x < -step || x > width + step) return;
    const inside = i >= streak.at && i < streak.at + streak.length;
    const lit = inside && i - streak.at < reached;
    const h = (seconds ? 0.3 + 0.7 * Math.sqrt(seconds / peak) : 0.06) * tall * out(part(t, 0.05 + (i / daily.length) * 0.35, 0.5));
    ctx.fillStyle = lit ? accent : inside ? SOFT : zoom > 0.5 ? FAINT : SOFT;
    ctx.fillRect(x - step * 0.32, base - h, Math.max(1.4, step * 0.64), h);
  });
  say(f, streak.lead, wide ? width * 0.46 : M, wide ? 328 : f.top + 66, INK, { size: 58, at: 0.1 });
  if (reached) {
    const room = base - tall - 70 - (f.top + 120);
    const line = fitLine(ctx, String(streak.length), wide ? width * 0.32 : width - 2 * M, room);
    const big = 1 + punch(t, lock, 0.07);
    const cy = f.top + 120 + room - (room - line.cap) / 2;
    ctx.save();
    ctx.translate(wide ? width * 0.235 : width / 2, cy - line.cap / 2);
    ctx.scale(big, big);
    const now = { ...line, text: String(reached) };
    if (reached === streak.length) drawLine(ctx, line, -line.width / 2, line.cap / 2, INK);
    else {
      // Beim Zählen rechtsbündig, damit die Einer an ihrem Platz bleiben
      const w = fitWidth(ctx, now);
      drawLine(ctx, { ...now, left: 0 }, line.width / 2 - w, line.cap / 2, INK);
    }
    ctx.restore();
  }
  if (wide) {
    const x = width * 0.46;
    slam(f, 'Tage in Folge', 520, 134, accent, lock, x, width * 0.48);
    say(f, `${streak.from} bis ${streak.to}`, x, 608, INK, { size: 48, at: lock + 0.25, width: width * 0.48 });
    return;
  }
  slam(f, 'Tage in Folge', foot - 84, H * 0.085, accent, lock);
  say(f, `${streak.from} bis ${streak.to}`, M, foot, INK, { size: 48, at: lock + 0.25 });
}
function fitWidth(ctx, line) {
  body(ctx, line.size, 900, line.stretch);
  return ctx.measureText(line.text).width * line.sx;
}

// ── Wochentag: sieben Säulen aus dem ganzen Jahr. Alle steigen gemeinsam, eine läuft weiter ──
function drawRhythm(f) {
  if (f.width > W) return wideDays(f);
  const { ctx, info, H, t } = f;
  const { values, index, label, text, month, lead, seconds } = info.weekday;
  const foot = floorOf(f);
  const { accent } = tint(f, 'artist');
  const base = foot - H * 0.27;
  const top = f.top + 170;
  const wide = (W - 2 * M) / 7;
  const lock = 2.1;
  const level = part(t, 0.15, 1.95) ** 1.25;
  const second = Math.max(0, ...values.filter((_, i) => i !== index)) / seconds;
  const alone = clamp((level - second) / Math.max(0.001, 1 - second));
  scenery(f, 'artist', base + 150, {
    push: driftAt(t) + punch(t, lock, 0.4),
    deep: 0.09,
    // Die Säulen stehen dicht an dicht hinter den Bergen, wie Türme einer Stadt
    between: () => values.forEach((value, i) => {
      const h = (base - top) * Math.min(value / seconds, level);
      ctx.fillStyle = i === index && level > second ? accent : INK;
      ctx.globalAlpha = i === index ? 1 : 1 - 0.45 * alone;
      ctx.fillRect(M + i * wide + 5, base - h, wide - 10, h + 260);
      ctx.globalAlpha = 1;
    }),
  });
  DAYS.forEach((day, i) => {
    const h = (base - top) * Math.min(values[i] / seconds, level);
    // Der Name reitet oben auf seiner Säule
    say(f, day, M + (i + 0.5) * wide, base - h - 24, i === index && t >= lock ? accent : INK, { align: 'center', size: 46, weight: 800, at: 0.1 + i * 0.04 });
  });
  say(f, lead, M, f.top + 66, INK, { size: 58, at: 0.1 });
  slam(f, label, foot - 152, H * 0.09, accent, lock - 0.05);
  say(f, text, M, foot - 68, INK, { size: 54, at: lock + 0.2 });
  say(f, month, M, foot, SOFT, { size: 46, at: lock + 0.3 });
}

// ── Schluss: das Plakat zum Teilen. Die Sonne vom Anfang geht noch einmal auf ──
function drawYearSummary(f) {
  const { ctx, info, H, t } = f;
  const { accent } = tint(f, 'main');
  const foot = H - Math.max(f.bottom, 76);
  const rows = Math.max(info.artists.length, info.tracks.length, 1);
  const line = Math.min(100, H * 0.05);
  const facts = [
    info.streak && `${info.streak.length} Tage in Folge`,
    info.album && `Top-Album: ${plain(info.album.name)}`,
    info.genre && `Top-Genre: ${info.genre}`,
    info.songsText,
  ].filter(Boolean).slice(0, 2);
  if (f.width > W) return wideSummary(f, (x, y, size, shown) => {
    sunOf365(f, x, y, size, shown);
    if (t <= 0.35) return;
    const figure = fitLine(ctx, info.minutes ? info.minutesText : '< 1', DISC * 1.72 * size, 190 * size);
    ctx.save();
    ctx.globalAlpha = part(t, 0.35, 0.3);
    drawLine(ctx, figure, x - figure.width / 2, y + figure.cap * 0.38, DARK);
    body(ctx, 54 * size, 800);
    ctx.fillStyle = DARK;
    ctx.textAlign = 'center';
    ctx.fillText(info.minutes ? info.unit : 'Minute', x, y + figure.cap * 0.38 + 84 * size, DISC * 1.6 * size);
    ctx.restore();
  }, facts);
  const factsTop = foot - facts.length * 62;
  const listTop = factsTop - 40 - rows * line;
  const head = f.top + 60;
  const lead = fitLine(ctx, info.posterTitle, W - 2 * M, 118);
  const from = head + lead.cap + 40;
  const to = listTop - 100;
  const size = Math.min(1, (to - from) / 2 / (DISC + 130));
  const cy = (from + to) / 2;
  const rise = out(part(t, 0, 1.1));
  scenery(f, 'main', to + 70, {
    push: driftAt(t),
    deep: 0.12,
    between: () => sunOf365(f, W / 2, cy + (1 - rise) * 760, size, part(t, 0.3, 1.2)),
  });
  drawLine(ctx, lead, (W - lead.width) / 2, head + lead.cap - 20, INK, out(part(t, 0.15, 0.7)));
  if (rise > 0.6) {
    const figure = fitLine(ctx, info.minutes ? info.minutesText : '< 1', DISC * 1.72 * size, 190 * size);
    ctx.save();
    ctx.globalAlpha = part(t, 0.35, 0.3);
    drawLine(ctx, figure, W / 2 - figure.width / 2, cy + figure.cap * 0.38, DARK);
    body(ctx, Math.max(36, 54 * size), 800);
    ctx.fillStyle = DARK;
    ctx.textAlign = 'center';
    ctx.fillText(info.minutes ? info.unit : 'Minute', W / 2, cy + figure.cap * 0.38 + 84 * size, DISC * 1.6 * size);
    ctx.restore();
  }
  lists(f, 0.6, factsTop - 40, line);
  facts.forEach((fact, i) => say(f, fact, M, factsTop + 52 + i * 62, i ? INK : accent, { size: 46, weight: 800, at: 1.25 + i * 0.08 }));
}

const names = (entries) => entries.map((e) => `${e.name}, ${times(e.plays)}`).join('. ');
const pick = (id) => SCENES.find((scene) => scene.id === id);
function openSun(f) {
  if (f.from !== 'minutes') return fade(f);
  const { x, y, scale = 1 } = sunPlace(f);
  return opening(f, { x, y, size: DISC * 2 * scale });
}
// Blende von einem Kreis aus, beschleunigt
const opening = (f, place, duration = 0.65) => {
  const k = part(f.t, 0, duration) ** 2.3;
  return k >= 1 ? null : { alpha: 1, hole: (ctx) => outline(ctx, { ...place, size: place.size + 2 * k * Math.max(f.width, f.H), round: true }) };
};
const fade = (f, duration = 0.32) => ({ alpha: 1 - soft(part(f.t, 0, duration)) });

const YEAR = [
  { ...pick('auftakt'), id: 'intro', draw: drawIntro, text: (i) => `${i.title}. ${i.dateText}` },
  { id: 'minutes', name: 'Minuten', draw: drawYearMinutes, settle: 3.2, hold: 3.4, enter: (f) => (f.from === 'intro' ? null : fade(f)), has: (i) => i.minutes > 0, text: (i) => `${i.minutesLead}: ${i.minutesText} ${i.unit}, ${i.timeText}. ${i.best ? `${i.best.lead}: ${i.best.text}.` : ''}` },
  { id: 'track', name: 'Top-Titel', draw: twoBeats(drawSong, drawSongs, manySongs, 'song'), settle: 2.7, hold: 2.6, long: (i) => manySongs(i) && { settle: TURN + 2.1, hold: 4, leave: pick('songs').leave }, enter: openSun, has: (i) => i.tracks.length > 0, text: (i) => `${i.songsLead}: ${names(i.tracks)}` },
  { id: 'streak', name: 'Hörserie', draw: drawStreak, settle: 3.4, hold: 2.6, enter: fade, has: (i) => i.streak, text: ({ streak }) => `${streak.lead}: ${streak.length} Tage in Folge, ${streak.from} bis ${streak.to}` },
  { id: 'artist', name: 'Top-Künstler', draw: twoBeats(drawArtist, drawLineup, manyArtists, 'kuenstler'), settle: 2.5, hold: 2.8, long: (i) => manyArtists(i) && { settle: TURN + 2.5, hold: 3.8 }, enter: (f) => (f.from === 'streak' ? opening(f, { x: f.width > W ? f.width * 0.235 : W / 2, y: f.H * 0.33, size: 0 }) : fade(f)), has: (i) => i.artists.length > 0, text: (i) => `${i.artistLead}: ${names(i.artists)}` },
  { id: 'rhythm', name: 'Wochentag', draw: drawRhythm, settle: 2.9, hold: 2.6, enter: (f) => fade(f, 0.45), has: (i) => i.weekday, text: ({ weekday }) => `${weekday.lead}: ${weekday.label}. ${weekday.text}. ${weekday.month}` },
  { id: 'album', name: 'Top-Album', draw: drawAlbum, settle: 2.5, hold: 2.8, enter: fade, has: (i) => i.album, text: ({ album, albumLead }) => [albumLead, album.name, album.artist, times(album.plays)].filter(Boolean).join(', ') },
  { id: 'summary', name: 'Übersicht', draw: drawYearSummary, settle: 2.2, hold: 0, enter: (f) => fade(f, 0.45), text: (i) => `${i.title}. ${i.minutesText} ${i.unit}. Künstler: ${names(i.artists)}. Titel: ${names(i.tracks)}` },
];
export const yearScenes = (info) => YEAR.filter((scene) => !scene.has || scene.has(info)).map((scene) => ({ ...scene, ...scene.long?.(info) }));
