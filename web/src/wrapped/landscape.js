// Einmal pro Rückblick zeichnen. Die Leinwand bleibt beim Blättern und beim PNG-Export gleich.
const width = 900;
const height = 1600;
const paper = '#fff2d6';
const night = '#100e10';

function gradient(ctx, colors, end = 1400) {
  const sky = ctx.createLinearGradient(0, 0, 0, end);
  colors.forEach(([at, color]) => sky.addColorStop(at, color));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
}

function headline(ctx, text, y, h) {
  if (!text) return;
  ctx.save();
  ctx.font = '1000 300px Arial, sans-serif';
  ctx.letterSpacing = '-12px';
  const size = ctx.measureText(text);
  ctx.translate(42, y);
  ctx.scale(808 / size.width, h / size.actualBoundingBoxAscent);
  ctx.fillStyle = paper;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function coast(ctx, random, sky) {
  gradient(sky, [[0, '#301715'], [.22, '#a3411c'], [.4, '#f78432'], [.5, '#ffc366'], [.56, '#7b321c'], [.7, '#261515'], [.85, night]]);
  ctx.drawImage(sky.canvas, 0, 696, width, height - 696, 0, 696, width, height - 696);
  for (let i = 0; i < 9000; i++) {
    const d = random() ** 2 * 550;
    const x = random() * width;
    const w = random() * (15 + d * .18);
    ctx.globalAlpha = random() * .65 * (1 - d / 550);
    ctx.fillStyle = Math.abs(x - 450) < random() * (155 + d * .33) ? '#ffdc85' : random() < .4 ? '#ff8b38' : '#270e11';
    ctx.fillRect(x - w / 2, 696 + d, w, 1 + d * .015);
  }
  ctx.globalAlpha = 1;
  for (let j = 0; j < 6; j++) {
    const x = 96 + random() * 172;
    const y = 550 + random() * 98;
    const w = 9 + random() * 17;
    ctx.beginPath();
    ctx.moveTo(x - w, y - 5);
    ctx.quadraticCurveTo(x - 3, y - 5, x, y + 5);
    ctx.quadraticCurveTo(x + 7, y - 7, x + w, y - 11);
    ctx.strokeStyle = '#431f13';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function dunes(front, random, ctx) {
  gradient(ctx, [[0, '#2d101d'], [.22, '#9d2827'], [.385, '#ff9357'], [.46, '#ffdc93'], [1, night]]);
  // Feine Sterne und vom Wind verzogene Wolkenbänder über dem Horizont.
  for (let i = 0; i < 235; i++) {
    ctx.fillStyle = 'rgba(255,235,194,' + random() * .8 + ')';
    ctx.beginPath();
    ctx.arc(random() * width, random() * 440, .5 + random() * 1.65, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 65; i++) {
    const x = random() * 1200 - 300;
    const y = 425 + random() * 196;
    ctx.fillStyle = '#ffdd991a';
    ctx.beginPath();
    ctx.ellipse(x, y, 35 + random() * 220, 1 + random() * 3, -.054, 0, Math.PI * 2);
    ctx.fill();
  }
  drawRidges(front, random);
}

function drawRidges(ctx, random) {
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
    crest.moveTo(0, y);
    crest.bezierCurveTo(x1, y1, x2, y2, width, end);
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
    ctx.fillRect(0, Math.min(y, end) - 65, width, height);
    ctx.strokeStyle = '#3e0c143d';
    for (let d = 8; d < 380; d += 3 + i + d / 28) {
      ctx.lineWidth = 1 + d * .012;
      ctx.beginPath();
      ctx.moveTo(0, y + d);
      ctx.bezierCurveTo(x1 + d * .43, y1 + d * .68, x2 - d * .24, y2 + d * 1.13, width, end + d);
      ctx.stroke();
    }
    ctx.strokeStyle = i < 4 ? '#ffcb75aa' : '#f766244a';
    ctx.lineWidth = 4;
    ctx.stroke(crest);
    ctx.restore();
  });
}

function mountains(ctx, random, sky) {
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

function layer() {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d');
}

export function landscape(kind) {
  const sky = layer();
  const front = layer();
  let seed = 28;
  const random = () => {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  };
  if (kind === 'week') coast(front, random, sky);
  else if (kind === 'month') dunes(front, random, sky);
  else mountains(front, random, sky);
  // Körnung einmalig in beide Ebenen einrechnen.
  for (const ctx of [sky, front]) {
    const pixels = ctx.getImageData(0, 0, width, height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const grain = (random() - .5) * 32;
      for (let j = 0; j < 3; j++) pixels.data[i + j] += grain;
    }
    ctx.putImageData(pixels, 0, 0);
  }
  return { kind, sky: sky.canvas, front: front.canvas };
}

// Koordinaten in der Auflösung der Landschaft. Der Vordergrund verdeckt die aufgehende Sonne.
export function paintLandscape(ctx, scene, seconds, label = '') {
  const { kind, sky, front } = scene;
  const week = kind === 'week';
  const year = kind === 'year';
  const drift = Math.max(0, 1 - seconds / 6) ** 2;
  const rise = label ? Math.max(0, 1 - seconds / 3.2) ** 3 : 0;
  ctx.drawImage(sky, 0, 0);
  const x = week ? 450 : year ? 756 : 612;
  const y = (week ? 704 : year ? 750 : 658) + rise * (week ? 180 : 145);
  const radius = week ? 167 : year ? 68 : 87;
  const glow = ctx.createRadialGradient(x, y, radius * .6, x, y, radius * 2.8);
  glow.addColorStop(0, '#ffe589aa');
  glow.addColorStop(1, '#ffb35700');
  ctx.fillStyle = glow;
  ctx.fillRect(x - radius * 3, y - radius * 3, radius * 6, radius * 6);
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  if (label) {
    ctx.save();
    ctx.translate(0, 40 * rise);
    headline(ctx, label, week ? 490 : year ? 730 : 523, week ? 250 : year ? 452 : 284);
    ctx.restore();
  }
  const margin = drift * 35;
  ctx.drawImage(front, -margin * (week ? .5 : 1.5), -margin, width + 2 * margin, height + 2 * margin);
}
