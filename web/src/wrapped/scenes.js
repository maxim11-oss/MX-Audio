import { horizon, wideAlbum, wideAlbumPlaces, wideArtist, wideBands, wideDayHole, wideDays, wideIntro, wideLineup, wideMinutes, wideSong, wideSongs, wideSummary } from './wide.js';
import { block, body, drawBlock, drawLine, drawPoster, fitLine, plain, row } from './type.js';
import { BLACK, INK, melt, SOFT } from './color.js';
import { count } from '../format.js';
import { between, clamp, driftAt, floorOf, framed, glide, ground, M, mix, out, outline, part, picture, punch, roll, rollEnd, say, scenery, slam, soft, times, tint, vinyl, W } from './draw.js';

// Der Rückblick als Folge von Szenen. Jede Szene ist eine reine Zeichnung zu einem Zeitpunkt: draw(f) mit f.t in Sekunden.
// Die App spielt sie ab (usePlayer.js), das Bild zum Speichern ist das Endbild im gewählten Format.
//
// Übergänge: Läuft eine Szene direkt nach ihrer Vorgängerin an, steht deren Name in f.from. Dann übernimmt sie einen
// Gegenstand von deren Platz (Cover, Platte, Foto), und enter(f) sagt, wie das alte Bild verschwindet:
//   { alpha, hole(ctx) } das alte Bild liegt über dem neuen, ausgeblendet und mit einem Loch, durch das man das neue sieht
//   null                 gleich weg, die neue Szene führt die alte selbst weiter
export { W, M };
export const EXPORT_HEIGHT = 1920;

const TAU = Math.PI * 2;
const COLUMN = 118;

// ── Woche/Monat: eine durchgehende Einstellung. Der Schriftzug geht auf, wird zur Zahl, die Zahl zu den Tagen ──
const LINE = 0.47;
const signOf = (f) => ({ week: { y: 330, cap: 0.2 }, month: { y: 230, cap: 0.2 }, year: { y: -40, cap: 0.27 } })[f.info.kind];
// Auf breiten Bildschirmen ist die Karte niedriger: Die Schrift bleibt unter den Knöpfen
const signLine = (f, text) => fitLine(f.ctx, text, W - 2 * M, Math.min(f.H * signOf(f).cap, f.H * LINE - signOf(f).y - f.top - 24));
const sunOf = (f) => ({ week: { x: 540, y: 26, r: 205 }, month: { x: 792, y: 74, r: 112 }, year: { x: 540, y: -400, r: 100 } })[f.info.kind];

export function drawIntro(f) {
  if (f.width > W) return wideIntro(f);
  const { ctx, info, H, t } = f;
  const y = H * LINE;
  const line = signLine(f, info.label);
  const base = y - signOf(f).y;
  const sun = sunOf(f);
  const rise = 1 - soft(part(t, 0.7, 1.9));
  scenery(f, 'main', y, {
    push: driftAt(t, 5) * 1.6,
    sun: { ...sun, y: sun.y - rise * (sun.r + sun.y + 60) },
    between: () => drawLine(ctx, line, M, base + (1 - out(part(t, 0.05, 1.5))) * (line.cap * 1.25 + signOf(f).y + 80), INK),
  });
  const foot = floorOf(f);
  const [one, two] = info.lines;
  const size = Math.min(172, H * 0.076);
  say(f, info.dates, M, foot - size * 2.02, INK, { at: 1.35, size: 48 });
  say(f, one, M, foot - size, INK, { at: 1.05, size, weight: 900 });
  say(f, two, M, foot, INK, { at: 1.2, size, weight: 900 });
}

function drawMinutes(f) {
  if (f.width > W) return wideMinutes(f);
  const { ctx, info, H, t } = f;
  const y = H * LINE;
  const base = y - signOf(f).y;
  const follows = f.from === 'auftakt';
  const start = follows ? 0.35 : 0.1;
  const line = signLine(f, info.minutesText);
  const lock = start + rollEnd(info.minutesText);
  const sun = sunOf(f);
  const set = glide(part(t, start, lock - start));
  scenery(f, 'main', y, {
    push: follows ? punch(t, lock, 0.5) : driftAt(t) + punch(t, lock, 0.5),
    // Während die Zahl läuft, geht die Sonne unter. Steht die Zahl, ist sie weg
    sun: { ...sun, y: sun.y - set * (sun.r + sun.y + 40) },
    between: () => {
      if (follows && t < 0.6) {
        const sign = signLine(f, info.label);
        drawLine(ctx, sign, M, base + part(t, 0, 0.5) ** 3 * (sign.cap * 1.2 + signOf(f).y + 60), INK);
      }
      if (t > start) roll(ctx, line, (W - line.width) / 2, base, t - start, INK);
    },
  });
  const foot = floorOf(f);
  slam(f, info.minutes === 1 ? 'Minute' : 'Minuten', foot - (info.minutes >= 60 ? 176 : 104), H * 0.085, tint(f, 'main').accent, lock);
  if (info.minutes >= 60) say(f, info.timeText, M, foot - 72, INK, { at: lock + 0.3, size: 58 });
  say(f, info.playsText, M, foot, SOFT, { at: lock + 0.45, size: 46 });
}

// Geometrie der Hörtage; auch der Titel danach beginnt an der Stelle des stärksten Tages
function dayPlaces(f) {
  const { values, peak, offset } = f.info.days;
  const top = f.top + 200;
  const foot = floorOf(f);
  if (f.info.kind !== 'month') {
    const y = foot - f.H * 0.245;
    const height = y - top;
    const gap = (W - 2 * M - 7 * COLUMN) / 6;
    return { y, places: values.map((v, i) => ({ x: M + i * (COLUMN + gap), h: Math.max(4, height * (v / values[peak])) })) };
  }
  const y = f.H * 0.5;
  const step = (W - 2 * M) / 7;
  const rows = Math.ceil((offset + values.length) / 7);
  const line = Math.min(step * 1.18, (foot - f.H * 0.235 - top - 40) / rows);
  return {
    y,
    step,
    top,
    places: values.map((v, i) => ({
      x: M + ((i + offset) % 7 + 0.5) * step,
      y: top + 40 + (Math.floor((i + offset) / 7) + 0.5) * line,
      r: v ? Math.min(step, line) * (0.2 + 0.32 * Math.sqrt(v / values[peak])) : 0,
    })),
  };
}

function drawDays(f) {
  if (f.width > W) return wideDays(f);
  const { ctx, info, H, t } = f;
  const { values, peak, day, date, duration } = info.days;
  const month = info.kind === 'month';
  const { y, places, step, top } = dayPlaces(f);
  const follows = f.from === 'minuten';
  const start = follows ? 0.3 : 0.05;
  const foot = floorOf(f);
  const { accent } = tint(f, 'main');
  // Alle Tage steigen gemeinsam. Jeder bleibt bei seinem Wert stehen, der stärkste läuft allein weiter
  const second = Math.max(0, ...values.filter((_, i) => i !== peak)) / values[peak];
  const level = part(t, start, 1.9) ** 1.25;
  const alone = clamp((level - second) / Math.max(0.001, 1 - second));
  const lock = start + 1.9;
  const line = follows ? mix(H * LINE, y, glide(part(t, 0, 0.9))) : y;
  scenery(f, 'main', line, {
    push: follows ? punch(t, lock, 0.4) : driftAt(t) + punch(t, lock, 0.4),
    shade: month ? 0.5 * part(t, 0, 0.6) : 0,
    between: () => {
      if (follows && t < 0.6) {
        const old = signLine(f, info.minutesText);
        drawLine(ctx, old, (W - old.width) / 2, line - signOf(f).y + part(t, 0, 0.45) ** 3 * (old.cap * 1.2 + signOf(f).y + 60), INK);
      }
      if (month) return;
      places.forEach(({ x, h }, i) => {
        const best = i === peak;
        const now = Math.min(h, places[peak].h * level);
        ctx.fillStyle = best && level > second ? accent : INK;
        ctx.globalAlpha = best ? 1 : 1 - 0.45 * alone;
        ctx.fillRect(x, line - now, COLUMN, now + 30);
      });
      ctx.globalAlpha = 1;
    },
  });
  const names = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  if (month) {
    names.forEach((name, i) => say(f, name, M + (i + 0.5) * step, top, SOFT, { align: 'center', size: 38, at: start }));
    places.forEach(({ x, y: cy, r }, i) => {
      const best = i === peak;
      const now = Math.min(r, places[peak].r * level * 1.02);
      if (now > 0) {
        ctx.fillStyle = best && level > second ? accent : INK;
        ctx.globalAlpha = best ? 1 : 1 - 0.45 * alone;
        ctx.beginPath();
        ctx.arc(x, cy, now, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      body(ctx, 36, 700);
      ctx.textAlign = 'center';
      ctx.fillStyle = r ? '#141014' : SOFT;
      ctx.globalAlpha = r ? clamp((now / r) * 2 - 1) : part(t, start, 0.5);
      ctx.fillText(String(i + 1), x, cy + 13);
      ctx.globalAlpha = 1;
    });
  } else {
    names.forEach((name, i) => say(f, name, places[i].x + COLUMN / 2, y + 74, i === peak && t >= lock ? accent : INK, { align: 'center', size: 46, at: start + 0.1 + i * 0.04 }));
  }
  say(f, info.daysLead, M, f.top + 66, INK, { size: 58, at: start });
  slam(f, day, foot - 82, H * 0.075, accent, lock - 0.05);
  say(f, `${date}, ${duration} Musik`, M, foot, INK, { at: lock + 0.25, size: 54 });
}

// ── Titel: beginnt riesig im Cover, die Kamera fährt zurück ──
function songPlaces(f) {
  const song = f.info.tracks[0];
  const foot = floorOf(f);
  const title = block(f.ctx, plain(song.name), W - 2 * M, f.H * 0.2, { maxLines: 3 });
  const start = foot - title.bottom - 104;
  const room = start - f.top - 130;
  const size = Math.min(870, room * 0.9);
  return { title, start, foot, cover: { x: W / 2, y: f.top + 112 + room / 2, size, angle: f.info.kind === 'week' ? -0.055 : 0.05 } };
}
export function drawSong(f) {
  if (f.width > W) return wideSong(f);
  const { ctx, info, art, H, t } = f;
  const song = info.tracks[0];
  const { title, start, foot, cover } = songPlaces(f);
  const k = glide(part(t, 0.3, 1.35));
  scenery(f, 'main', cover.y + cover.size * 0.18, { push: driftAt(t), deep: 0.2 });
  // Von nah: nur ein Ausschnitt, man ahnt das Cover erst
  const near = { x: W / 2, y: H * 0.5, size: H * 1.9, angle: 0 };
  framed(f, art.tracks[0], between(near, cover, k), { zoom: 1 + 0.03 * driftAt(t), rim: 0.018 * k, label: tint(f, 'main').sun });
  if (k < 1) melt(ctx, BLACK, f.top + 260, 0, W, 0.75 * (1 - k));
  say(f, info.songLead, M, f.top + 66, INK, { size: 58, at: 0.25 });
  drawBlock(ctx, title, M, start, INK, (i) => out(part(t, 1.35 + i * 0.1, 0.8)));
  const right = times(song.plays);
  body(ctx, 56, 800);
  const w = ctx.measureText(right).width;
  say(f, song.sub, M, foot, INK, { at: 1.75, size: 56, width: W - 2 * M - w - 50 });
  say(f, right, W - M, foot, tint(f, 'main').accent, { at: 1.85, size: 56, weight: 800, align: 'right' });
}

// ── Top-Titel: fünf Farbbahnen, jede in der Farbe ihres Covers und so lang wie ihr Anteil ──
function bands(f) {
  const { tracks } = f.info;
  const top = f.top + 128;
  const height = (f.bottom ? f.H - f.bottom : f.H) - top;
  const unit = height / (tracks.length + 0.5);
  return tracks.map((song, i) => {
    const h = i ? unit : unit * 1.5;
    return { y: top + (i ? (i + 0.5) * unit : 0), h, w: Math.max(h, W * (song.plays / tracks[0].plays)) };
  });
}
export function drawSongs(f) {
  if (f.width > W) return wideSongs(f);
  const { ctx, info, art, t } = f;
  const list = bands(f);
  const morph = f.from === 'song';
  ground(f);
  say(f, info.songsLead, M, f.top + 66, INK, { size: 58, at: 0.2 });
  // Von unten nach oben zeichnen: das wandernde Cover der Eins liegt über allen
  for (let i = list.length - 1; i >= 0; i--) {
    const { y, h, w } = list[i];
    const song = info.tracks[i];
    const at = 0.3 + i * 0.13;
    const g = out(part(t, at, 0.8));
    const { band } = art.trackColors[i];
    ctx.fillStyle = band;
    ctx.fillRect(0, y, w * g, h - 5);
    const place = { x: (h - 5) / 2, y: y + (h - 5) / 2, size: h - 5, angle: 0 };
    if (i === 0 && morph) framed(f, art.tracks[0], between(songPlaces(f).cover, place, glide(part(t, 0.02, 0.75)), -60), { rim: 0.018 * (1 - part(t, 0.1, 0.6)) });
    else if (g > 0) framed(f, art.tracks[i], { ...place, x: place.x - h * (1 - g) }, { rim: 0 });
    const x = h + 34;
    const opts = { at: at + 0.18, width: W - x - 34 };
    if (i === 0) {
      const name = block(ctx, plain(song.name), opts.width, h * 0.42, { maxLines: 3 });
      const room = y + h * 0.5 + (name.bottom - 118) / 2;
      drawBlock(ctx, name, x, room - name.bottom, INK, (n) => out(part(t, at + 0.35 + n * 0.08, 0.7)));
      say(f, song.sub, x, room + 62, INK, { ...opts, at: at + 0.5, size: 44 });
      say(f, times(song.plays), x, room + 118, INK, { ...opts, at: at + 0.6, size: 44, weight: 900 });
    } else {
      const size = Math.min(84, h * 0.27);
      say(f, `${i + 1}  ${plain(song.name)}`, x, y + h * 0.5 + size * 0.02, INK, { ...opts, size, weight: 900 });
      say(f, [song.sub, times(song.plays)].filter(Boolean).join(' · '), x, y + h * 0.5 + size * 0.78, INK, { ...opts, at: at + 0.26, size: Math.min(44, h * 0.15), weight: 600 });
    }
  }
}
// Abgang: Die Bahnen fahren nacheinander nach links hinaus. px: Leinwandpunkte je Einheit
function leaveSongs(f, image, t) {
  const { ctx } = f;
  const { width } = f;
  const px = image.width / width;
  const list = width > W ? wideBands(f) : bands(f);
  const cuts = [0, ...list.map((b) => b.y), f.H];
  for (let i = 0; i < cuts.length - 1; i++) {
    const x = part(t, i * 0.05, 0.42) ** 2.2 * width * 1.05;
    if (x < width) ctx.drawImage(image, 0, cuts[i] * px, image.width, (cuts[i + 1] - cuts[i]) * px, -x, cuts[i], width, cuts[i + 1] - cuts[i]);
  }
  return t < 0.42 + cuts.length * 0.05;
}

// ── Album: Hülle und Platte laufen über den Bildrand hinaus ──
function albumPlaces(f) {
  const { album } = f.info;
  const title = block(f.ctx, plain(album.name), W - 2 * M, f.H * 0.17, { maxLines: 3 });
  const head = f.top + 118;
  const top = head + title.bottom + 160;
  const end = f.H - f.bottom * 0.75;
  const size = Math.min(940, (end - top) * 0.88);
  const y = top + (end - top) * 0.5;
  const alone = !f.art.album;
  return { title, head, sleeve: { x: size * 0.36, y, size, angle: -0.07 }, record: { x: alone ? W / 2 : W - size * 0.23, y, r: size * (alone ? 0.56 : 0.485) } };
}
export function drawAlbum(f) {
  if (f.width > W) return wideAlbum(f);
  const { ctx, info: { album, albumLead }, art, H, t } = f;
  const { title, head, sleeve, record } = albumPlaces(f);
  const mood = tint(f, 'album');
  scenery(f, 'album', sleeve.y + sleeve.size * 0.12, { push: driftAt(t), deep: 0.3 });
  const turn = Math.min(8, t) * 2.1 - 16.8;
  if (art.album) {
    // Erst die Hülle, dann gleitet die Platte heraus und bleibt über dem Rand stehen
    const g = out(part(t, 0.15, 0.95));
    const slide = glide(part(t, 0.75, 1.2));
    const x = sleeve.x - (1 - g) * (sleeve.size + 200);
    const from = x + sleeve.size * 0.06;
    vinyl(ctx, mix(from, record.x, slide), record.y, record.r, { face: art.album, turn });
    framed(f, art.album, { ...sleeve, x, angle: sleeve.angle - 0.22 * (1 - g) }, { rim: 0.012 });
  } else {
    const g = out(part(t, 0.1, 1.1));
    vinyl(ctx, record.x + (1 - g) * W * 1.2, record.y, record.r, { label: mood.sun, turn: turn + (1 - g) * 4 });
  }
  say(f, albumLead, M, f.top + 66, INK, { size: 58, at: 0.2 });
  drawBlock(ctx, title, M, head, INK, (i) => out(part(t, 1.1 + i * 0.1, 0.8)));
  const right = times(album.plays);
  body(ctx, 52, 800);
  const w = ctx.measureText(right).width;
  const y = Math.min(head + title.bottom + 84, H);
  say(f, album.artist, M, y, INK, { at: 1.45, size: 52, width: W - 2 * M - w - 50 });
  say(f, right, W - M, y, mood.accent, { at: 1.55, size: 52, weight: 800, align: 'right' });
}

// ── Uhr: Die Platte wird zum Zifferblatt. Ein Zeiger läuft den Tag ab und sucht die stärkste Stunde ──
const DIAL = 318;
const dialPlace = (f) => f.width > W
  ? { x: f.width * 0.275, y: (f.H + f.top) / 2, r: DIAL * Math.min(0.86, f.width * 0.00042) }
  : { x: W / 2, y: f.top + 130 + (floorOf(f) - f.H * 0.2 - f.top - 130) / 2, r: DIAL };
function drawClock(f) {
  const { ctx, info, H, t } = f;
  const { peak, hours } = info;
  const { accent } = tint(f, 'uhr');
  const foot = floorOf(f);
  const dial = dialPlace(f);
  const scale = dial.r / DIAL;
  const reach = (f.width > W ? 510 : Math.min(525, dial.y - f.top - 110)) - DIAL - 20;
  const max = hours[peak];
  const start = 0.5;
  const lap = 1.7;
  const lock = start + lap + 0.75;
  const hand = t < start + lap ? 24 * glide(part(t, start, lap)) : 24 + peak * soft(part(t, start + lap, 0.75));
  const done = t >= lock;
  scenery(f, 'uhr', dial.y + 40, { push: driftAt(t) + punch(t, lock, 0.5), shade: 0.18 });
  const k = f.from === 'album' ? glide(part(t, 0, 0.6)) : 1;
  const grow = f.from === 'album' ? 1 : out(part(t, 0, 0.6));
  ctx.save();
  ctx.translate(dial.x, dial.y);
  ctx.scale(scale, scale);
  hours.forEach((value, hour) => {
    const passed = out(clamp((hand - hour) / 2.2));
    const best = done && hour === peak;
    const len = (10 + (reach - 10) * (value / max)) * passed;
    ctx.save();
    ctx.rotate((hour * TAU) / 24);
    ctx.fillStyle = best ? accent : INK;
    ctx.globalAlpha = best || !done ? 1 : 1 - 0.4 * part(t, lock, 0.3);
    const wide = best ? 34 : 24;
    if (passed > 0.01) ctx.fillRect(-wide / 2, -DIAL - 20 - len, wide, len);
    ctx.restore();
  });
  if (!done && t > start) {
    ctx.save();
    ctx.rotate((hand * TAU) / 24);
    ctx.fillStyle = accent;
    ctx.fillRect(-4, -DIAL - 20 - reach, 8, reach);
    ctx.restore();
  }
  ctx.restore();
  const face = f.from === 'album' ? part(t, 0.45, 0.3) : 1;
  if (face < 1) {
    const { record } = f.width > W ? wideAlbumPlaces(f) : albumPlaces(f);
    vinyl(ctx, mix(record.x, dial.x, k), mix(record.y, dial.y, k), mix(record.r, dial.r, k), { face: f.art.album, label: tint(f, 'album').sun, turn: t * 2 });
  }
  ctx.globalAlpha = face;
  ctx.fillStyle = '#0e0c0e';
  ctx.beginPath();
  ctx.arc(dial.x, dial.y, dial.r * grow, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  const ink = part(t, 0.4, 0.3);
  if (ink > 0) {
    ctx.save();
    ctx.globalAlpha = ink;
    ctx.translate(dial.x, dial.y);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.fillStyle = SOFT;
    body(ctx, 36, 700);
    [0, 6, 12, 18].forEach((hour) => {
      const a = (hour * TAU) / 24;
      ctx.fillText(String(hour), Math.sin(a) * (DIAL - 44), 13 - Math.cos(a) * (DIAL - 44));
    });
    const big = 1 + punch(t, lock, 0.14);
    ctx.scale(big, big);
    body(ctx, 162, 900);
    ctx.fillStyle = INK;
    ctx.fillText(`${String(Math.floor(hand + 0.001) % 24).padStart(2, '0')}:00`, 0, 58, 440);
    ctx.restore();
  }
  if (f.width > W) {
    const x = f.width * 0.53;
    const width = f.width * 0.42;
    say(f, info.listenerLead, x, dial.y - 120, INK, { size: 58, at: lock - 0.2 });
    slam(f, info.listener, dial.y + 80, 146, accent, lock, x, width);
    say(f, info.peakText, x, dial.y + 175, INK, { size: 50, at: lock + 0.3, width });
    return;
  }
  say(f, info.listenerLead, M, foot - 96 - H * 0.085 - 40, INK, { size: 58, at: lock - 0.2 });
  slam(f, info.listener, foot - 96, H * 0.085, accent, lock);
  say(f, info.peakText, M, foot, INK, { size: 50, at: lock + 0.3 });
}

// ── Künstler: Blende auf, das Foto füllt das Bild ──
const PHOTO = 0.68;
export function drawArtist(f) {
  if (f.width > W) return wideArtist(f);
  const { ctx, info, art, H, t } = f;
  const artist = info.artists[0];
  const foot = floorOf(f);
  const photo = art.hero;
  const name = block(ctx, plain(artist.name), W - 2 * M, H * (photo ? 0.25 : 0.34), { maxLines: 4 });
  const top = foot - name.bottom - 112;
  if (photo) {
    ground(f);
    picture(ctx, photo, 0, 0, W, H * PHOTO, { fy: 0.25, zoom: 1 + 0.16 * driftAt(t, 7) });
    melt(ctx, BLACK, f.top + 260, 0, W, 0.8);
    melt(ctx, BLACK, H * PHOTO * 0.52, H * PHOTO * 0.985, W, 1, H);
  } else scenery(f, 'artist', H * 0.44, { sun: { x: 760, y: 90, r: 210 } });
  say(f, info.artistLead, M, f.top + 66, INK, { size: 58, at: 0.35 });
  drawBlock(ctx, name, M, top, INK, (i) => out(part(t, 0.95 + i * 0.13, 0.85)));
  const right = times(artist.plays);
  body(ctx, 56, 800);
  const w = ctx.measureText(right).width;
  say(f, artist.time, M, foot, INK, { at: 1.5, size: 56, width: W - 2 * M - w - 50 });
  say(f, right, W - M, foot, tint(f, 'artist').accent, { at: 1.6, size: 56, weight: 800, align: 'right' });
}

// ── Line-up: Das Foto schrumpft auf seinen Platz auf der Bühne, die anderen steigen dahinter auf ──
const STAGE = [[540, -60, 480], [196, -10, 296], [884, -10, 296], [318, -258, 214], [762, -258, 214]];
export function drawLineup(f) {
  if (f.width > W) return wideLineup(f);
  const { ctx, info, art, H, t } = f;
  const { artists } = info;
  const foot = floorOf(f);
  const { accent } = tint(f, 'artist');
  const y = f.top + 140 + Math.min(560, H * 0.225);
  const place = (i) => ({ x: STAGE[i][0], y: y + STAGE[i][1], size: STAGE[i][2], round: true });
  const morph = f.from === 'kuenstler' && art.hero;
  // Die Berge des Jahres ragen höher auf als Meer und Dünen
  scenery(f, 'artist', y + (info.kind === 'year' ? 250 : 130), {
    push: driftAt(t),
    between: () => {
      for (let i = artists.length - 1; i > 0; i--) {
        const g = out(part(t, 0.45 + i * 0.12, 0.9));
        const spot = place(i);
        framed(f, art.artists[i], { ...spot, y: spot.y + (1 - g) * 480 }, { alpha: clamp(g * 5), label: tint(f, 'artist').sun });
      }
    },
  });
  const face = art.artists[0] || art.hero;
  if (morph) {
    // Der Kreis deckt anfangs das ganze Foto der Szene davor, im selben Maßstab
    const k = glide(part(t, 0.02, 0.85));
    const big = H * PHOTO * 1.42;
    framed(f, art.hero, between({ x: W / 2, y: (H * PHOTO) / 2, size: big }, place(0), k), { zoom: mix(1 / 1.42, 1, soft(part(t, 0, 0.55))), rim: 0.021 * Math.max(0, k - 0.15), melted: 1 - soft(part(t, 0.2, 0.5)) });
  } else framed(f, face, { ...place(0), y: place(0).y + (1 - out(part(t, 0.1, 0.9))) * 120 }, { alpha: clamp(t * 4), label: tint(f, 'artist').sun });
  say(f, info.lineupTitle, M, f.top + 66, INK, { size: 58, at: 0.2 });

  // Plakat darunter: die Eins über die volle Breite, die anderen in Zeilen, je weiter hinten, desto kleiner
  const from = y + 250;
  const main = block(ctx, plain(artists[0].name), W - 2 * M, Math.min(H * 0.13, (foot - from) * 0.36), { maxLines: 2 });
  drawBlock(ctx, main, M, from + 60, INK, (i) => out(part(t, 0.75 + i * 0.1, 0.8)));
  const meta = from + 60 + main.bottom + 66;
  say(f, [times(artists[0].plays), artists[0].time].filter(Boolean).join(' · '), W / 2, meta, accent, { at: 1.05, size: 46, align: 'center' });
  const rows = [];
  for (let i = 1; i < artists.length; i += 2) {
    const pair = artists.slice(i, i + 2);
    const size = i === 1 ? 168 : 142;
    const line = row(ctx, pair.map((a) => plain(a.name)), W - 2 * M, size, 56);
    // Zu lange Namen bekommen jeder eine eigene Zeile, statt zu zweit winzig zu werden
    if (pair.length === 2 && line[0].size < 50) pair.forEach((a) => rows.push({ entries: [a], size: size * 0.8 }));
    else rows.push({ entries: pair, size });
  }
  const step = (foot - 36 - meta) / Math.max(1, rows.length);
  let done = 1;
  rows.forEach(({ entries, size }, r) => {
    const base = meta + step * (r + 0.5) + size * 0.42;
    const line = row(ctx, entries.map((a) => plain(a.name)), W - 2 * M, Math.min(size, step * 0.55), 56);
    line.forEach((one, i) => {
      const at = 1.15 + 0.14 * done++;
      const g = out(part(t, at, 0.6));
      if (g <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, base - one.size, W, one.size * 1.3);
      ctx.clip();
      const x = M + one.x + one.width / 2;
      if (one.size < 40) say(f, one.text, x, base, INK, { at, size: 44, weight: 900, align: 'center' });
      else drawPoster(ctx, one.text, x, base + (1 - g) * one.size * 1.3, one.size, INK, 'center');
      ctx.restore();
      // Unter einem ganz kurzen Namen am Rand ragte die Zahl sonst aus dem Bild
      body(ctx, 36, 700);
      const half = ctx.measureText(times(entries[i].plays)).width / 2;
      say(f, times(entries[i].plays), Math.max(M + half, Math.min(W - M - half, x)), base + 50, SOFT, { at: at + 0.1, size: 36, align: 'center' });
    });
  });
}

// ── Übersicht: das Bild zum Teilen ──
// Zwei Spalten mit Bildern, Namen und Zahlen; unten bündig
export function lists(f, at, foot, line) {
  const { ctx, t, info, art } = f;
  const { accent } = tint(f, 'main');
  const height = Math.max(info.artists.length, info.tracks.length, 1) * line;
  const top = foot - height;
  [['Künstler', info.artists, art.artists], ['Titel', info.tracks, art.tracks]].filter(([, entries]) => entries.length).forEach(([title, entries, pics], c, all) => {
    const wide = all.length === 1;
    const x = M + c * 500;
    const end = c || wide ? W - M : M + 448;
    say(f, title, x, top - 28, accent, { at: at + c * 0.04, size: 38, weight: 700 });
    entries.forEach((entry, i) => {
      const from = at + 0.07 + i * 0.09 + c * 0.04;
      const g = out(part(t, from, 0.6));
      if (g <= 0) return;
      const y = top + i * line;
      const pic = line - 14;
      const round = pics === art.artists;
      framed(f, pics[i], { x: x + pic / 2, y: y + pic / 2, size: pic, round }, { alpha: g, rim: 0 });
      body(ctx, 34, 500);
      const plays = count(entry.plays);
      const w = ctx.measureText(plays).width;
      say(f, plays, end, y + pic / 2 + 13, SOFT, { at: from, size: 34, weight: 500, align: 'right' });
      say(f, plain(entry.name), x + pic + 20, y + pic / 2 + 15, INK, { at: from, size: 42, weight: 800, width: end - w - 20 - (x + pic + 20) });
    });
  });
  return top;
}

function drawSummary(f) {
  if (f.width > W) return wideSummary(f);
  const { ctx, t, H, info, art } = f;
  const foot = H - Math.max(f.bottom, 76);
  const rows = Math.max(info.artists.length, info.tracks.length, 1);
  const line = Math.min(108, H * 0.054);
  const listTop = foot - rows * line;
  const figure = fitLine(ctx, info.minutesText, W - 2 * M, H * 0.145);
  const figureY = listTop - 190;
  const cy = (f.top + 60 + figureY - figure.up) / 2;
  scenery(f, 'main', cy + 90, { push: driftAt(t), deep: 0.2 });
  // Fächer aus den drei meistgehörten Covern, die Eins zuletzt und obenauf
  const covers = info.tracks.slice(0, 3);
  const size = Math.min(470, (cy - f.top - 90) * 1.55);
  for (const i of [1, 2, 0]) {
    if (i >= covers.length) continue;
    const side = [0, -1, 1][i];
    const g = out(part(t, 0.05 + (i ? 0.12 : 0), 0.9));
    framed(f, art.tracks[i], { x: W / 2 + side * 262 * g, y: cy + side * side * 40 + (1 - g) * 300, size: i ? size * 0.86 : size, angle: side * 0.16 * g }, { alpha: clamp(g * 3), label: tint(f, 'main').sun });
  }
  say(f, info.short, M, f.top + 56, INK, { at: 0.1, size: 50, weight: 800, width: 620 });
  if (info.dates !== info.short) say(f, info.dates, W - M, f.top + 56, INK, { at: 0.1, size: 42, align: 'right', width: 640 });
  drawLine(ctx, figure, (W - figure.width) / 2, figureY, INK, out(part(t, 0.25, 0.7)));
  say(f, info.facts, M, figureY + 68, INK, { at: 0.6, size: 44 });
  lists(f, 0.7, foot, line);
}

const names = (entries) => entries.map((e) => `${e.name}, ${times(e.plays)}`).join('. ');
const fading = (f, duration = 0.32) => ({ alpha: 1 - soft(part(f.t, 0, duration)) });
// Gleiche Landschaft: Nur der alte Text unter dem Horizont blendet aus
const below = (f) => ({ ...fading(f, 0.28), hole: (ctx) => ctx.rect(0, 0, f.width, (f.width > W ? horizon : f.H * LINE) + 20) });

// Blende: Der stärkste Tag öffnet sich zum Cover
function openDay(f) {
  if (f.from !== 'tage') return fading(f);
  const k = part(f.t, 0, 0.62) ** 2.4;
  if (k >= 1) return null;
  if (f.width > W) return { alpha: 1, hole: wideDayHole(f, k) };
  const { y, places } = dayPlaces(f);
  const p = places[f.info.days.peak];
  return {
    alpha: 1,
    hole: (ctx) => {
      if (p.r) {
        ctx.moveTo(p.x + p.r + k * f.H * 1.2, p.y);
        ctx.arc(p.x, p.y, p.r + k * f.H * 1.2, 0, TAU);
      } else ctx.rect(p.x * (1 - k), (y - p.h) * (1 - k), mix(COLUMN, W, k), mix(p.h, f.H, k));
    },
  };
}
function openDial(f) {
  if (f.from !== 'hoerzeiten') return fading(f);
  const k = part(f.t, 0, 0.7) ** 2.2;
  const dial = dialPlace(f);
  return k >= 1 ? null : { alpha: 1, hole: (ctx) => outline(ctx, { x: dial.x, y: dial.y, size: 2 * (dial.r + k * (f.width > W ? f.width : f.H)), round: true }) };
}

// settle: ab hier läuft nur noch die Kamera aus · hold: so lange bleibt es danach stehen · enter: Übergang, siehe oben ·
// text: dasselbe in Worten für Vorleseprogramme
export const SCENES = [
  { id: 'auftakt', name: 'Auftakt', draw: drawIntro, settle: 2.2, hold: 1.6, text: (i) => `${i.title}. ${i.dateText}` },
  { id: 'minuten', name: 'Minuten', draw: drawMinutes, settle: 2.9, hold: 2.8, enter: (f) => (f.from === 'auftakt' ? below(f) : fading(f)), has: (i) => i.minutes > 0, text: (i) => `Du hast ${i.timeText} Musik gehört.` },
  { id: 'tage', name: 'Hörtage', draw: drawDays, settle: 2.9, hold: 3, enter: (f) => (f.from === 'minuten' ? below(f) : fading(f)), has: (i) => i.days, text: ({ days }) => `Dein stärkster Hörtag: ${days.label}, ${days.duration} Musik.` },
  { id: 'song', name: 'Top-Titel', draw: drawSong, settle: 2.7, hold: 2.6, enter: openDay, has: (i) => i.tracks.length > 0, text: (i) => `${i.songLead}: ${i.tracks[0].name} von ${i.tracks[0].sub}, ${times(i.tracks[0].plays)} gehört` },
  { id: 'songs', name: 'Deine Top-Titel', draw: drawSongs, settle: 2.1, hold: 4.6, enter: (f) => fading(f, 0.22), leave: leaveSongs, has: (i) => i.tracks.length > 2, text: (i) => `${i.songsLead}: ${names(i.tracks)}` },
  { id: 'album', name: 'Top-Album', draw: drawAlbum, settle: 2.5, hold: 2.8, enter: fading, has: (i) => i.album, text: ({ album }) => ['Dein Top-Album', album.name, album.artist, times(album.plays)].filter(Boolean).join(', ') },
  { id: 'hoerzeiten', name: 'Hörzeiten', draw: drawClock, settle: 3.7, hold: 2.6, enter: (f) => fading(f, 0.25), has: (i) => i.hours.some((s) => s > 0), text: (i) => `${i.listenerLead} ${i.listener}. ${i.peakText}.` },
  { id: 'kuenstler', name: 'Top-Künstler', draw: drawArtist, settle: 2.5, hold: 2.8, enter: openDial, has: (i) => i.artists.length > 0, text: (i) => `${i.artistLead}: ${names(i.artists.slice(0, 1))}` },
  { id: 'lineup', name: 'Line-up', draw: drawLineup, settle: 2.6, hold: 4, enter: (f) => fading(f, 0.25), has: (i) => i.artists.length > 2, text: (i) => `${i.lineupLead}: ${names(i.artists)}` },
  { id: 'uebersicht', name: 'Übersicht', draw: drawSummary, settle: 1.9, hold: 0, enter: (f) => fading(f, 0.45), text: (i) => `${i.dateText}. ${i.minutesText} ${i.facts}. Künstler: ${names(i.artists)}. Titel: ${names(i.tracks)}` },
];
export const scenesFor = (info) => SCENES.filter((scene) => !scene.has || scene.has(info));

// Ein Bild der Szene zeichnen, darüber das vergehende Bild der vorigen (before: { image, scene }). Gibt zurück, ob das
// vorige noch gebraucht wird
export function paint(f, scene, before) {
  f.ctx.globalAlpha = 1;
  scene.draw(f);
  if (!before) return false;
  const { ctx, t, H, width } = f;
  if (before.scene.leave) {
    // Eigener Abgang der vorigen Szene
    ctx.save();
    const more = before.scene.leave(f, before.image, t);
    ctx.restore();
    return more;
  }
  const over = scene.enter ? scene.enter(f) : fading(f);
  if (!over || over.alpha <= 0.004) return false;
  ctx.save();
  if (over.hole) {
    ctx.beginPath();
    ctx.rect(0, 0, width, H);
    over.hole(ctx);
    ctx.clip('evenodd');
  }
  ctx.globalAlpha = over.alpha;
  ctx.drawImage(before.image, 0, 0, width, H);
  ctx.restore();
  return true;
}

// Endbild ohne Bedienung. Der Chat bekommt immer das Hochformat mit kleinem Absender.
export function still(canvas, scene, info, art, format = 'portrait') {
  const wide = format === 'landscape';
  canvas.width = wide ? EXPORT_HEIGHT : W;
  canvas.height = wide ? W : EXPORT_HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: !wide });
  const summary = scene.id === 'uebersicht' || scene.id === 'summary';
  const top = wide ? 84 : 48;
  const bottom = wide ? (summary ? 88 : 0) : 138;
  scene.draw({ ctx, width: canvas.width, H: canvas.height, t: 60, top, bottom, from: '', info, art });
  if (wide) return canvas;
  body(ctx, 32, 800);
  ctx.fillStyle = SOFT;
  ctx.textAlign = 'left';
  ctx.fillText('MX Audio', M, EXPORT_HEIGHT - 48);
  if (scene.id !== 'auftakt' && scene.id !== 'uebersicht') {
    ctx.textAlign = 'right';
    body(ctx, 32, 600);
    ctx.fillText(info.dateText, W - M, EXPORT_HEIGHT - 48);
  }
  return canvas;
}
