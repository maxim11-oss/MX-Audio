// Aufruf: node --test test/coverColor.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { colorGroups, coverColors } from '../web/src/coverColor.js';

// Bild aus Flächen: [Farbe, Anteil] mit etwas Rauschen wie in einem Foto
function picture(...areas) {
  const data = [];
  const total = 36 * 36;
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 14;
  for (const [[r, g, b], share] of areas) for (let i = 0; i < Math.round(total * share); i++) data.push(...[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v + noise())))), 255);
  return data;
}
const parse = (color) => color.match(/[\d.]+/g).map(Number);
const apart = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
function contrast(color) {
  const [h, s, l] = parse(color);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 1.05 / (0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4) + 0.05);
}

test('Schwarz-Weiß bleibt grau', () => {
  for (const areas of [[[[20, 20, 20], 0.6], [[230, 230, 230], 0.4]], [[[128, 128, 128], 1]], [[[255, 255, 255], 1]], [[[0, 0, 0], 1]]]) {
    const { color, tone } = coverColors(picture(...areas));
    assert.ok(parse(color)[1] <= 6, color);
    assert.ok(tone <= 0.2, String(tone));
  }
});

test('zwei Farben werden nicht zu einer dritten verrührt', () => {
  const { color } = coverColors(picture([[30, 80, 200], 0.6], [[230, 130, 30], 0.4]));
  const [h] = parse(color);
  assert.ok(apart(h, 222) < 25 || apart(h, 30) < 25, color);
});

test('die große Fläche gewinnt, ein kleiner Fleck nicht', () => {
  const { color } = coverColors(picture([[180, 30, 30], 0.95], [[30, 200, 60], 0.05]));
  assert.ok(apart(parse(color)[0], 0) < 20, color);
});

test('eine deutliche Farbe schlägt Schwarz und Weiß', () => {
  const { color } = coverColors(picture([[8, 8, 8], 0.45], [[245, 245, 245], 0.25], [[200, 20, 30], 0.3]));
  const [h, s] = parse(color);
  assert.ok(apart(h, 357) < 20 && s > 35, color);
});

test('weiße Schrift ist immer lesbar, der Akzent auf Dunkel auch', () => {
  let seed = 3;
  const next = () => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * 256);
  for (let i = 0; i < 60; i++) {
    const { color, accent } = coverColors(picture([[next(), next(), next()], 0.7], [[next(), next(), next()], 0.3]));
    assert.ok(contrast(color) >= 4.5, `${color} ${contrast(color)}`);
    assert.ok(21 / contrast(accent) >= 7, accent);
  }
});

test('dasselbe Bild hat immer dieselbe Farbe, ein leeres keine', () => {
  const data = picture([[90, 40, 160], 0.5], [[240, 200, 80], 0.5]);
  assert.deepEqual(coverColors(data), coverColors(data));
  assert.equal(coverColors([]), null);
  assert.equal(coverColors([10, 10, 10, 0]), null);
  assert.ok(Math.abs(colorGroups(data).reduce((sum, g) => sum + g.share, 0) - 1) < 1e-9);
});
