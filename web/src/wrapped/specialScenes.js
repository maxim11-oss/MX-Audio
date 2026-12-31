import { count } from '../format.js';
import { around, disc, image, mark, mix, phase, pop, smooth, spring, TAU, times } from './draw.js';
import { body, cut } from './type.js';
import { fade, featureName, flare, foil, gradient, line, odometer, panel, shine, sleeve } from './objects.js';

const white = '#fffaf7';
const dark = '#111119';
const colors = ['#89ffe1', '#ffa1bd', '#ffdb71', '#998dff', '#6bbaff', '#c2fa7c', '#ec77df', '#ff9361', '#51ded2', '#b490f3', '#edfaaf', '#5594f8'];

function stage({ wide, w, top, h }, right = false) {
  return {
    x: w * (wide ? right ? .725 : .275 : .5), y: top + h * (wide ? .5 : .284),
    d: Math.min(w * (wide ? .451 : .868), h * (wide ? .882 : .475)),
    cx: w * (wide ? right ? .258 : .742 : .5), cy: top + h * (wide ? .49 : .758),
    width: w * (wide ? .413 : .882), unit: Math.min(wide ? 145 : 168, h * (wide ? .17 : .087)),
  };
}

function stroke(ctx, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

export function obsession(f) {
  const { ctx, ink, t, info: { obsession: o }, art } = f;
  const { x, y, d, cx, cy, width, unit: u } = stage(f);
  // Jede Wiedergabe schlägt einzeln ein, erst langsam, dann immer dichter.
  const born = (i) => .42 + 1.64 * ((i - 1) / Math.max(1, o.plays - 1)) ** .72;
  let n = 0;
  while (n < o.plays && born(n + 1) <= t) n++;
  const beat = n < o.plays ? Math.exp(-9 * (t - born(Math.max(1, n)))) : Math.max(Math.exp(-6 * (t - born(n))), .4 * Math.exp(-7 * ((t * 1.7) % 1)));
  const step = d * .322 / o.plays;
  const spectrum = ctx.createConicGradient(t * .81, x, y);
  ['#ff4e83', '#ffba53', '#fffcbf', '#ff7377', '#b369ff', '#ff93db', '#ff4e83'].forEach((v, i) => spectrum.addColorStop(i / 6, v));
  // Der Pegelkranz schlägt bei jeder Wiedergabe aus.
  ctx.beginPath();
  for (let i = 0; i < 144; i++) {
    const a = i * TAU / 144 - t * .1;
    const wave = Math.abs(Math.sin(i * .41 + t * 4.2) * Math.cos(i * .17 - t * 2.6));
    const from = d * .53, to = from + d * (.006 + .026 * wave + .034 * Math.max(0, beat) * (.4 + .6 * wave)) * pop(t, .2, .9);
    ctx.moveTo(x + from * Math.cos(a), y + from * Math.sin(a));
    ctx.lineTo(x + to * Math.cos(a), y + to * Math.sin(a));
  }
  stroke(ctx, ink, 4);
  disc(ctx, dark, x, y, d * .524);
  // Jede zehnte Rille ist kräftiger. Bei sehr vielen Rillen bleiben auch die Zwischenräume erhalten.
  for (let i = 1; i <= n; i++) {
    const age = t - born(i);
    const r = d * .198 + (i - .5) * step * spring(age, 0, .62);
    ctx.beginPath();
    if (age < 1.1) {
      // Frische Rillen schwingen wie eine angeschlagene Saite.
      const swing = d * .017 * Math.exp(-4.2 * age);
      for (let j = 0; j <= 90; j++) {
        const a = j * TAU / 90;
        const rr = r + swing * Math.sin(9 * a + i) * Math.cos(26 * age);
        ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
      }
      ctx.closePath();
    } else ctx.arc(x, y, r, 0, TAU);
    // Danach läuft Lautstärke von innen nach außen durch die Rillen.
    const loud = 1 + .34 * Math.sin(i * 26 / o.plays - t * 5.4) * phase(age, .4, .6);
    stroke(ctx, age < .16 ? white : i % 10 ? spectrum : white, Math.min(19, step * (i % 10 ? .55 * loud : .84)));
    const a = i * 2.4 + t * (.45 + i % 4 * .2);
    if (i === n || (i % 5 === 0 && n < 36)) flare(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r, i === n ? 51 : 28);
  }
  sleeve(ctx, art.extras?.obsession, x, y, d * .26 * (1 + .1 * Math.max(0, beat)), -.138 + .042 * Math.sin(t * 2), smooth(t, .6, 1.4));
  line(ctx, 'Besessenheit', cx, cy - u * 1.88, width, 49, ink);
  line(ctx, times(n) || '0 Mal', cx, cy - u * .99, width, u * 1.21 * (1 + .055 * Math.max(0, beat) * (n < o.plays ? 1 : 0)), white, 900);
  line(ctx, 'an einem Tag', cx, cy - u * .19, width, Math.max(40, u * .435), ink);
  featureName(ctx, o.name, cx, cy + u * .66, width, Math.max(62, u * .678), false, phase(t, .75, 1.1));
  line(ctx, o.artist, cx, cy + u * 1.35, width, 45, white, 650, 'center', 'normal');
  line(ctx, o.day, cx, cy + u * 1.93, width, 43, ink, 710);
}

// Wem welche Farbe gehört, die meiste Hörzeit zuerst. Nur in der App: Gespeicherte Bilder bleiben ohne Namen.
function legend({ ctx, exporting }, people, shift, x, y, width) {
  if (exporting) return;
  ctx.save();
  body(ctx, 40, 650);
  const entries = people.map((person, i) => ({ ...person, color: colors[(i + shift) % colors.length] }))
    .filter((person) => person.name).sort((a, b) => b.seconds - a.seconds)
    .map(({ name, color }) => {
      const label = cut(ctx, name, 280);
      return { label, color, size: ctx.measureText(label).width + 40 };
    });
  const rows = [[]];
  const used = (row) => row.reduce((sum, { size }) => sum + size + 32, -32);
  for (const [i, entry] of entries.entries()) {
    if (rows.at(-1).length && used([...rows.at(-1), entry]) > width) {
      if (rows.length < 2) rows.push([]);
      else {
        // Der Hinweis auf die übrigen braucht selbst Platz.
        const row = rows.at(-1);
        const rest = () => {
          const label = `und ${entries.length - i + dropped} weitere`;
          return { label, size: ctx.measureText(label).width };
        };
        let dropped = 0;
        while (row.length > 1 && used([...row, rest()]) > width) {
          row.pop();
          dropped++;
        }
        row.push(rest());
        break;
      }
    }
    rows.at(-1).push(entry);
  }
  ctx.restore();
  rows.forEach((row, j) => {
    let left = x - used(row) / 2;
    for (const { label, color, size } of row) {
      if (color) disc(ctx, color, left + 13, y + j * 55, 13);
      line(ctx, label, left + (color ? 40 : 0), y + j * 55, size, 40, white, 650, 'left', 'normal');
      left += size + 32;
    }
  });
}

export function summit(f) {
  const { ctx, ink, t, info: { summit: s } } = f;
  const { x, y, d, cx, cy, width, unit: u } = stage(f);
  const rise = smooth(t, .35, 1.68);
  // Eine Schicht nach der anderen schiebt sich hoch.
  const lift = (i) => Math.max(0, spring(t, .3 + i * Math.min(.2, 1 / s.people.length), 1.25));
  const base = y + .384 * d;
  const sun = y + d * (.09 - .33 * rise);
  for (let i = 1; i < 98; i++) {
    const px = x + d * .49 * Math.sin(i * 6.95);
    const py = y - d * (.201 + .268 * Math.sin(i * 2.71 + t * .16));
    disc(ctx, i % 3 ? '#ffebca9c' : '#fff', px, py, 1 + i % 3);
  }
  // Strahlen drehen sich hinter der Sonne, einzelne Sternschnuppen ziehen vorbei.
  const sx = x + d * .215;
  around(ctx, sx, sun, t * .16, () => {
    ctx.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = i * TAU / 22, far = d * (.29 + .05 * Math.sin(i * 2.6 + t * 2.4)) * rise;
      ctx.moveTo(d * .19 * Math.cos(a - .035), d * .19 * Math.sin(a - .035));
      ctx.lineTo(far * Math.cos(a), far * Math.sin(a));
      ctx.lineTo(d * .19 * Math.cos(a + .035), d * .19 * Math.sin(a + .035));
    }
    ctx.fillStyle = '#ffce7b66';
    ctx.fill();
  });
  for (let i = 0; i < 3; i++) {
    const u = (t * .52 + i * .37) % 1;
    const px = x - d * .5 + d * (u * .8 + i * .16), py = y - d * (.47 - .24 * u - i * .035);
    ctx.beginPath();
    ctx.moveTo(px - d * .085, py - d * .026);
    ctx.lineTo(px, py);
    stroke(ctx, gradient(ctx, px - d * .085, py - d * .026, d * .085, d * .026, ['#fff0', '#ffffffdd']), 3.5 * Math.sin(Math.PI * u));
  }
  disc(ctx, gradient(ctx, 0, sun - d * .18, 0, d * .37, ['#ffffd5', '#ffbf56', '#f1516c']), sx, sun, d * .18);
  // Wandernde Schlitze in der unteren Sonnenhälfte
  ctx.save();
  ctx.beginPath();
  ctx.arc(sx, sun, d * .181, 0, TAU);
  ctx.clip();
  ctx.fillStyle = '#3b1440';
  for (let i = 0; i < 6; i++) {
    const u = (i + t * .5 % 1) / 6;
    ctx.fillRect(sx - d * .2, sun + d * .18 * u, d * .4, d * .0165 * u);
  }
  ctx.restore();
  // Gestapelte Wellen. Genau am Gipfel entspricht die Dicke jeder Schicht ihrem Anteil.
  const layers = s.people.map(({ seconds }, i) => {
    const size = seconds / s.seconds * d * .77 * lift(i);
    const points = [];
    for (let j = -80; j <= 80; j++) {
      const v = j / 80, edge = 1 - v * v;
      const slope = Math.exp(-3.6 * v * v) * (1 - .54 * Math.abs(v));
      const ripple = Math.sin(v * 12 + i * 1.3 + t) + .4 * Math.cos(v * 31 + i - t);
      const wave = edge * (.238 + .762 * slope + v * ripple * .25 + .093 * Math.sin(8 * v) ** 2);
      points.push([x + v * d * .5, wave * size]);
    }
    return points;
  });
  const trails = [];
  const floor = layers[0].map(([px]) => base + d * .056 * Math.cos((px - x) / d * 6));
  layers.forEach((points, i) => {
    const band = colors[(i + 2) % colors.length];
    const top = points.map(([, dy], j) => floor[j] - dy);
    for (let k = 0; k < 8; k++) {
      ctx.beginPath();
      points.forEach(([px], j) => ctx.lineTo(px, mix(top[j], floor[j], k / 8)));
      if (!k) {
        for (let j = points.length - 1; j >= 0; j--) ctx.lineTo(points[j][0], floor[j] + 1);
        ctx.fillStyle = gradient(ctx, x - d * .32, y, d * .62, d * .24, [band, '#221338', band, white, band, '#191937', band]);
        ctx.fill();
      } else stroke(ctx, k === 1 ? '#ffffffcc' : '#140e3070', k === 1 ? 2 : 1.45);
    }
    // Je Person steigt ein Licht über die eigene Schicht. Am Gipfel treffen sich alle.
    const climb = smooth(t, .75 + i * Math.min(.1, .5 / s.people.length), 1.25);
    const side = i % 2 ? -1 : 1;
    if (climb > 0 && climb < 1) trails.push({ band, side, climb, start: 18 + (i * 7) % 30 });
    floor.splice(0, top.length, ...top);
  });
  for (const { band, side, climb, start } of trails) {
    const at = (p) => {
      const j = 80 + side * (80 - start) * (1 - p);
      const low = Math.floor(j), part = j - low;
      return [x + (j - 80) / 80 * d * .5, mix(floor[low], floor[Math.min(160, low + 1)], part) - 9];
    };
    for (let j = 9; j >= 0; j--) {
      ctx.globalAlpha = 1 - j / 10;
      disc(ctx, j ? band : white, ...at(Math.max(0, climb - j * .016)), 17 - j * 1.4);
    }
    ctx.globalAlpha = 1;
  }
  // Unter dem Berg spiegeln sich die Farben in ruhigen Wellen.
  for (let i = 0; i < 42; i++) {
    const row = Math.floor(i / 3);
    const py = base + d * (.068 + row * .0052 * (1 + row * .06));
    const px = x + d * .33 * Math.sin(i * 4.7) * (1 - row / 16) + 9 * Math.sin(t * 2 + i);
    const half = d * (.045 + .04 * Math.abs(Math.sin(i * 2.1 + t * 1.3))) * (1 - row / 17);
    ctx.beginPath();
    ctx.moveTo(px - half, py);
    ctx.lineTo(px + half, py);
    ctx.globalAlpha = rise * (1 - row / 15);
    stroke(ctx, colors[(i % s.people.length + 2) % colors.length], 5);
  }
  ctx.globalAlpha = 1;
  flare(ctx, x, floor[80], 62 + 100 * Math.exp(-3.4 * Math.abs(t - 2.08)) + 9 * Math.sin(t * 6), t * .4);
  line(ctx, 'Gipfeltreffen', cx, cy - u * 1.38, width, u * .706, white, 900, 'center', 'expanded', phase(t, .4, 1.1));
  line(ctx, 'Euer stärkster gemeinsamer Tag', cx, cy - u * .67, width, 44, ink, 650, 'center', 'normal');
  line(ctx, s.day, cx, cy - u * .15, width, 48, white);
  odometer(ctx, s.time, cx, cy + u * .75, width, u * .927, ink, 900, 'expanded', phase(t, .5, 1.75));
  line(ctx, s.group, cx, cy + u * 1.55, width, 53, white);
  legend(f, s.people, 2, cx, cy + u * 1.55 + 80, width);
}

// Die Vorderseite zeigt drei der belegten Hüllen auf geprägter Folie. Beim Umdrehen bleibt die Schrift gerade.
export function producer(f) {
  const { ctx, ink, t, info: { producer: p, guest }, art } = f;
  const { x, y, d, cx, cy, width, unit: u } = stage(f, true);
  // Ein Lichtstrahl liest den Fingerabdruck, dann wirbelt die Karte dreimal herum und liegt offen.
  const spin = 1 - (1 - phase(t, .95, 1.25)) ** 3;
  const tilt = Math.PI * 5 * spin;
  const face = Math.cos(tilt) < 0;
  const turn = smooth(t, 1.2, .8);
  const scale = d / 954;
  // Die Hüllen der Titel kreisen erst um die Karte und verschwinden dann in ihr.
  const orbit = 1 - smooth(t, .8, .62);
  const circling = (front) => {
    if (orbit <= 0) return;
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + t * 2.7;
      if (Math.sin(a) > 0 !== front) continue;
      const size = d * (.115 + .035 * Math.sin(a)) * Math.min(1, orbit * 1.6) * pop(t, .05 * i, .5);
      if (size > 1) sleeve(ctx, art.extras?.covers?.[i % 3], x + d * .49 * orbit * Math.cos(a), y + d * (.15 * Math.sin(a) + .2 * (i % 3 - 1)) * orbit, size, .3 * Math.sin(a + i), .5);
    }
  };
  circling(false);
  around(ctx, x, y, -.12 + .22 * turn + .042 * Math.sin(2 * t), () => {
    ctx.transform(scale * Math.max(.012, Math.abs(Math.cos(tilt))), scale * .128 * Math.sin(tilt), 0, scale, 0, 0);
    const metal = foil(ctx, t);
    panel(ctx, -306, -425, 612, 850, 37, metal, true);
    panel(ctx, -291, -410, 582, 820, 29, gradient(ctx, -180, -400, 310, 820, ['#171331', '#6840bf', '#1d234a', '#120e25']));
    ctx.clip();
    for (let i = 0; i < 53; i++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 97 + i * 5, 135 + i * 7, .042 * i + t * .38, 0, TAU);
      stroke(ctx, metal, i % 6 ? 1 : 4);
    }
    if (face) {
      const covers = art.extras?.covers || [];
      // Vorn springen die Hüllen aus der Mitte an ihren Platz.
      const out = Math.max(0, spring(t, 1.75, 1.1));
      for (const [j, i] of [-1, 1, 0].entries()) sleeve(ctx, covers[(j + 1) % 3], 126 * i * out, -92 + 48 * Math.abs(i) * out, 247 * (.55 + .45 * out), i * .285 * out, .5 + .5 * Math.cos(t * 3 + i));
      panel(ctx, -257, 154, 514, 211, 24, dark);
      line(ctx, count(p.titles), 0, 222, 409, 126, white, 900);
      line(ctx, 'Top-Titel', 0, 314, 436, 63, ink);
      mark(ctx, 0, -314, 75, white);
    } else {
      disc(ctx, dark, 0, 0, 196);
      // Fingerabdruck aus unterbrochenen Rillen. Der Strahl lässt sie aufleuchten.
      const scan = -210 + 420 * (.5 - .5 * Math.cos(phase(t, .1, .95) * TAU));
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < 13; i++) {
        ctx.beginPath();
        for (let j = 0; j <= 80; j++) {
          const a = j * TAU / 80;
          const r = 11 + i * 12.2 + 5 * Math.sin(3 * a + i * .7);
          ctx.lineTo(r * .8 * Math.cos(a) + 9 * Math.sin(i * .6), r * 1.13 * Math.sin(a) - i * 1.4 + 8);
        }
        ctx.setLineDash([38 + i * 13, 13, 74 + i * 5, 17]);
        ctx.lineDashOffset = i * 47;
        stroke(ctx, metal, 6.4);
      }
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = gradient(ctx, 0, scan - 74, 0, 148, ['#8bffde00', '#8bffde66', '#8bffde00']);
      ctx.fillRect(-300, scan - 74, 600, 148);
      ctx.fillStyle = '#eafff8';
      ctx.fillRect(-300, scan - 2, 600, 4);
      ctx.restore();
    }
    ctx.translate(-300, -420);
    shine(ctx, .5 - .5 * Math.cos(3.2 * t), 600, 840);
  });
  circling(true);
  flare(ctx, x + d * .325, y - d * .373, 67 + 28 * Math.sin(t * 3), t * .5);
  line(ctx, 'Die geheime Hand', cx, cy - u * 1.29, width, u * .547, ink, 860);
  fade(ctx, 1 - smooth(t, 1.12, .32), () => {
    line(ctx, guest ? 'Wer steckt dahinter?' : 'Den Namen kennst du vielleicht nicht', cx, cy, width, 48, white);
  });
  fade(ctx, smooth(t, 1.49, .51), () => {
    featureName(ctx, p.name, cx, cy - u * .17, width, u * .89, false, phase(t, 1.55, 1));
    line(ctx, 'Beteiligt an der Produktion von', cx, cy + u * .88, width, 47, ink);
    line(ctx, p.detail, cx, cy + u * 1.47, width, 47, white, 720, 'center', 'normal');
  });
}

// Aus der Fläche folgt der Radius. Die Höhenlinien wandern zum Kern der Insel.
function island(ctx, x, y, radius, seed, t, palette) {
  const size = seed ? 9 : 23;
  for (let j = 0; j < size; j++) {
    const k = j / size;
    const r = radius * (1 - k);
    ctx.beginPath();
    for (let i = 0; i <= 144; i++) {
      const a = i * TAU / 144;
      const d = r * (1 + .116 * Math.sin(4 * a + seed + t * .6 + k * 3) + .087 * Math.cos(7 * a + seed + k) + .036 * Math.sin(15 * a - t + k * 6));
      ctx.lineTo(x + d * Math.cos(a) + k * radius * .19, y + d * Math.sin(a) - k * radius * .22);
    }
    ctx.fillStyle = palette[Math.floor(k * palette.length)];
    ctx.fill();
    stroke(ctx, j ? '#10203288' : '#f6ffff', j ? 1.8 : 3.2);
  }
}

export function territory(f) {
  const { ctx, ink, t, info: { territory: a }, art } = f;
  const { x, y, d, cx, cy, width, unit: u } = stage(f);
  const k = smooth(t, .35, 1.57);
  const share = a.share * k;
  const radius = d * .438 / Math.max(1.03, Math.sqrt(share) + 1.82 * Math.sqrt((1 - share) / 5));
  around(ctx, x, y, -.12 - .8 * (1 - pop(t, .1, 1.7)), () => {
    // Funkstrahl und Messkreise tasten das Gelände ab.
    const sweep = ctx.createConicGradient(t * 1.9, 0, 0);
    sweep.addColorStop(0, ink + '00');
    sweep.addColorStop(.78, ink + '00');
    sweep.addColorStop(.995, ink + '70');
    sweep.addColorStop(1, ink + '00');
    disc(ctx, sweep, 0, 0, d * .5);
    for (let i = 0; i < 3; i++) {
      const u = (t * .33 + i / 3) % 1;
      ctx.beginPath();
      ctx.arc(0, 0, d * .5 * u, 0, TAU);
      ctx.globalAlpha = 1 - u;
      stroke(ctx, ink, 2.5);
    }
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (let i = 0; i < 120; i++) {
      const a = i * TAU / 120 + t * .05, far = i % 10 ? .491 : .474;
      ctx.moveTo(d * .5 * Math.cos(a), d * .5 * Math.sin(a));
      ctx.lineTo(d * far * Math.cos(a), d * far * Math.sin(a));
    }
    stroke(ctx, '#cfffe0bb', 2.4);
    for (let i = -4; i <= 4; i++) {
      for (let j = -4; j <= 4; j++) {
        const px = i * d / 9, py = j * d / 9;
        ctx.beginPath();
        ctx.moveTo(px - 6, py);
        ctx.lineTo(px + 6, py);
        ctx.moveTo(px, py - 6);
        ctx.lineTo(px, py + 6);
        stroke(ctx, '#cae7ff88', 2);
      }
    }
    if (share < 1) {
      for (let i = 0; i < 5; i++) {
        const angle = i * TAU / 5 + .17;
        const r = radius * Math.sqrt((1 - share) / 5);
        const dist = d * .501 - r * .94;
        // Die Insel wird an den Rand gedrängt und zittert dabei.
        const push = mix(.62, 1, Math.max(0, spring(t, .5, 1.6)));
        island(ctx, Math.cos(angle) * push * dist, Math.sin(angle) * push * dist, r, i + 1, t * 1.6, ['#5457b7', '#9590fc', '#e3b4ff', '#ffbeb8']);
      }
    }
    island(ctx, 0, 0, radius * Math.sqrt(share), 0, t, ['#236960', '#37ac82', '#94ffb6', '#d2ff92', '#89ce5a', '#266f5c', '#194c4a', '#212946']);
    // Lichter gehen an, vom Künstler bis zur Küste. Zwei Grenzlinien laufen in Gegenrichtung.
    const land = radius * Math.sqrt(share);
    for (let i = 1; i < 110; i++) {
      const far = Math.sqrt(i / 110), a = i * 2.39996;
      const on = phase(t, .75 + far * .95, .25);
      if (!on || land * far * .78 < d * .15) continue;
      const blink = .55 + .45 * Math.sin(t * 5 + i * 2.7);
      disc(ctx, i % 4 ? '#fffbd0' : '#fff', land * far * .78 * Math.cos(a), land * far * .78 * Math.sin(a), on * (2.6 + 3.6 * blink) + 13 * on * (1 - on));
    }
    ctx.save();
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(d * .485, land * (dir < 0 ? 1.13 : 1.17)), 0, TAU);
      ctx.setLineDash(dir < 0 ? [26, 17] : [5, 21]);
      ctx.lineDashOffset = dir * t * 74;
      ctx.globalAlpha = .8 * smooth(t, .9, .8);
      stroke(ctx, white, 3);
    }
    ctx.restore();
    const photo = d * Math.min(.293, .115 + .33 * Math.sqrt(a.share));
    disc(ctx, dark, 0, 0, photo * .58);
    disc(ctx, ink, 0, 0, photo * .532);
    image(ctx, art.extras?.territory, 0, 0, photo, true);
    flare(ctx, photo * .39, -photo * .366, 53);
  });
  featureName(ctx, a.name, cx, cy - u * 1.23, width, u * .889, false, phase(t, .4, 1.1));
  line(ctx, 'ist dein Revier', cx, cy - u * .36, width, 54, white, 780);
  odometer(ctx, a.percent, cx, cy + u * .664, width, u * 1.31, ink, 900, 'expanded', phase(t, .4, 1.5));
  line(ctx, a.detail, cx, cy + u * 1.63, width, 45, white, 680, 'center', 'normal');
}

// Jede Breite gehört den Konten im Verhältnis ihrer Hörzeit. Ein gemeinsamer Versatz der Küsten
// verformt den Globus, ohne einem Kontinent Fläche von einem anderen zu geben.
const coastAt = (v, t) => .32 * Math.sin(6 * v + .48 * t) + .093 * Math.sin(18 * v - t) + .039 * Math.cos(37 * v + t);
function continent(ctx, angle, span, r, t, color) {
  const coast = (v) => coastAt(v, t);
  const height = Math.min(1, span * 2);
  const steps = Math.ceil(6 + height * 7);
  for (let j = 0; j < steps; j++) {
    const k = j / steps;
    ctx.beginPath();
    for (const dir of [-1, 1]) {
      for (let i = 0; i <= 64; i++) {
        const v = dir * (i / 32 - 1);
        const d = .585 + .405 * v * (1 - .73 * k);
        const edge = Math.sqrt(1 - v ** 4) * (.899 + .066 * Math.sin(14 * d + angle + t) + .032 * Math.cos(d * 33 - t));
        const a = angle + coast(d) + dir * span * .5 * edge * (1 - k);
        ctx.lineTo(r * d * Math.cos(a), r * d * Math.sin(a));
      }
    }
    ctx.closePath();
    ctx.fillStyle = j % 6 === 0 ? color : j % 6 < 4 ? '#07134738' : '#fff3';
    ctx.fill();
    stroke(ctx, j ? '#14204b85' : '#fff9', j ? 1.6 : 2.8);
  }
}

export function globe(f) {
  const { ctx, ink, t, info: { server: s } } = f;
  const { x, y, d, cx, cy, width, unit: u } = stage(f, true);
  const r = d * (.28 + .207 * pop(t, .33, 1.64));
  // Der Globus dreht sich ein, die Kontinente falten sich nacheinander auf.
  const turned = -.31 + t * .183 - 4.4 * (1 - pop(t, .15, 2.2));
  const satellites = (front) => around(ctx, x, y, -.38, () => {
    for (let i = 0; i < 3; i++) {
      const rx = r * (1.13 + i * .07), ry = r * (.3 + i * .16);
      const a = t * (1.5 - i * .33) + i * 2.3;
      for (let j = 14; j >= 0; j--) {
        const b = a - j * .045;
        if (Math.sin(b) > 0 !== front) continue;
        ctx.globalAlpha = (1 - j / 15) * smooth(t, .5, .6);
        disc(ctx, j ? ink : white, rx * Math.cos(b), ry * Math.sin(b), j ? 6 - j * .35 : 10);
      }
      if (front && Math.sin(a) > 0) flare(ctx, rx * Math.cos(a), ry * Math.sin(a), 38, t);
    }
    ctx.globalAlpha = 1;
  });
  satellites(false);
  around(ctx, x, y, turned, () => {
    disc(ctx, ink, 0, 0, r + 4);
    disc(ctx, '#161b40', 0, 0, r);
    ctx.clip();
    for (let j = 1; j <= 8; j++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * Math.sin(j * TAU / 36), r, 0, 0, TAU);
      stroke(ctx, '#9dd9ff62', 1.6);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(0, side * r * j / 9, r * Math.sqrt(1 - (j / 9) ** 2), r * .095, 0, 0, TAU);
        stroke(ctx, '#9dd9ff49', 1.4);
      }
    }
    let angle = -Math.PI * .83;
    const places = [];
    s.people.forEach(({ seconds }, i) => {
      const span = TAU * seconds / s.seconds;
      const grown = Math.max(.02, spring(t, .5 + i * Math.min(.16, .9 / s.people.length), 1.2));
      const middle = angle + span / 2;
      continent(ctx, middle, span * Math.min(1, grown), r, t, colors[i % colors.length]);
      // Städte leuchten auf jedem Kontinent.
      for (let j = 0; j < 4 + span * 9; j++) {
        const far = .34 + .54 * ((j * .618034) % 1);
        const a = middle + coastAt(far, t) + span * .27 * Math.sin(j * 5.3);
        const on = phase(t, 1.2 + j * .02 + i * .06, .3);
        disc(ctx, j % 3 ? '#fff6c4' : white, r * far * Math.cos(a), r * far * Math.sin(a), on * (3 + 3.2 * Math.sin(t * 4.4 + j * 2.9 + i) ** 2));
      }
      places.push(middle + coastAt(.68, t));
      angle += span;
    });
    // Musik fliegt von Kontinent zu Kontinent.
    places.forEach((from, i) => {
      if (i >= 8) return;
      const to = places[(i + 1 + (i % 2 && places.length > 3 ? 1 : 0)) % places.length];
      const at = (v) => {
        const bow = .68 * (1 - 1.15 * v * (1 - v) * 2);
        const [ax, ay, bx, by] = [Math.cos(from), Math.sin(from), Math.cos(to), Math.sin(to)];
        return [r * bow * mix(ax, bx, v), r * bow * mix(ay, by, v)];
      };
      const shown = smooth(t, 1.35 + i * .08, .7);
      if (!shown) return;
      ctx.beginPath();
      for (let j = 0; j <= 24; j++) ctx.lineTo(...at(shown * j / 24));
      stroke(ctx, '#ffffff9c', 2.6);
      const fly = (t * .72 + i * .29) % 1;
      if (shown === 1) for (let j = 7; j >= 0; j--) disc(ctx, j ? '#ffffff66' : white, ...at(Math.max(0, fly - j * .022)), j ? 7 - j * .7 : 9);
    });
    const shade = ctx.createRadialGradient(-r * .16, -r * .21, 0, 0, 0, r);
    for (const [at, color] of [[0, '#fff4'], [.48, '#fff0'], [.89, '#09134375'], [.969, '#1826619e'], [1, '#a7faffc9']]) shade.addColorStop(at, color);
    disc(ctx, shade, 0, 0, r);
  });
  satellites(true);
  flare(ctx, x - r * .73, y - r * .68, 87 + 12 * Math.sin(t * 3.4), t * .3);
  line(ctx, 'Unser Server', cx, cy - u * 1.48, width, u * .676, white, 900, 'center', 'expanded', phase(t, .4, 1.1));
  line(ctx, s.group, cx, cy - u * .75, width, 51, ink);
  odometer(ctx, s.time, cx, cy + u * .148, width, u * .866, white, 900, 'expanded', phase(t, .45, 1.6));
  odometer(ctx, count(s.tracks) + ' Titel', cx, cy + u * 1.057, width, u * .521, ink, 820, 'expanded', phase(t, .65, 1.6));
  odometer(ctx, count(s.artists) + ' Künstler', cx, cy + u * 1.699, width, u * .521, ink, 820, 'expanded', phase(t, .85, 1.6));
  legend(f, s.people, 0, cx, cy + u * 1.699 + 88, width);
}
