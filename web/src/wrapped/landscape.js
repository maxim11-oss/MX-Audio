// Die Landschaften: Meer (Woche), Dünen (Monat), Berge (Jahr). Jede wird einmal gezeichnet und danach nur noch umgefärbt:
// Ihre Helligkeit bleibt, die Farben kommen aus den Covern (palette.js).
const PORTRAIT = 900;
const height = 1600;
const night = '#100e10';

function gradient(ctx, colors, end = 1400) {
  const width = ctx.canvas.width;
  const sky = ctx.createLinearGradient(0, 0, 0, end);
  colors.forEach(([at, color]) => sky.addColorStop(at, color));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
}

function coast(ctx, random, sky) {
  const width = ctx.canvas.width;
  gradient(sky, [[0, '#301715'], [.22, '#a3411c'], [.4, '#f78432'], [.5, '#ffc366'], [.56, '#7b321c'], [.7, '#261515'], [.85, night]]);
  ctx.drawImage(sky.canvas, 0, 696, width, height - 696, 0, 696, width, height - 696);
  for (let i = 0; i < width * 10; i++) {
    const d = random() ** 2 * 550;
    const x = random() * width;
    const w = random() * (15 + d * .18);
    ctx.globalAlpha = random() * .65 * (1 - d / 550);
    ctx.fillStyle = Math.abs(x - (width === PORTRAIT ? 450 : 1970)) < random() * (155 + d * .33) ? '#ffdc85' : random() < .4 ? '#ff8b38' : '#270e11';
    ctx.fillRect(x - w / 2, 696 + d, w, 1 + d * .015);
  }
  ctx.globalAlpha = 1;
  // Vögel im Himmel, damit alles, was aus dem Meer steigt, vor ihnen steht
  for (let j = 0; j < 6; j++) {
    const x = (width === PORTRAIT ? 96 : 1480) + random() * 172;
    const y = width === PORTRAIT ? 550 + random() * 98 : 648 + random() * 38;
    const w = 9 + random() * 17;
    sky.beginPath();
    sky.moveTo(x - w, y - 5);
    sky.quadraticCurveTo(x - 3, y - 5, x, y + 5);
    sky.quadraticCurveTo(x + 7, y - 7, x + w, y - 11);
    sky.strokeStyle = '#431f13';
    sky.lineWidth = 3;
    sky.stroke();
  }
}

function dunes(front, random, ctx) {
  const width = ctx.canvas.width;
  gradient(ctx, [[0, '#2d101d'], [.22, '#9d2827'], [.385, '#ff9357'], [.46, '#ffdc93'], [1, night]]);
  // Feine Sterne und vom Wind verzogene Wolkenbänder über dem Horizont.
  for (let i = 0; i < 235 * width / PORTRAIT; i++) {
    ctx.fillStyle = 'rgba(255,235,194,' + random() * .8 + ')';
    ctx.beginPath();
    ctx.arc(random() * width, random() * 440, .5 + random() * 1.65, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 65 * width / PORTRAIT; i++) {
    const x = random() * (width + 300) - 300;
    const y = 425 + random() * 196;
    ctx.fillStyle = '#ffdd991a';
    ctx.beginPath();
    ctx.ellipse(x, y, 35 + random() * 220, 1 + random() * 3, -.054, 0, Math.PI * 2);
    ctx.fill();
  }
  drawRidges(front, random);
}

function drawRidges(ctx, random) {
  const width = ctx.canvas.width;
  // Felsketten in der Ferne. Die Umrisse werden nach vorn dunkler und markanter.
  for (let layer = 0; layer < 3; layer++) {
    ctx.fillStyle = ['#d96439aa', '#b13b24aa', '#812016cc'][layer];
    let rough = 0;
    for (let x = 0; x < width; x++) {
      rough = .96 * rough + (random() - .5) * 5;
      const ridge = 639 + layer * 34 + 34 * Math.sin(x / 88 + layer) + 10 * Math.sin(x / 21) + rough;
      ctx.fillRect(x, ridge, 1, 240);
    }
  }

  // Die steile Schattenseite fällt jeweils vom Grat ab. Die Windrippen
  // werden in Richtung Vordergrund breiter und folgen dem Verlauf der Kante.
  const ridges = [
    [724, 124, 636, 560, 853, 767, '#ffad56', '#ae301b'],
    [826, 401, 843, 699, 619, 684, '#ff9141', '#832016'],
    [769, 312, 697, 569, 985, 910, '#ff6f25', '#631416'],
    [967, 415, 1019, 625, 763, 824, '#e74218', '#370f12'],
    [889, 310, 836, 536, 1150, 1114, '#a02c14', '#1d0d10'],
    [1190, 375, 1094, 750, 906, 1002, '#4e1411', night],
  ];
  ridges.forEach(([y, x1, y1, x2, y2, end, light, dark], i) => {
    ctx.save();
    const crest = new Path2D();
    // Im Panorama läuft der Grat in zwei weiteren, unterschiedlich hohen Bögen aus.
    const trace = (path, d) => {
      path.moveTo(0, y + d);
      path.bezierCurveTo(x1 + d * .43, y1 + d * .68, x2 - d * .24, y2 + d * 1.13, PORTRAIT, end + d);
      if (width > PORTRAIT) {
        const lift = (i % 2 ? 1 : -1) * 65;
        path.bezierCurveTo(1800 - x2, 2 * end - y2 + d, 1400, y + lift + d, 1720, y + d);
        path.bezierCurveTo(2040, y - lift + d, 2300, end + lift + d, width, end - lift + d);
      }
    };
    trace(crest, 0);
    const slope = new Path2D(crest);
    slope.lineTo(width, height);
    slope.lineTo(0, height);
    slope.closePath();
    ctx.clip(slope);
    const shade = ctx.createLinearGradient(0, Math.min(y, end) - 25, 0, Math.max(y, end) + 95);
    shade.addColorStop(0, light);
    shade.addColorStop(.83, dark);
    shade.addColorStop(1, i === ridges.length - 1 ? night : dark);
    ctx.fillStyle = shade;
    ctx.fillRect(0, width > PORTRAIT ? 0 : Math.min(y, end) - 65, width, height);
    ctx.strokeStyle = '#3e0c143d';
    for (let d = 8; d < 380; d += 3 + i + d / 28) {
      ctx.lineWidth = 1 + d * .012;
      ctx.beginPath();
      trace(ctx, d);
      ctx.stroke();
    }
    ctx.strokeStyle = i < 4 ? '#ffcb75aa' : '#f766244a';
    ctx.lineWidth = 4;
    ctx.stroke(crest);
    ctx.restore();
  });
}

function mountains(ctx, random, sky) {
  const width = ctx.canvas.width;
  gradient(sky, [[0, '#98201c'], [.4, '#ff5623'], [1, '#ffb96a']], 900);
  ['#ff8845', '#f04a21', '#ca3117', '#94211b', '#601719', '#301118', night].forEach((color, j) => {
    let r = 0;
    let s = 0;
    ctx.fillStyle = color;
    for (let x = 0; x < width; x++) {
      r = .95 * r + (random() - .5) * 12;
      s = .99 * s + (random() - .5) * 20;
      const y = 715 + j * 60 + 75 * Math.sin(x * .006 + j * .83) + 35 * Math.sin(x * .013 + j * 3) + r + s * .4 + 18 * Math.cos(x * .033 + j);
      ctx.fillRect(x, y, 1, height);
    }
  });
}

function layer(width, rows = height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = rows;
  return canvas.getContext('2d');
}

// Höhe der Horizontlinie in der gezeichneten Landschaft
const LINE = { week: 696, month: 700, year: 760 };

const drawn = new Map();
function base(kind, width) {
  const key = kind + width;
  if (drawn.has(key)) return drawn.get(key);
  const sky = layer(width);
  const front = layer(width);
  let seed = 28;
  const random = () => {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  };
  if (kind === 'week') coast(front, random, sky);
  else if (kind === 'month') dunes(front, random, sky);
  else mountains(front, random, sky);
  // Helligkeit samt Körnung und Deckkraft je Bildpunkt, daraus entsteht jede Einfärbung
  const layers = [sky, front].map((ctx) => {
    // Im Panorama die verdeckten Teile der beiden Ebenen nicht pro Farbe im Speicher halten.
    const offset = width > PORTRAIT && ctx === front ? 480 : 0;
    const rows = width > PORTRAIT ? (offset ? height - offset : 1024) : height;
    const { data } = ctx.getImageData(0, offset, width, rows);
    const light = new Uint8ClampedArray(data.length / 4);
    const alpha = new Uint8ClampedArray(light.length);
    for (let i = 0, j = 0; j < light.length; i += 4, j++) {
      seed = seed * 16807 % 2147483647;
      light[j] = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2] + (seed / 2147483647 - 0.5) * 22;
      alpha[j] = data[i + 3];
    }
    return { light, alpha, offset, rows };
  });
  drawn.set(key, layers);
  return layers;
}

function colored(kind, { ramp }, width) {
  // Ganze Bildpunkte statt vier Kanäle schreiben: am Handy gut dreimal so schnell (Reihenfolge ABGR, alle Geräte little-endian)
  const tones = Uint32Array.from({ length: 256 }, (_, v) => (ramp[v * 3 + 2] << 16) | (ramp[v * 3 + 1] << 8) | ramp[v * 3]);
  const [sky, front] = base(kind, width).map(({ light, alpha, rows, offset }) => {
    const ctx = layer(width, rows);
    const pixels = ctx.createImageData(width, rows);
    const data = new Uint32Array(pixels.data.buffer);
    for (let j = 0; j < light.length; j++) data[j] = (alpha[j] << 24) | tones[light[j]];
    ctx.putImageData(pixels, 0, 0);
    return { image: ctx.canvas, offset };
  });
  return { line: LINE[kind], sky, front };
}

// Das Startformat vor der ersten Szene vorbereiten. Das zweite erst bei Größenwechsel oder Export.
export function landscape(kind, palette, wide) {
  let portrait = wide ? null : colored(kind, palette, PORTRAIT);
  let panorama = wide ? colored(kind, palette, 2700) : null;
  return {
    get portrait() { return portrait ??= colored(kind, palette, PORTRAIT); },
    get panorama() { return panorama ??= colored(kind, palette, 2700); },
  };
}

// Die Landschaft unverzerrt so zeichnen, dass ihr Horizont auf y liegt. between zeichnet, was hinter den Wellen, Dünen
// oder Bergen steht. push: Kamerafahrt, 1 am Anfang, 0 im Standbild; der Vordergrund bewegt sich stärker als der Himmel.
export function paintLandscape(ctx, scene, W, y, push = 0, between = null) {
  const width = scene.sky.image.width;
  const scale = Math.max(W / width, y / scene.line) * 1.02;
  const put = ({ image, offset }, zoom) => {
    const s = scale * zoom;
    ctx.drawImage(image, (W - width * s) / 2, y - (scene.line - offset) * s, width * s, image.height * s);
  };
  put(scene.sky, 1 + push * 0.03);
  between?.();
  put(scene.front, 1 + push * 0.13);
}
