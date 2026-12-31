import { around, disc, image, mark, phase, pop, rect, spring, TAU, times } from './draw.js';
import { body, cut, plain } from './type.js';

// enter: 0 bis 1, die Buchstaben schießen nacheinander aus der Grundlinie. Bei 1 steht die ganze Zeile unverändert da.
export function line(ctx, text, x, y, width, size, color, weight = 800, align = 'center', stretch = 'expanded', enter = 1) {
  if (!text || enter <= 0) return;
  ctx.save();
  ctx.textAlign = align;
  ctx.fillStyle = color;
  body(ctx, size, weight, stretch);
  if (stretch !== 'extra-condensed' && ctx.measureText(text).width > width * 1.09) {
    body(ctx, size, weight, 'normal');
    if (ctx.measureText(text).width > width * 1.17) body(ctx, size, weight, 'condensed');
  }
  const label = cut(ctx, text, width * 1.29);
  if (enter < 1) letters(ctx, label, x, y, width, size, align, enter);
  else ctx.fillText(label, x, y + size * .334, width);
  ctx.restore();
}

// Jede Buchstabenspalte zeigt einen Ausschnitt der ganzen Zeile. So bleiben Laufweite und Unterschneidung wie im Endbild.
function columns(ctx, label, x, width, align) {
  const chars = Array.from(label);
  const full = ctx.measureText(label).width;
  const k = Math.min(1, width / full);
  const left = align === 'left' ? x : align === 'right' ? x - full * k : x - full * k / 2;
  let start = 0;
  return chars.map((char, i) => {
    const end = ctx.measureText(chars.slice(0, i + 1).join('')).width;
    const column = { char, left: left + start * k, right: left + end * k, k };
    start = end;
    return column;
  });
}

function letters(ctx, label, x, y, width, size, align, enter) {
  const all = columns(ctx, label, x, width, align);
  all.forEach((column, i) => {
    const p = spring(enter, .5 * i / all.length, .5);
    if (p <= 0) return;
    ctx.save();
    ctx.beginPath();
    const from = i ? column.left : column.left - size, to = i === all.length - 1 ? column.right + size : column.right;
    ctx.rect(from, y - size * .74, to - from, size * 1.34);
    ctx.clip();
    ctx.fillText(label, x, y + size * (.334 + 1.25 * (1 - p)), width);
    ctx.restore();
  });
}

// Rollenzähler: Jede Ziffer läuft auf einer eigenen Walze und rastet von links nach rechts ein.
export function odometer(ctx, text, x, y, width, size, color, weight, stretch, k) {
  if (k >= 1) return line(ctx, text, x, y, width, size, color, weight, 'center', stretch);
  ctx.save();
  ctx.fillStyle = color;
  body(ctx, size, weight, stretch);
  ctx.textAlign = 'center';
  if (stretch === 'expanded' && ctx.measureText(text).width > width * 1.09) {
    body(ctx, size, weight, 'normal');
    if (ctx.measureText(text).width > width * 1.17) body(ctx, size, weight, 'condensed');
  }
  const all = columns(ctx, text, x, width, 'center');
  const alpha = ctx.globalAlpha;
  all.forEach(({ char, left, right, k: squeeze }, i) => {
    const p = pop(k, .32 * i / all.length, .68);
    const cx = (left + right) / 2, base = y + size * .334;
    if (!/\d/.test(char)) {
      ctx.globalAlpha = alpha * Math.min(1, p * 1.6);
      ctx.fillText(char, cx, base, right - left + 2);
      return;
    }
    const roll = (Number(char) + 20 + 10 * (i % 3)) * p;
    const speed = (1 - p) * 2.2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left - size * .1, y - size * .5, right - left + size * .2, size);
    ctx.clip();
    for (const j of [0, 1]) {
      const digit = Math.floor(roll) + j;
      const dy = (roll - digit) * size * .96;
      // Schnelle Walzen verwischen
      for (const [shift, light] of speed > .12 ? [[-.13, .3], [0, .72], [.13, .3]] : [[0, 1]]) {
        ctx.globalAlpha = alpha * light;
        ctx.save();
        ctx.translate(cx, base + dy + shift * size * Math.min(1, speed));
        ctx.scale(squeeze, 1);
        ctx.fillText(String(digit % 10), 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();
  });
  ctx.restore();
}

// Funken vom Rand des Motivs nach außen. Vor dem Moment und wenige Atemzüge danach ist nichts zu zeichnen.
export function burst(ctx, x, y, age, radius, colors, n = 130) {
  if (age <= 0 || age > 1.9) return;
  ctx.save();
  ctx.lineCap = 'round';
  // Streuung ohne sichtbare Ordnung: Winkel, Wucht und Lebensdauer hängen nicht voneinander ab.
  const chance = (i, k) => Math.abs(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
  const place = (time, i) => {
    const a = TAU * chance(i, 1), power = .12 + .88 * chance(i, 2) ** 1.4;
    const r = radius * (.42 + 1.9 * power * (1 - Math.exp(-3.1 * time)));
    return [x + r * Math.cos(a + .22 * time), y + r * Math.sin(a + .22 * time) + radius * .3 * time * time * power];
  };
  for (let i = 0; i < n; i++) {
    const life = 1 - age / (.7 + 1.15 * chance(i, 3));
    if (life <= 0) continue;
    const [px, py] = place(age, i);
    const [ox, oy] = place(Math.max(0, age - .075), i);
    ctx.globalAlpha = life;
    ctx.strokeStyle = colors[i % colors.length];
    if (i % 9 === 0) {
      flare(ctx, px, py, 26 * life + 6, age * 3 + i);
      continue;
    }
    ctx.lineWidth = 2 + (i % 4) * 2.1 * life;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(px, py);
    ctx.stroke();
  }
  ctx.restore();
}

// Feiner Staub in drei Tiefen treibt nach oben. Er bleibt so schwach, dass Schrift davor ruhig steht.
export function dust(ctx, w, H, t, color) {
  ctx.save();
  ctx.fillStyle = color;
  const n = Math.round(Math.min(130, w * H / 21000));
  for (const depth of [1, 2, 3]) {
    ctx.beginPath();
    for (let i = depth; i < n; i += 3) {
      const x = (i * .754878 % 1) * w + 26 * Math.sin(t * .6 + i);
      const y = H * (1 - ((i * .569840 + t * .017 * depth) % 1));
      const r = depth * (.75 + .45 * Math.sin(t * 2.6 + i * 1.7));
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
    }
    ctx.globalAlpha = .17 + .1 * depth;
    ctx.fill();
  }
  ctx.restore();
}

// Auf der Vorderseite gibt es Platz für zwei Zeilen. Die schmale Listenzeile bleibt einzeilig.
export function featureName(ctx, text, x, y, width, size, card = false, enter = 1, tint = null) {
  const name = card ? plain(text).toUpperCase() : plain(text);
  const stretch = card ? 'extra-condensed' : 'expanded';
  body(ctx, size, 900, card ? stretch : 'normal');
  const multiline = name.includes(' ') || /[ぁ-ヿ一-鿿가-힣]/u.test(name) || name.length > 16;
  if (multiline && ctx.measureText(name).width > width * 1.15) {
    const center = name.length / 2;
    const left = name.lastIndexOf(' ', center), right = name.indexOf(' ', center);
    const space = right < 0 || (left >= 0 && center - left < right - center) ? left : right;
    const split = space < 0 ? Array.from(name).slice(0, Math.ceil(Array.from(name).length / 2)).join('').length : space;
    line(ctx, name.slice(0, split), x, y - size * .365, width, size * .662, tint || '#fff', 900, 'center', stretch, enter);
    line(ctx, name.slice(split).trim(), x, y + size * .365, width, size * .662, tint || '#fff', 900, 'center', stretch, enter);
  } else {
    line(ctx, name, x, y, width, size, tint || (card ? '#fff' : '#faf9f7'), card ? 900 : 880, 'center', stretch, enter);
  }
}

export function fade(ctx, alpha, draw) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  draw();
  ctx.restore();
}

export function gradient(ctx, x, y, dx, dy, colors) {
  const g = ctx.createLinearGradient(x, y, x + dx, y + dy);
  colors.forEach((value, i) => g.addColorStop(i / (colors.length - 1), value));
  return g;
}

export function panel(ctx, x, y, w, h, r, color, depth = false) {
  ctx.save();
  if (depth) {
    ctx.shadowColor = '#000a';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 9;
  }
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function flare(ctx, x, y, r, a = 0) {
  if (r <= 0) return;
  around(ctx, x, y, a, () => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, '#fff');
    g.addColorStop(.24, '#d9eeff60');
    g.addColorStop(1, '#c6e9ff00');
    disc(ctx, g, 0, 0, r);
    ctx.scale(.68, 1);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    for (let i = 0; i < 4; i++) {
      ctx.quadraticCurveTo(r * .032, -r * .05, r, 0);
      ctx.rotate(TAU / 4);
    }
    ctx.fillStyle = '#fff';
    ctx.fill();
  });
}

export function sleeve(ctx, photo, x, y, size, angle, shine) {
  around(ctx, x, y, angle, () => {
    ctx.scale(size / 600, size / 600);
    panel(ctx, -302, -301, 604, 605, 12, '#938b81', true);
    ctx.clip();
    image(ctx, photo, 0, 0, 600);
    const start = -670 + shine * 810;
    rect(ctx, gradient(ctx, start, 0, 450, 180, ['#fff0', '#fff1', '#fff4', '#fff1', '#fff0']), -300, -300, 600, 600);
    rect(ctx, gradient(ctx, -300, 0, 20, 0, ['#0f0b0a96', '#fff6', '#fff2', '#0003', '#0000']), -300, -300, 20, 600);
    rect(ctx, '#fff7', -299, -300, 598, 2);
    rect(ctx, '#18121466', -299, 297, 598, 3);
  });
}

const pearl = ['#7df6e3', '#e7fcff', '#aea7ec', '#ffbcda', '#fff4ad', '#9ff3ff', '#b0a6ff'];
export function foil(ctx, t) {
  const x = Math.sin(t * 2.8) * 142;
  return gradient(ctx, x - 60, 0, 610, 850, pearl);
}

export function shine(ctx, t, w, h) {
  const x = t * (w + 950) - 570;
  rect(ctx, gradient(ctx, x, 0, 240, 100, ['#fff0', '#ffe8f82a', '#fff8', '#c4faff24', '#fff0']), 0, 0, w, h);
}

// Geprägte Siegelnaht und Knicke liegen auf beiden Teilen derselben Folie.
export function packet(ctx, x, y, size, t, date) {
  const torn = phase(t, 1.23, .62);
  const lift = phase(t, 1.79, .46);
  const fall = phase(t, 1.75, .73);
  around(ctx, x, y, -.05 + Math.sin(t * 3) * .044, () => {
    ctx.scale(size / 680, size / 680);
    ctx.translate(-340, -500);
    for (const lid of [false, true]) {
      ctx.save();
      if (lid) {
        ctx.translate(810 * lift ** 2, -244 * lift);
        ctx.rotate(-lift * .73);
      } else ctx.translate(0, 2100 * fall ** 2);
      ctx.beginPath();
      const depth = lid ? 0 : 1000;
      for (let i = 0; i <= 85; i++) {
        const peel = lid ? 194 * Math.max(0, torn - i / 85) ** 1.48 : 0;
        ctx.lineTo(8 * i, depth - peel + (i % 2) * (lid ? 5 : -5));
      }
      for (let i = 85; i >= 0; i--) {
        const peel = lid ? 194 * Math.max(0, torn - i / 85) ** 1.48 : 0;
        ctx.lineTo(8 * i, 105 + i % 2 * 6 + 4 * Math.sin(i * 3.78) - 18 * i / 85 - peel);
      }
      ctx.closePath();
      ctx.clip();
      rect(ctx, foil(ctx, t), 0, -200, 680, 1200);
      const folds = ['#0b064580', '#fff9', '#1d076522', '#fff5', '#221e4c40', '#fff3', '#101f4900'];
      for (const dir of [-1, 1]) {
        const edge = dir < 0 ? 680 : 0;
        rect(ctx, gradient(ctx, edge, 0, dir * 83, 0, folds), 0, 0, 680, 1000);
        const yy = dir < 0 ? 1000 : 0;
        rect(ctx, gradient(ctx, 0, yy, 0, dir * 104, folds), 0, 0, 680, 1000);
        for (let i = 0; i < 170; i++) rect(ctx, i % 2 ? '#06124566' : '#fff9', i * 4, yy, 2, dir * 56);
        for (let i = 0; i < 9; i++) {
          ctx.beginPath();
          const sx = edge + dir * (i * 69 + 11);
          ctx.moveTo(sx, yy + dir * 56);
          ctx.lineTo(sx + dir * 32, yy + dir * 56);
          ctx.lineTo(sx + dir * 75, yy + dir * (134 + 51 * Math.sin(i * 45)));
          ctx.fillStyle = i % 2 ? '#fff4' : '#20233a21';
          ctx.fill();
        }
      }
      // In die Folie geprägte Rillen reflektieren den wandernden Lichtstreifen.
      ctx.strokeStyle = '#ffffff6b';
      ctx.lineWidth = 2;
      for (let j = 0; j < 31; j++) {
        ctx.beginPath();
        ctx.ellipse(599, 475, 120 + 9 * j, 168 + 6 * j, -.62 + .027 * j, 0, TAU);
        ctx.stroke();
      }
      const ink = '#151128';
      mark(ctx, 102, 188, 53, ink);
      line(ctx, 'MX Audio', 151, 188, 411, 43, ink, 850, 'left');
      for (const [i, title] of ['Top-', 'Künstler'].entries()) line(ctx, title, 53, 371 + i * 181, 568, i ? 160 : 211, ink, 900, 'left', 'extra-condensed');
      rect(ctx, ink, 64, 719, 550, 4);
      line(ctx, 'Sammelkarten', 65, 807, 383, 51, ink, 800, 'left', 'condensed');
      line(ctx, date, 611, 807, 151, 52, ink, 900, 'right', 'condensed');
      // Paarweise Licht- und Schattenseiten mit gemeinsamer, unregelmäßiger Falzkante.
      for (let j = 0; j < 104; j++) {
        const side = j % 4;
        const u = (j * .618034) % 1;
        const length = 46 + 182 * (.5 + .5 * Math.sin(j * 3.73)) ** 3;
        const amount = Math.sin(t * 3.41 + j * 2.36);
        const w = 3 + 22 * Math.cos(j * 39) ** 2;
        const start = side % 2 ? u * 680 : side === 0 ? 0 : 680;
        const end = side % 2 ? (side === 1 ? 53 : 947) : u * 1000;
        around(ctx, start, end, side * Math.PI / 2 + .76 * Math.sin(j * 19.7) + amount * .046, () => {
          for (const sign of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(length * .39, w * .48, length, 0);
            ctx.lineTo(length * .32, sign * w * .71);
            ctx.lineTo(0, sign * w);
            ctx.fillStyle = gradient(ctx, 0, 0, 0, sign * w, sign === 1 ? ['#fff9', '#fff2', '#fff0'] : ['#16134468', '#26144a24', '#20114400']);
            ctx.fill();
          }
        });
      }
      shine(ctx, .5 - .5 * Math.cos(t * 4.3), 680, 1000);
      if (!lid && torn > 0 && torn < 1) flare(ctx, torn * 680, 110 - 18 * torn, 71);
      ctx.restore();
    }
  });
}

export function artistCard(ctx, entry, photo, rank, date, t, tilt, fly) {
  // Am kurzen Rand zeigt die Karte ihre Stärke. Der Reflex folgt der Neigung.
  panel(ctx, -307, -419, 614, 849, 36, '#686184', true);
  const first = rank === 1;
  const metal = foil(ctx, t + tilt);
  panel(ctx, -302, -422, 604, 844, 34, metal);
  ctx.clip();
  ctx.translate(-300, -420);
  const dark = '#151426';
  const base = first ? gradient(ctx, 0, 0, 267, 865, ['#ffda9d', '#a8e7ff', '#7175dd', '#292056', '#150f39']) : '#101115';
  panel(ctx, 3, 3, 594, 834, 32, base);
  if (first) {
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = '#eef5ff4d';
    for (let i = 0; i < 36; i++) {
      ctx.beginPath();
      ctx.ellipse(174, 218, 180 + i * 10, 248 + i * 3, i * .055 + .08 * t, 0, TAU);
      ctx.stroke();
    }
  }
  panel(ctx, 498, 3, 99, 834, [0, 29, 29, 0], metal);
  if (fly > .86) {
    // Im Fächer bleibt nur die rechte Ecke jeder Karte frei. Keine halben Namen.
    panel(ctx, 6, 6, 588, 828, 27, dark);
    ctx.clip();
    image(ctx, photo, 300, 420, photo ? 836 : 586);
    rect(ctx, gradient(ctx, 0, 568, 0, 270, ['#15142600', '#151426c9']), 0, 568, 600, 270);
    panel(ctx, 413, 659, 187, 181, [55, 0, 0, 0], metal);
    line(ctx, String(rank).padStart(2, '0'), 510, 745, 148, 97, dark, 900, 'center', 'condensed');
    shine(ctx, .48 + 1.82 * tilt, 600, 840);
    return;
  }
  mark(ctx, 546, 92, 54, dark);
  around(ctx, 547, 429, Math.PI / 2, () => {
    line(ctx, 'MX Audio  /  ' + date, 0, 0, 484, 43, dark, 900, 'center', 'condensed');
  });
  line(ctx, String(rank).padStart(2, '0'), 546, 758, 77, 61, dark, 900, 'center', 'condensed');
  disc(ctx, metal, 250, 243, 215);
  image(ctx, photo, 250, 243, 416, true);
  featureName(ctx, entry.name, 252, 535, 435, 86, true);
  rect(ctx, '#ffffffae', 34, 628, 427, 2);
  line(ctx, times(entry.plays), 249, 688, 427, 51, '#fff', 850, 'center', 'condensed');
  line(ctx, entry.time, 249, 761, 427, 42, '#e3e3ff', 650, 'center', 'normal');
  if (first) {
    // Diffuse Reflexe und winzige Lichtpunkte im Hologramm.
    for (let i = 0; i < 86; i++) {
      const x = 12 + i * 113 % 482, y = 12 + i * 137 % 602;
      if ((x - 250) ** 2 + (y - 243) ** 2 < 215 ** 2) continue;
      disc(ctx, '#fff9', x, y, 1.7 + 1.4 * Math.sin(i * 1.14 + t * 5));
    }
  }
  shine(ctx, .48 + 1.82 * tilt, 600, 840);
}
