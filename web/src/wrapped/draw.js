import { count } from '../format.js';

export const W = 1080;
export const TAU = 2 * Math.PI;
export const times = (n) => n > 0 ? `${count(n)} Mal` : '';
export const phase = (t, start = 0, duration = 0.6) => Math.min(1, Math.max(0, (t - start) / duration));
export const pop = (...args) => 1 - (1 - phase(...args)) ** 4;
// Schießt über das Ziel hinaus und federt zurück
export function spring(...args) {
  const x = phase(...args);
  return x === 1 ? 1 : 1 - Math.exp(-6.4 * x) * Math.cos(x * 9.5) * (1 - x);
}

export function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

export function around(ctx, x, y, angle, draw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  draw();
  ctx.restore();
}

export function disc(ctx, color, x, y, r) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// Die drei Balken des App-Zeichens.
export function mark(ctx, x, y, size, color) {
  for (const side of [-1, 0, 1]) {
    const h = size * (side ? 1 : 0.59);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x + size * (side * 0.33 - 0.12), y - h / 2, size * 0.24, h, size * 0.12);
    ctx.fill();
  }
}

function vinyl(ctx, x, y, r, color, turn) {
  around(ctx, x, y, turn, () => {
    disc(ctx, '#101011', 0, 0, r);
    ctx.lineWidth = r * 0.018;
    ctx.strokeStyle = '#474747';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, r * (0.53 + 0.09 * i), 0, TAU);
      ctx.stroke();
    }
    disc(ctx, color, 0, 0, r * 0.41);
    mark(ctx, 0, 0, r * 0.45, '#101011');
  });
}

export function image(ctx, photo, x, y, size, round = false) {
  if (size <= 0) return;
  ctx.save();
  ctx.beginPath();
  if (round) ctx.arc(x, y, size / 2, 0, TAU);
  else ctx.rect(x - size / 2, y - size / 2, size, size);
  ctx.clip();
  if (photo) {
    const side = Math.min(photo.width, photo.height);
    ctx.drawImage(photo, (photo.width - side) / 2, (photo.height - side) * 0.33, side, side, x - size / 2, y - size / 2, size, size);
  } else {
    rect(ctx, '#fff', x - size / 2, y - size / 2, size, size);
    vinyl(ctx, x, y, size * 0.47, '#96f2dc', 0);
  }
  ctx.restore();
}

export const mix = (a, b, k) => a + (b - a) * k;
export function smooth(...args) {
  const x = phase(...args);
  return x * x * (3 - 2 * x);
}
