import { paintLandscape } from './landscape.js';
import { block, body, cut, drawBlock, drawLine, fitLine, plain } from './type.js';
import { BLACK, FAINT, INK, melt, rgba, SOFT } from './color.js';

// Der Rückblick als Folge von Szenen. Jede Szene ist eine reine Zeichnung zu einem Zeitpunkt: draw(f) mit f.t in Sekunden.
// Die App spielt sie ab (StatStory.jsx), das Bild zum Speichern ist dieselbe Zeichnung an ihrem Ende. So sieht das
// geteilte Bild immer aus wie das gesehene.
//
// Maße: Breite immer 1080, Höhe je nach Gerät 1920 bis 2500. f.top und f.bottom sind von der Bedienung belegt.
export const W = 1080;
export const EXPORT_HEIGHT = 1920;
const M = 56;

const clamp = (v) => Math.max(0, Math.min(1, v));
const out = (v) => 1 - (1 - clamp(v)) ** 5;
// Die Fahrt läuft über die Haltezeit hinaus weich bis zum Standbild aus.
const driftAt = (t) => (1 - clamp(t / 14)) ** 2;
// Fortschritt eines Abschnitts ab start über duration Sekunden
const part = (t, start, duration) => clamp((t - start) / duration);
const number = new Intl.NumberFormat('de');
const times = (n) => `${number.format(n)} Mal`;

const sizeOf = (image) => [image.naturalWidth || image.width, image.naturalHeight || image.height];
// Bild füllend in ein Rechteck. fy: welcher Teil bei Überhang nach oben kommt, zoom: langsame Fahrt. Ohne Bild eine Platte
function picture(ctx, image, x, y, w, h, { fy = 0.35, zoom = 1, disc = zoom } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (image) {
    const [iw, ih] = sizeOf(image);
    const scale = Math.max(w / iw, h / ih) * zoom;
    ctx.drawImage(image, x + (w - iw * scale) / 2, y + (h - ih * scale) * fy, iw * scale, ih * scale);
  } else {
    ctx.fillStyle = '#1d1d20';
    ctx.fillRect(x, y, w, h);
    vinyl(ctx, x + w / 2, y + h / 2, Math.min(w, h) * 0.4 * disc, '#2b2b2f');
  }
  ctx.restore();
}
function vinyl(ctx, x, y, r, label, turn = 0) {
  ctx.fillStyle = '#111113';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.006);
  ctx.strokeStyle = 'rgba(255,255,255,.07)';
  for (let q = r * 0.42; q < r * 0.97; q += r * 0.045) {
    ctx.beginPath();
    ctx.arc(x, y, q, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = label;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.strokeStyle = 'rgba(255,244,221,.25)';
  ctx.lineWidth = r * .035;
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, r * .87, .1, .84);
    ctx.stroke();
    ctx.rotate(Math.PI);
  }
  ctx.fillStyle = '#181313';
  ctx.fillRect(-r * .13, -r * .21, r * .26, r * .045);
  ctx.beginPath();
  ctx.arc(0, 0, r * .04, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function ground(f, color) {
  f.ctx.fillStyle = rgba(color);
  f.ctx.fillRect(0, 0, W, f.H);
}
// Kleine Zeile, schiebt sich hinter einer Kante hoch. Zu lange Texte laufen erst schmaler, dann kleiner, zuletzt gekürzt
function say(f, text, x, y, color, { at = 0, size = 46, weight = 700, width = W - 2 * M, align = 'left' } = {}) {
  const g = out(part(f.t, at, 0.6));
  if (g <= 0 || !text) return;
  const { ctx } = f;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y - size, W, size * 1.32);
  ctx.clip();
  body(ctx, size, weight);
  if (ctx.measureText(text).width > width) {
    body(ctx, size, weight, 'condensed');
    const slim = ctx.measureText(text).width;
    if (slim > width) body(ctx, Math.max(size * 0.74, (size * width) / slim), weight, 'condensed');
  }
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(cut(ctx, text, width), x, y + (1 - g) * size * 1.35);
  ctx.restore();
}
const growing = (f, at, gap = 0.09, duration = 0.85) => (i) => out(part(f.t, at + i * gap, duration));

function scenery(f, top, height, intro = false) {
  const { ctx, art, t } = f;
  ctx.save();
  ctx.translate(0, top);
  ctx.scale(W / 900, height / 1600);
  paintLandscape(ctx, art.backdrop, t, intro ? art.label : '');
  ctx.restore();
}

function drawIntro(f) {
  const { info, H } = f;
  scenery(f, 0, H, true);
  const y = H * .745;
  say(f, (info.dates || info.short).toUpperCase(), M, y, INK, { size: 40 });
  say(f, info.kind === 'week' ? 'Deine Woche' : 'Dein Monat', M, y + 145, INK, { at: .18, size: 143, weight: 900 });
  say(f, 'in Musik.', M, y + 278, INK, { at: .32, size: 143, weight: 900 });
}

function drawDays(f) {
  const { ctx, H, info, t } = f;
  const { values, peak, offset, label, duration } = info.days;
  const month = info.kind === 'month';
  const step = (W - 2 * M) / 7;
  const top = f.top + 260;
  const foot = H - Math.max(f.bottom, 120);
  const height = foot - top - 400;
  horizon(f, H * .56, .54);
  say(f, month ? 'Dein Hörkalender' : 'Deine sieben Tage', M, f.top + 80, INK, { size: 74 });
  ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].forEach((day, i) => {
    say(f, day, M + (i + .5) * step, top - 55, SOFT, { align: 'center', size: 40 });
  });
  const row = height / Math.ceil((offset + values.length) / 7);
  values.forEach((value, i) => {
    const cell = i + offset;
    const x = M + (cell % 7 + .5) * step;
    const ratio = value / values[peak];
    const reveal = out(part(t, i * .8 / values.length, .65));
    ctx.fillStyle = i === peak ? '#ff824a' : INK;
    if (month) {
      const y = top + (Math.floor(cell / 7) + .5) * row;
      if (value) {
        ctx.beginPath();
        ctx.arc(x, y, (30 + 32 * Math.sqrt(ratio)) * reveal, 0, Math.PI * 2);
        ctx.fill();
      }
      say(f, String(i + 1), x, y + 13, value ? '#180f0e' : SOFT, { size: 36, align: 'center', at: i * .8 / values.length + .15 });
    } else {
      const h = Math.max(3, height * ratio * reveal);
      ctx.fillRect(x - 48, top + height - h, 96, h);
    }
  });
  say(f, 'Dein stärkster Hörtag', M, foot - 216, SOFT, { at: .85 });
  say(f, label, M, foot - 90, INK, { at: 1, size: 92, weight: 900 });
  say(f, duration + ' Musik', M, foot, INK, { at: 1.15, size: 58 });
}

function drawAlbum(f) {
  const { ctx, info: { album }, art, H, t } = f;
  horizon(f, H * .48);
  say(f, 'Dein Top-Album', M, f.top + 60, INK, { size: 54 });
  const foot = H - Math.max(f.bottom, 100);
  const title = block(ctx, album.name, W - 2 * M, (foot - f.top) * .28, { maxLines: 3 });
  const y = foot - title.bottom - 145;
  const size = Math.min(690, y - f.top - 295);
  const top = (f.top + 120 + y - size) / 2;
  const reveal = out(part(t, .52, 1.65));
  const shift = art.album ? size * .17 * reveal : 0;
  ctx.save();
  ctx.globalAlpha = out(part(t, art.album ? .35 : 0, .45));
  vinyl(ctx, W / 2 + shift, top + size / 2, size * .48, '#ff7845', Math.min(7, t) * 2.45);
  ctx.restore();
  if (art.album) framed(f, art.album, W / 2 - shift, top + size / 2, size, -.12);
  drawBlock(ctx, title, M, y, INK, growing(f, .6));
  say(f, album.artist, M, foot - 67, INK, { at: .9, size: 50 });
  say(f, times(album.plays) + ' gehört', M, foot, SOFT, { at: 1.1 });
}

const accent = (f) => f.info.kind === 'week' ? '#ffc274' : '#ff9467';
const floorOf = (f) => f.H - Math.max(f.bottom, 112);

// Den Horizont je nach Motiv verschieben. Dasselbe Bild wird auch beim Export verwendet.
function horizon(f, y, shade = 0) {
  const { ctx, H } = f;
  ground(f, BLACK);
  const height = Math.max(1400, y * 2.4);
  const top = y - height * .42;
  scenery(f, top, height);
  if (shade) {
    ctx.fillStyle = rgba(BLACK, shade);
    ctx.fillRect(0, 0, W, H);
  }
  melt(ctx, BLACK, f.top + 180, 0, W, .65);
  melt(ctx, BLACK, y, y + height * .27, W, 1, H);
}

function headline(f, text, y, height, color = INK, at = .1) {
  const line = fitLine(f.ctx, text, W - 2 * M, height);
  drawLine(f.ctx, line, (W - line.width) / 2, y, color, out(part(f.t, at, .85)));
}

function framed(f, image, cx, cy, size, angle, at = 0, round = false) {
  const { ctx, t } = f;
  const g = part(t, at, .92);
  if (!g) return;
  ctx.save();
  const travel = (1 - g) ** 3 * Math.cos(g * 5.2);
  const scale = 1 - travel * (round ? .24 : .13);
  ctx.globalAlpha = out(g * 2);
  ctx.translate(cx - size * angle * travel, cy + size * .44 * travel);
  ctx.scale(scale, scale);
  ctx.rotate(angle * (1 + travel * 1.7));
  ctx.beginPath();
  if (round) ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
  else ctx.rect(-size / 2, -size / 2, size, size);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.clip();
  const edge = size * .48;
  if (round) {
    ctx.beginPath();
    ctx.arc(0, 0, edge, 0, Math.PI * 2);
    ctx.clip();
  }
  picture(ctx, image, -edge, -edge, 2 * edge, 2 * edge, { zoom: 1 + .04 * driftAt(t) });
  ctx.restore();
}

function drawMinutes(f) {
  const { ctx, info, H, t } = f;
  const foot = floorOf(f);
  horizon(f, H * .48);
  say(f, 'Deine Hörzeit', M, f.top + 70, INK, { size: 60 });
  const progress = 1 - (1 - part(t, .1, 1.55)) ** 3;
  const minutes = number.format(Math.round(info.minutes * progress));
  const line = fitLine(ctx, info.minutesText, W - 2 * M, H * .16);
  drawLine(ctx, line, (W - line.width) / 2, H * .36, INK, out(part(t, 0, .45)), minutes);
  say(f, info.minutes === 1 ? 'Minute' : 'Minuten', M, H * .36 + 110, INK, { size: 90, at: .45 });
  const peak = Math.max(...info.hours);
  if (peak) {
    const base = foot - 240;
    info.hours.forEach((value, i) => {
      const h = Math.max(5, value / peak * H * .155 * out(part(t, .35 + i * .04, .75)));
      ctx.fillStyle = i === info.peak ? accent(f) : INK;
      ctx.fillRect(M + i * 40, base - h, 26, h);
    });
    say(f, '0 Uhr', M, base + 52, SOFT, { size: 36 });
    say(f, '23 Uhr', W - M, base + 52, SOFT, { size: 36, align: 'right' });
  }
  say(f, info.timeText, M, foot, INK, { size: 74, weight: 900, at: .9 });
}

function drawSong(f) {
  const { ctx, info, art, H } = f;
  const song = info.tracks[0];
  const foot = floorOf(f);
  const title = block(ctx, plain(song.name), W - 2 * M, H * .2, { maxLines: 3 });
  const start = foot - title.bottom - 110;
  const cy = (start + f.top + 126) / 2;
  const size = Math.min(646, (start - f.top - 180) * .74);
  horizon(f, cy, .12);
  say(f, info.songLead, M, f.top + 66, INK, { size: 58 });
  const angle = info.kind === 'week' ? -.13 : .12;
  framed(f, art.tracks[0], W / 2, cy, size, angle);
  ctx.save();
  ctx.translate(775, cy + size * .41);
  ctx.rotate(-angle);
  const stamp = out(part(f.t, .48, .55));
  ctx.scale(stamp, stamp);
  ctx.fillStyle = accent(f);
  ctx.beginPath();
  ctx.ellipse(0, 0, 201, 105, 0, 0, Math.PI * 2);
  ctx.fill();
  body(ctx, 110, 900);
  ctx.fillStyle = '#21110f';
  ctx.textAlign = 'center';
  ctx.fillText(number.format(Math.round(song.plays * out(part(f.t, .2, 1.65)))) + '×', 0, 37, 340);
  ctx.restore();
  drawBlock(ctx, title, M, start, INK, growing(f, .6));
  say(f, song.sub, M, foot, accent(f), { at: .9, size: 61 });
}

function drawSongs(f) {
  const { ctx, info, art, H } = f;
  const foot = floorOf(f);
  const first = H * .38;
  const row = (foot - first) / info.tracks.length;
  horizon(f, first - 145);
  headline(f, 'Top-Titel', f.top + 245, 168);
  info.tracks.forEach((song, i) => {
    const y = first + row * (i + .5);
    const at = .2 + i * .16;
    const size = Math.min(202, row * .78);
    const color = i === 0 ? accent(f) : INK;
    ctx.fillStyle = FAINT;
    ctx.fillRect(M, y - row / 2, W - 2 * M, 2);
    say(f, String(i + 1), M, y + 49, color, { size: 144, width: 110, weight: 900, at });
    framed(f, art.tracks[i], 287, y, size, (i % 2 ? .05 : -.05), at);
    const opts = { at, width: W - M - 425 };
    say(f, song.name, 425, y - 25, color, { ...opts, size: 80, weight: 900 });
    say(f, [song.sub, times(song.plays)].filter(Boolean).join(' · '), 425, y + 37, INK, { ...opts, size: 43 });
    say(f, [song.album, song.year].filter(Boolean).join(' · '), 425, y + 90, SOFT, { ...opts, size: 36 });
  });
}

function drawClock(f) {
  const { ctx, info, H } = f;
  const { peak, hours } = info;
  const cy = H * .43;
  const foot = floorOf(f);
  const max = hours[peak];
  horizon(f, cy, .25);
  ctx.save();
  ctx.translate(W / 2, cy);
  ctx.fillStyle = '#190f10';
  ctx.beginPath();
  ctx.arc(0, 0, 331, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(-1.6 * (1 - part(f.t, 0, 1.6)) ** 3);
  hours.forEach((value, hour) => {
    ctx.fillStyle = hour === peak ? accent(f) : INK;
    const len = 17 + 140 * value / max * out(part(f.t, hour * .045, .7));
    ctx.fillRect(-10, -344 - len, 20, len);
    ctx.rotate(Math.PI / 12);
  });
  ctx.restore();
  say(f, String(peak).padStart(2, '0') + ':00', W / 2, cy + 56, INK, { size: 188, weight: 900, align: 'center', width: 565 });
  say(f, info.listenerLead, M, foot - 370, INK, { size: 60, at: .6 });
  headline(f, info.listener, foot - 132, 186, accent(f), .8);
  say(f, info.peakText, M, foot, INK, { size: 50, at: 1.2 });
}

function drawArtist(f) {
  const { ctx, info, art, H } = f;
  const artist = info.artists[0];
  const foot = floorOf(f);
  const name = block(ctx, plain(artist.name), W - 2 * M, H * .24, { maxLines: 3 });
  const top = foot - name.bottom - 118;
  const cy = (top + f.top + 115) / 2;
  const size = Math.min(795, top - f.top - 210);
  horizon(f, cy + 80);
  say(f, info.artistLead, M, f.top + 68, INK, { size: 58 });
  framed(f, art.hero[0], W / 2, cy, size, 0, .1, true);
  drawBlock(ctx, name, M, top, INK, growing(f, .5));
  say(f, [times(artist.plays), artist.time].filter(Boolean).join(' · '), M, foot, accent(f), { at: 1.1, size: 67 });
}

function drawLineup(f) {
  const { info, art, H } = f;
  const foot = floorOf(f);
  const start = H * .28;
  horizon(f, start + 80, .35);
  headline(f, 'Line-up', f.top + 228, 163);
  say(f, info.short, W / 2, f.top + 320, INK, { align: 'center', size: 53 });
  const rows = Math.ceil((info.artists.length - 1) / 2);
  const h = (foot - start) / (rows + 1.15);
  info.artists.forEach((artist, i) => {
    const x = i === 0 || (i === info.artists.length - 1 && i % 2) ? W / 2 : i % 2 ? 287 : 793;
    const y = start + (i ? Math.ceil(i / 2) + .15 : 0) * h;
    const size = Math.min(i ? 311 : 410, h * (i ? .59 : .68));
    const at = .16 + .34 * i;
    framed(f, art.artists[i] || (i === 0 && art.hero[1]), x, y + size / 2, size, 0, at, true);
    const opts = { align: 'center', width: i ? 448 : 960, at };
    say(f, artist.name, x, y + size + (i ? 84 : 117), INK, { ...opts, size: i ? 69 : 110, weight: 900 });
    say(f, [times(artist.plays), artist.time].filter(Boolean).join(' · '), x, y + size + (i ? 139 : 177), accent(f), { ...opts, size: 39 });
  });
}

// ── Übersicht: das Bild zum Teilen ──
function drawSummary(f) {
  const { ctx, t, H, info, art } = f;

  const foot = H - Math.max(f.bottom, 76);
  const count = Math.max(info.artists.length, info.tracks.length, 1);
  const line = Math.min(108, H * 0.054);
  const listTop = foot - count * line;
  const figure = fitLine(ctx, info.minutesText, W - 2 * M, H * 0.145);
  const figureY = listTop - 190;
  const cy = (f.top + figureY - figure.up) / 2;
  horizon(f, cy, .18);
  const covers = art.tracks.slice(0, 3);
  const size = Math.min(425, (cy - f.top - 55) * 1.48);
  for (const i of [1, 2, 0]) {
    if (i >= covers.length) continue;
    const side = [0, -1, 1][i];
    framed(f, covers[i], W / 2 + side * 251, cy + side * side * 35, size, side * .22, i * .08);
  }
  say(f, info.short, M, f.top + 56, INK, { at: 0.1, size: 50, weight: 800, width: 620 });
  say(f, info.dates, W - M, f.top + 56, INK, { at: 0.1, size: 42, align: 'right', width: 640 });
  const progress = part(t, 0.06, 0.96);
  const minutes = progress === 1 ? info.minutesText : number.format(Math.floor(info.minutes * out(progress)));
  drawLine(ctx, figure, M, figureY, INK, out(part(t, 0.06, 0.54)), minutes);
  say(f, info.facts, M, figureY + 68, INK, { at: 0.48, size: 44 });
  [['Künstler', info.artists, art.artists], ['Titel', info.tracks, art.tracks]].forEach(([title, entries, pics], c) => {
    if (!entries.length) return;
    const x = M + c * 500;
    const end = c ? W - M : M + 448;
    say(f, title, x, listTop - 28, accent(f), { at: 0.55 + c * 0.04, size: 36, weight: 600 });
    entries.forEach((entry, i) => {
      const at = [0.62, 0.73, 0.82, 0.9, 0.96][i] + c * 0.04;
      const g = out(part(t, at, 0.6));
      if (g <= 0) return;
      const y = listTop + i * line;
      const pic = line - 14;
      ctx.save();
      ctx.globalAlpha = g;
      picture(ctx, pics[i], x, y, pic, pic);
      ctx.restore();
      body(ctx, 34, 500);
      const plays = number.format(entry.plays);
      const w = ctx.measureText(plays).width;
      say(f, plays, end, y + pic / 2 + 13, SOFT, { at, size: 34, weight: 500, align: 'right' });
      say(f, plain(entry.name), x + pic + 20, y + pic / 2 + 15, INK, { at, size: 42, weight: 800, width: end - w - 20 - (x + pic + 20) });
    });
  });
}

const names = (entries) => entries.map((e) => `${e.name}, ${times(e.plays)}`).join('. ');
// settle: ab hier läuft nur noch die Haltebewegung · hold: so lange bleibt es danach stehen · text: dasselbe in Worten für Vorleseprogramme
export const SCENES = [
  { id: 'auftakt', name: 'Auftakt', draw: drawIntro, settle: 2.86, hold: 1.8, text: (i) => `${i.title}. ${i.dateText}` },
  { id: 'minuten', name: 'Minuten', draw: drawMinutes, settle: 2.98, hold: 3.4, has: (i) => i.minutes > 0, text: (i) => `Du hast ${i.timeText} Musik gehört.` },
  { id: 'tage', name: 'Hörtage', draw: drawDays, settle: 1.8, hold: 3.8, has: (i) => i.days, text: ({ days }) => `Dein stärkster Hörtag: ${days.label}, ${days.duration} Musik.` },
  { id: 'song', name: 'Top-Titel', draw: drawSong, settle: 3.17, hold: 3.2, has: (i) => i.tracks.length > 0, text: (i) => `${i.songLead}: ${i.tracks[0].name} von ${i.tracks[0].sub}, ${times(i.tracks[0].plays)} gehört` },
  { id: 'songs', name: 'Deine Top-Titel', draw: drawSongs, settle: 3.07, hold: 4.8, has: (i) => i.tracks.length > 2, text: (i) => `${i.songsLead}: ${names(i.tracks)}` },
  { id: 'album', name: 'Top-Album', draw: drawAlbum, settle: 2.2, hold: 3.5, has: (i) => i.album, text: ({ album }) => ['Dein Top-Album', album.name, album.artist, times(album.plays)].filter(Boolean).join(', ') },
  { id: 'hoerzeiten', name: 'Hörzeiten', draw: drawClock, settle: 3, hold: 3.2, has: (i) => i.hours.some((s) => s > 0), text: (i) => `${i.listenerLead} ${i.listener}. ${i.peakText}.` },
  { id: 'kuenstler', name: 'Top-Künstler', draw: drawArtist, settle: 2.92, hold: 3.4, has: (i) => i.artists.length > 0, text: (i) => `${i.artistLead}: ${names(i.artists.slice(0, 1))}` },
  { id: 'lineup', name: 'Line-up', draw: drawLineup, settle: 2.72, hold: 4, has: (i) => i.artists.length > 2, text: (i) => `${i.lineupLead}: ${names(i.artists)}` },
  { id: 'uebersicht', name: 'Übersicht', draw: drawSummary, settle: 1.6, hold: 0, text: (i) => `${i.dateText}. ${i.minutesText} ${i.facts}. Künstler: ${names(i.artists)}. Titel: ${names(i.tracks)}` },
];
// Dauer der Überblendung zwischen zwei Szenen
export const CUT = 0.45;
export const scenesFor = (info) => SCENES.filter((scene) => !scene.has || scene.has(info));

// Fertiges Bild, 1080 × 1920, mit kleinem Absender oben rechts bzw. unten
export function still(canvas, scene, info, art) {
  canvas.width = W;
  canvas.height = EXPORT_HEIGHT;
  const ctx = canvas.getContext('2d');
  scene.draw({ ctx, H: EXPORT_HEIGHT, t: 60, top: 64, bottom: 138, info, art });
  body(ctx, 32, 800);
  ctx.fillStyle = SOFT;
  ctx.textAlign = 'left';
  ctx.fillText('MX Audio', M, EXPORT_HEIGHT - 52);
  if (scene.id !== 'auftakt' && scene.id !== 'uebersicht') {
    ctx.textAlign = 'right';
    body(ctx, 32, 600);
    ctx.fillText(info.dateText, W - M, EXPORT_HEIGHT - 52);
  }
  return canvas;
}
