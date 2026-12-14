import { block, body, cut, drawBlock, drawLine, drawPoster, fitLine, plain, row } from './type.js';
import { BLACK, FAINT, INK, melt, rgba, SOFT, softOf, tintOf } from './color.js';

// Der Rückblick als Folge von Szenen. Jede Szene ist eine reine Zeichnung zu einem Zeitpunkt: draw(f) mit f.t in Sekunden.
// Die App spielt sie ab (StatStory.jsx), das Bild zum Speichern ist dieselbe Zeichnung an ihrem Ende. So sieht das
// geteilte Bild immer aus wie das gesehene.
// Grund schwarz, große Fotos, Farbe nur aus den Bildern (color.js). Bewegung zeigt, was es ist: Cover fallen auf den
// Stapel, jede Wiedergabe legt eins dazu, aus den Tonspuren der Tage wächst die Zahl, die Uhr dreht zur stärksten Stunde.
//
// Maße: Breite immer 1080, Höhe je nach Gerät 1920 bis 2500. f.top und f.bottom sind von der Bedienung belegt.
export const W = 1080;
export const EXPORT_HEIGHT = 1920;
const M = 56;

const clamp = (v) => Math.max(0, Math.min(1, v));
const out = (v) => 1 - (1 - clamp(v)) ** 5;
const inOut = (v) => ((v = clamp(v)) < 0.5 ? 8 * v ** 4 : 1 - (-2 * v + 2) ** 4 / 2);
// Die Fahrt läuft über die Haltezeit hinaus weich bis zum Standbild aus.
const driftAt = (t) => (1 - clamp(t / 14)) ** 2;
const breath = (t, start) => Math.sin(part(t, start, 10) * Math.PI) ** 2 * (t < start + 10 ? 1 : 0);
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
function vinyl(ctx, x, y, r, label) {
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
}

function ground(f, color) {
  f.ctx.fillStyle = rgba(color);
  f.ctx.fillRect(0, 0, W, f.H);
}
// Foto von oben, das ohne sichtbare Kante in den Grund übergeht. Oben leicht abgedunkelt, damit Schrift und Bedienung
// auch auf hellen Bildern lesbar sind
function photo(f, image, color, height, { fy = 0.2, from = 0.3, drift = 0.06 } = {}) {
  const { ctx, t } = f;
  ctx.save();
  ctx.globalAlpha = out(part(t, 0, 0.9));
  picture(ctx, image, 0, 0, W, height, { fy, zoom: 1 + drift * (driftAt(t)) });
  ctx.restore();
  melt(ctx, BLACK, f.top + 260, 0, W, 0.62);
  melt(ctx, color, height * from, height * 0.97, W, 1, f.H);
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

// Cover mit Schatten als fertiges Bild: Schatten jedes Mal neu zu rechnen kostet am Handy die flüssige Bewegung
const SPRITE = 560;
const PAD = 46;
const sprites = new WeakMap();
function sprite(image) {
  if (sprites.has(image)) return sprites.get(image);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SPRITE + PAD * 2;
  const ctx = canvas.getContext('2d');
  ctx.shadowColor = 'rgba(0,0,0,.6)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 12;
  ctx.fillRect(PAD, PAD, SPRITE, SPRITE);
  ctx.shadowColor = 'transparent';
  picture(ctx, image, PAD, PAD, SPRITE, SPRITE, { fy: 0.5 });
  sprites.set(image, canvas);
  return canvas;
}

// ── Auftakt: die Cover der Woche fallen auf einen Stapel, das meistgehörte zuletzt ──
// Lage je Cover: x und y als Anteil der Fläche, Drehung
const PILE = [[0.14, 0.08, -0.16], [0.86, 0.1, 0.13], [0.05, 0.5, 0.14], [0.95, 0.5, -0.1], [0.3, 0.9, 0.11], [0.84, 0.92, -0.13], [0.2, 0.27, -0.07], [0.8, 0.36, 0.08], [0.14, 0.72, 0.06], [0.74, 0.7, -0.06], [0.52, 0.8, 0.09], [0.6, 0.2, -0.1], [0.48, 0.47, -0.035]];
function drawIntro(f) {
  const { ctx, t, H, info, art } = f;
  ground(f, BLACK);
  const foot = H - Math.max(f.bottom, 84);
  const title = block(ctx, info.title, W - 2 * M, H * 0.14, { maxLines: 1 });
  const titleTop = foot - (info.dates ? 84 : 20) - title.bottom;
  const area = titleTop - 60;
  const pics = art.wall.length ? art.wall : [null];
  const count = Math.max(Math.min(PILE.length, pics.length), 7);
  const spots = PILE.slice(PILE.length - count);
  const size = Math.min(690, area * 0.46);
  const drop = 1.42;
  const impact = drop + 0.54 * 0.9;
  const give = t < impact + 0.26 ? 6 * Math.sin(Math.PI * part(t, impact, 0.26)) ** 2 : 0;
  spots.forEach(([x, y, turn], i) => {
    const last = i === count - 1;
    const u = i / (count - 2);
    const g = last ? part(t, drop, 0.54) : part(t, 1.04 * u * (1.55 - 0.55 * u), 0.38 - 0.14 * u);
    if (g <= 0) return;
    const image = pics[(count - 1 - i) % pics.length];
    // Der freie Fall geht kurz vor dem Aufprall in die Bremsung über.
    const land = last ? (g < 0.8 ? g * g / (0.8 ** 2 * 1.1) : 1 - (1 - out((g - 0.8) * 5)) / 11) : out(g);
    ctx.save();
    ctx.globalAlpha = clamp(g * 3);
    ctx.translate(x * W, y * area + (last ? 0 : give) - (1 - land) * (last ? area : 510));
    ctx.rotate(turn);
    const s = (size * (1 + (1 - land) * 0.24 + (last ? 0.035 * driftAt(t) : 0))) / SPRITE;
    ctx.scale(s, s);
    if (image) ctx.drawImage(sprite(image), -SPRITE / 2 - PAD, -SPRITE / 2 - PAD);
    else picture(ctx, null, -SPRITE / 2, -SPRITE / 2, SPRITE, SPRITE);
    ctx.restore();
  });
  melt(ctx, BLACK, f.top + 120, 0, W, 0.6);
  melt(ctx, BLACK, area * 0.72, titleTop - 30, W, 1, H);
  drawBlock(ctx, title, M, titleTop, INK, growing(f, impact));
  say(f, info.dates ? info.dateText : '', M, foot - 6, INK, { at: 2.26, size: 46 });
}

// ── Minuten: erst laufen die Tonspuren der Tage durch, dann wächst aus ihnen die Zahl, gefüllt mit einem Cover ──
const BARS = 96;
// Höhe der Striche aus der Hörzeit je Stunde, zwischen den Stunden weich. Der Wechsel lang und kurz ist nur Zeichnung
function wave(day, most) {
  return Array.from({ length: BARS }, (_, k) => {
    const at = (k / BARS) * 24 - 0.5;
    const h = Math.floor(at);
    const a = day[(h + 24) % 24] || 0;
    const b = day[(h + 1) % 24] || 0;
    return Math.sqrt((a + (b - a) * (at - h)) / most) * [1, 0.7, 0.88, 0.6][k % 4];
  });
}
let digitLayer = null;
// Ziffern mit dem Bild gefüllt, einmal gerechnet und dann wiederverwendet
function digitsOf(digits, image, H, top, height) {
  const key = [digits.join(), H, top, height].join('|');
  if (digitLayer?.key === key && digitLayer.image === image) return digitLayer.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const line = height / digits.length;
  digits.forEach((text, i) => {
    const cap = line - 34;
    const one = fitLine(ctx, text, W - 2 * 36, cap, true);
    drawLine(ctx, one, 36 + (W - 72 - one.width) / 2, top + i * line + 17 + cap, '#fff');
  });
  ctx.globalCompositeOperation = 'source-in';
  if (image) ctx.drawImage(softOf(image), 0, top, W, height);
  digitLayer = { key, image, canvas };
  return canvas;
}
function drawMinutes(f) {
  const { ctx, t, H, info, art } = f;
  ground(f, BLACK);
  say(f, 'Du hast Musik gehört für', M, f.top + 56, INK, { at: 0, size: 52, weight: 800 });
  const top = f.top + 110;
  const foot = H - Math.max(f.bottom, 84);
  const height = foot - 150 - top;
  const lane = height / 7;
  const step = W / BARS;
  ctx.drawImage(digitsOf(info.digits, art.vivid[0], H, top, height), 0, 0);
  const most = Math.max(1, ...info.week.flat());
  // Was nicht Strich ist, deckt der Grund ab. So braucht es keine zweite Leinwand je Bild
  ctx.fillStyle = rgba(BLACK);
  // Der letzte Strich steht bei 1,35 s. Erst nach 150 ms öffnet sich die Zahl.
  const head = part(t, 0, 1.35);
  const amplitude = 1 + 0.14 * breath(t, 2.98);
  const heights = info.week.map((day) => wave(day, most));
  for (let k = 0; k < BARS; k++) {
    const shown = out(head * BARS - k);
    const full = inOut(part(t, 1.5 + (k / (BARS - 1)) * 0.84, 0.64));
    ctx.fillRect(k * step + step * 0.84, top, step * 0.16 + 0.6, height);
    for (let r = 0; r < 7; r++) {
      const data = Math.max(0.035, heights[r][k]) * 0.9 * shown;
      const tall = lane * (data + (0.985 - data) * full);
      const gap = (lane - tall) / 2;
      ctx.fillRect(k * step - 0.5, top + r * lane - 0.5, step + 1, gap + 0.5);
      ctx.fillRect(k * step - 0.5, top + (r + 1) * lane - gap, step + 1, gap + 0.5);
    }
  }
  // Die Tonspuren selbst liegen leise über allem
  ctx.fillStyle = FAINT;
  ctx.globalAlpha = 1 - 0.45 * part(t, 1.8, 0.8);
  for (let k = 0; k < BARS; k++) {
    const shown = out(head * BARS - k);
    if (shown <= 0) break;
    for (let r = 0; r < 7; r++) {
      const tall = lane * Math.max(0.035, heights[r][k]) * 0.9 * shown * amplitude;
      ctx.fillRect(k * step, top + (r + 0.5) * lane - tall / 2, step * 0.55, tall);
    }
  }
  ctx.globalAlpha = 1;
  if (head > 0 && head < 1) {
    ctx.fillStyle = INK;
    ctx.fillRect(head * W - 2, top, 3, height);
  }
  say(f, info.timeText, M, foot - 62, INK, { at: 2.38, size: 54, weight: 800 });
  say(f, info.hours.some((s) => s > 0) ? info.waveText : '', M, foot - 6, SOFT, { at: 0.7, size: 38, weight: 500 });
}

// ── Song der Woche: jede Wiedergabe legt das Cover einmal auf den Stapel ──
function drawSong(f) {
  const { ctx, t, H, info, art } = f;
  const song = info.tracks[0];
  const tint = tintOf(art.tracks[0]);
  ground(f, tint.mid);
  say(f, info.songLead, M, f.top + 56, INK, { at: 0, size: 50 });
  const top = f.top + 116;
  const foot = H - Math.max(f.bottom, 84);
  const free = foot - top - 290;
  const title = block(ctx, plain(song.name), W - 2 * M, free * 0.42, { maxLines: 3 });
  const size = Math.min(888, free - title.bottom);
  const wave2 = 60 + Math.max(0, free - title.bottom - size) / 2;
  const copies = Math.min(48, Math.max(1, song.plays));
  const endX = W - size - M;
  const finish = Math.min(2.12, 0.8 + (copies - 1) * 0.33);
  let count = 0;
  const gap = Math.min(58, (endX + size * 0.8) / copies);
  for (let i = 0; i < copies; i++) {
    const back = copies - 1 - i;
    const u = i / Math.max(1, copies - 2);
    const arrival = back ? 0.32 + (finish - 0.94) * (1 - (1 - u) ** 3 + u * 0.32) / 1.32 : finish;
    const duration = back ? 0.32 - 0.22 * u : 0.58;
    const deal = part(t, arrival - duration, duration);
    const g = back ? out(deal) : out(deal ** 2);
    // Bei mehr als 48 Wiedergaben steht eine Karte für mehrere Durchläufe.
    if (t >= arrival) count = Math.round(song.plays * (i + 1) / copies);
    if (g <= 0) continue;
    const x = endX - back * gap - (1 - g) * (endX - back * gap + size + 8);
    if (x < -size) continue;
    const y = top + wave2 - Math.cos(back * gap * 0.0085) * wave2;
    // Ein Rand in der Farbe des Grundes trennt die Cover, ganz ohne Schatten
    ctx.fillStyle = rgba(tint.mid);
    ctx.fillRect(x + 5, y - 5, size + 5, size + 10);
    picture(ctx, art.tracks[0], x, y, size, size, { fy: 0.5, zoom: back ? 1 : 1 + 0.04 * driftAt(t) });
  }
  const textTop = foot - 140 - title.bottom;
  drawBlock(ctx, title, M, textTop, INK, growing(f, finish, 0.1));
  say(f, song.sub, M, foot - 66, INK, { at: finish + 0.45, size: 50, weight: 800 });
  say(f, `${times(count)} gehört`, M, foot - 6, SOFT, { at: copies === 1 ? finish : 0.32, size: 46, weight: 500 });
}

// ── Top-Songs: fünf Fotostreifen, von Platz fünf bis Platz eins ──
function drawSongs(f) {
  const { ctx, t, H, info, art } = f;
  ground(f, BLACK);
  const tracks = info.tracks;
  const extra = Math.max(0, f.bottom - 20);
  const small = (H - f.top - extra) * (tracks.length > 4 ? 0.178 : tracks.length > 3 ? 0.21 : 0.26);
  const first = H - extra - small * (tracks.length - 1);
  tracks.forEach((track, i) => {
    const start = i ? [0, 0.42, 0.75, 1][tracks.length - 1 - i] : 1.94;
    const g = out(part(t, start, i ? 0.56 : 0.88));
    if (g <= 0) return;
    const y = i ? first + (i - 1) * small : 0;
    const last = i === tracks.length - 1 && i > 0;
    const h = i ? small + (last ? extra : 0) : first;
    const floor = y + (i ? small : first);
    const { deep } = tintOf(art.tracks[i]);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, W, h);
    ctx.clip();
    ctx.save();
    ctx.translate((1 - g) * (i ? 1 : 1.24) * W * (i % 2 ? -1 : 1), 0);
    // Das Bild wandert langsam durch den Streifen, so sieht man mehr vom Cover
    picture(ctx, art.tracks[i], 0, y, W, h, { fy: 0.3 + 0.16 * (i ? 1 : 1 - driftAt(t)), zoom: 1.04, disc: i ? 1 : 1 + 0.035 * driftAt(t) });
    const shade = ctx.createLinearGradient(0, 0, W, 0);
    for (const [at, alpha] of [[0, 0.92], [0.25, 0.84], [0.5, 0.64], [0.75, 0.48], [1, 0.42]]) shade.addColorStop(at, rgba(deep, alpha));
    ctx.fillStyle = shade;
    ctx.fillRect(0, y, W, h);
    ctx.restore();
    const label = out(part(t, start + (i ? 0.09 : 0.17), i ? 0.48 : 0.76));
    const rank = out(part(t, start + (i ? 0.16 : 0.29), i ? 0.56 : 0.84));
    const cap = (i ? small : Math.min(430, first - f.top - 110)) * (i ? 0.72 : 1);
    const digit = cap / 0.69;
    drawPoster(ctx, String(i + 1), W - 48 + (1 - rank) * (i ? 320 : 540), floor - (i ? (small - cap) / 2 : 44), digit, INK, 'right');
    ctx.translate((label - 1) * (i ? 740 : W), 0);
    const room = 620;
    const px = i ? 38 : 46;
    const title = block(ctx, plain(track.name), room, i ? small * 0.4 : Math.min(230, first * 0.34), { maxLines: 2, gap: 0.12 });
    const below = px * 1.2 + px * 0.82 * 1.35;
    const titleTop = i ? y + Math.max(12, (small - title.bottom - below - 14) / 2) : floor - 44 - below - title.bottom;
    drawBlock(ctx, title, M, titleTop, INK);
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    body(ctx, px, 800);
    ctx.fillText(cut(ctx, track.sub, room), M, titleTop + title.bottom + px * 1.2);
    // Bei einer Single heißt das Album wie der Song, dann genügt das Jahr
    const facts = [times(track.plays), plain(track.album) === plain(track.name) ? '' : track.album, track.year].filter(Boolean).join(', ');
    body(ctx, px * 0.82, 500);
    ctx.fillStyle = 'rgba(243,241,238,.84)';
    ctx.fillText(cut(ctx, facts, room), M, titleTop + title.bottom + below);
    ctx.restore();
  });
  melt(ctx, BLACK, f.top + 110, 0, W, 0.5);
  say(f, info.songsLead, M, f.top + 56, INK, { at: 2.42, size: 50 });
}

// ── Uhr: 24 Stunden als Platte. Sie dreht sich, bis die stärkste Stunde oben steht ──
function drawClock(f) {
  const { ctx, t, H, info, art } = f;
  ground(f, BLACK);
  const { hours, peak } = info;
  const most = Math.max(...hours);
  say(f, info.listenerLead, M, f.top + 56, INK, { at: 0, size: 52, weight: 800 });
  const top = f.top + 108;
  const lock = 2.12;
  const word = fitLine(ctx, info.listener, W - 2 * M, H * 0.15);
  drawLine(ctx, word, M, top + word.up, INK, out(part(t, lock, 0.78)));
  const below = top + word.up + word.down + 74;
  say(f, info.peakText, M, below, SOFT, { at: lock + 0.28, size: 44, weight: 600 });

  const floor = H - Math.max(f.bottom, 60);
  const R = Math.min(W / 2 - 44, (floor - below - 100) / 2);
  const cx = W / 2;
  const cy = (below + 20 + floor) / 2;
  const hub = R * 0.3;
  const step = (Math.PI * 2) / 24;
  const turn = -peak * step - (1 - part(t, 0, lock)) ** 2 * Math.PI * 3.25;
  const piece = (h, r) => {
    const a = turn + h * step - Math.PI / 2;
    ctx.moveTo(cx + Math.cos(a - step / 2 + 0.01) * r, cy + Math.sin(a - step / 2 + 0.01) * r);
    ctx.arc(cx, cy, r, a - step / 2 + 0.01, a + step / 2 - 0.01);
    ctx.arc(cx, cy, hub, a + step / 2 - 0.01, a - step / 2 + 0.01, true);
    ctx.closePath();
  };
  ctx.save();
  const pulse = 0.018 * breath(t, 3);
  if (pulse) {
    ctx.translate(cx, cy);
    ctx.scale(1 + pulse, 1 + pulse);
    ctx.translate(-cx, -cy);
  }
  ctx.beginPath();
  const rim = hub + (R - hub) * out(part(t, 0, 0.7));
  for (let h = 0; h < 24; h++) piece(h, rim);
  ctx.fillStyle = 'rgba(243,241,238,.08)';
  ctx.fill();
  // Die Fläche eines Stücks steht für die Hörzeit, nicht seine Länge: Außen ist ein Stück breiter
  ctx.save();
  ctx.beginPath();
  hours.forEach((seconds, h) => {
    const g = out(part(t, 0.34 * Math.sqrt(h / 23), 0.8));
    if (g > 0 && seconds > 0) piece(h, Math.sqrt(hub ** 2 + (R ** 2 - hub ** 2) * (seconds / most) * Math.min(1, g)));
  });
  ctx.clip();
  const image = art.vivid[1] || art.vivid[0];
  if (image) ctx.drawImage(softOf(image), cx - R, cy - R, R * 2, R * 2);
  else {
    ctx.fillStyle = INK;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  }
  ctx.restore();
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = out(part(t, lock, 0.48));
  drawPoster(ctx, String(peak), cx, cy + R * 0.06, R * 0.27, INK, 'center');
  body(ctx, R * 0.072, 700);
  ctx.fillStyle = SOFT;
  ctx.textAlign = 'center';
  ctx.fillText('Uhr', cx, cy + R * 0.155);
  ctx.restore();
}

// ── Künstler der Woche: ein Foto, ein Name ──
function drawArtist(f) {
  const { ctx, t, H, info, art } = f;
  const artist = info.artists[0];
  const { deep } = tintOf(art.hero[0]);
  ground(f, deep);
  const foot = H - Math.max(f.bottom, 84);
  const name = block(ctx, plain(artist.name), W - 2 * M, H * 0.3, { maxLines: 3 });
  const nameTop = foot - 78 - name.bottom;
  photo(f, art.hero[0], deep, Math.min(H * 0.78, nameTop + 280), { from: 0.42 });
  if (t < 1.55) {
    ctx.fillStyle = rgba(BLACK, 1 - out(t / 1.55));
    ctx.fillRect(0, 0, W, H);
  }
  say(f, info.artistLead, M, f.top + 56, INK, { at: 0.3, size: 50 });
  drawBlock(ctx, name, M, nameTop, INK, (i) => out(part(t, 0.82 + [0, 0.56, 1][i], 1.08)));
  say(f, [`${times(artist.plays)} gehört`, artist.time].filter(Boolean).join(', '), M, foot - 6, INK, { at: 2.32, size: 48 });
}

// ── Line-up: die fünf Künstler wie auf einem Festivalplakat, die Größe folgt dem Rang ──
function drawLineup(f) {
  const { ctx, t, H, info, art } = f;
  const { deep } = tintOf(art.hero[1]);
  ground(f, deep);
  const artists = info.artists;
  const foot = H - Math.max(f.bottom, 84);
  const rows = [artists.slice(1, 3), artists.slice(3, 5)].filter((entries) => entries.length).map((entries, i) => ({ entries, names: row(ctx, entries.map((a) => cutName(a.name)), W - 2 * M, [200, 150][i], 84) }));
  const rowHeight = rows.reduce((sum, r) => sum + r.names[0].size * 0.7 + 118, 0);
  const head = block(ctx, plain(artists[0].name), W - 2 * M, H * 0.25, { maxLines: 2 });
  const headTop = foot - rowHeight - 92 - head.bottom;
  photo(f, art.hero[1], deep, headTop + 400, { from: 0.28 });
  say(f, info.lineupLead, W / 2, f.top + 56, INK, { at: 0.2, size: 50, align: 'center' });
  // Wie beim Ansagen: von unten nach oben, der Headliner zuletzt
  let y = headTop + head.bottom + 92;
  rows.forEach(({ entries, names }, r) => {
    y += names[0].size * 0.7 + 40;
    const g = out(part(t, r ? 0.18 : 0.82, 0.84));
    entries.forEach((artist, i) => {
      const { text, x, width, size } = names[i];
      ctx.save();
      ctx.globalAlpha = g;
      drawPoster(ctx, text, M + x, y + (1 - g) * 50, size, INK);
      const full = [times(artist.plays), artist.time].filter(Boolean).join(', ');
      body(ctx, 34, 600);
      ctx.textAlign = 'center';
      ctx.fillStyle = SOFT;
      ctx.fillText(ctx.measureText(full).width < width + 40 ? full : times(artist.plays), M + x + width / 2, y + 58 + (1 - g) * 50);
      ctx.restore();
    });
    y += 78;
  });
  const at = 1.58;
  drawBlock(ctx, head, M, headTop, INK, growing(f, at, -0.16, 0.94));
  say(f, [times(artists[0].plays), artists[0].time].filter(Boolean).join(', '), W / 2, headTop + head.bottom + 70, INK, { at: at + 0.54, size: 44, align: 'center' });
}
const cutName = (name) => {
  const value = plain(name);
  return value.length > 20 ? `${value.slice(0, 19).trimEnd()}…` : value;
};

// ── Übersicht: das Bild zum Teilen ──
function drawSummary(f) {
  const { ctx, t, H, info, art } = f;
  const { deep } = tintOf(art.hero[2]);
  ground(f, deep);
  const foot = H - Math.max(f.bottom, 76);
  const count = Math.max(info.artists.length, info.tracks.length, 1);
  const line = Math.min(108, H * 0.054);
  const listTop = foot - count * line;
  const figure = fitLine(ctx, info.minutesText, W - 2 * M, H * 0.145);
  const figureY = listTop - 190;
  photo(f, art.hero[2], deep, Math.min(H * 0.74, figureY + 120), { from: 0.3 });
  say(f, info.short, M, f.top + 56, INK, { at: 0.1, size: 50, weight: 800, width: 620 });
  say(f, info.dates, W - M, f.top + 56, INK, { at: 0.1, size: 42, align: 'right', width: 640 });
  const progress = part(t, 0.06, 0.96);
  const minutes = progress === 1 ? info.minutesText : number.format(Math.floor(info.minutes * out(progress)));
  drawLine(ctx, figure, M, figureY, INK, out(part(t, 0.06, 0.54)), minutes);
  say(f, info.facts, M, figureY + 68, INK, { at: 0.48, size: 44 });
  [['Künstler', info.artists, art.artists], ['Songs', info.tracks, art.tracks]].forEach(([title, entries, pics], c) => {
    if (!entries.length) return;
    const x = M + c * 500;
    const end = c ? W - M : M + 448;
    say(f, title, x, listTop - 28, SOFT, { at: 0.55 + c * 0.04, size: 36, weight: 600 });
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
  { id: 'song', name: 'Top-Song', draw: drawSong, settle: 3.17, hold: 3.2, has: (i) => i.tracks.length > 0, text: (i) => `${i.songLead}: ${i.tracks[0].name} von ${i.tracks[0].sub}, ${times(i.tracks[0].plays)} gehört` },
  { id: 'songs', name: 'Top-Songs', draw: drawSongs, settle: 3.07, hold: 4.8, has: (i) => i.tracks.length > 2, text: (i) => `${i.songsLead}: ${names(i.tracks)}` },
  { id: 'hoerzeiten', name: 'Hörzeiten', draw: drawClock, settle: 3, hold: 3.2, has: (i) => i.hours.some((s) => s > 0), text: (i) => `${i.listenerLead} ${i.listener}. ${i.peakText}.` },
  { id: 'kuenstler', name: 'Top-Künstler', draw: drawArtist, settle: 2.92, hold: 3.4, has: (i) => i.artists.length > 0, text: (i) => `${i.artistLead}: ${names(i.artists.slice(0, 1))}` },
  { id: 'lineup', name: 'Line-up', draw: drawLineup, settle: 2.72, hold: 4, has: (i) => i.artists.length > 2, text: (i) => `${i.lineupLead}: ${names(i.artists)}` },
  { id: 'uebersicht', name: 'Übersicht', draw: drawSummary, settle: 1.6, hold: 0, text: (i) => `${i.dateText}. ${i.minutesText} ${i.facts}. Künstler: ${names(i.artists)}. Songs: ${names(i.tracks)}` },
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
