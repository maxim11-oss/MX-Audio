// Licht aus dem Cover (konzept/farbpunkte.js): Farbe bleibt, weiße Schrift bleibt lesbar.
// Aufruf: node --test test/farbpunkte.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { toHsl } from '../web/src/coverColor.js';
import { LIMIT, lightPoints, luminance, veil } from '../web/src/konzept/farbpunkte.js';

const rgba = (...colors) => new Uint8ClampedArray(colors.flatMap((c) => [...c, 255]));
const loud = { weiß: [255, 255, 255], gelb: [255, 235, 0], grün: [40, 255, 40], cyan: [0, 240, 255], pink: [255, 40, 200], rot: [180, 30, 30], blau: [30, 30, 255], schwarz: [0, 0, 0] };
// Hellste Coverfarbe, die coverColor.js liefert (Helligkeit 0,5)
const BRIGHT = [128, 118, 60];

test('kein Punkt ist zu hell für weiße Schrift, auch bei grellen Covern', () => {
  for (const [name, color] of Object.entries(loud)) {
    const y = luminance(lightPoints(rgba(color), BRIGHT));
    assert.ok(y <= LIMIT * 1.04, `${name}: ${y}`);
    assert.ok(1.05 / (y + 0.05) >= 4.5, name);
  }
});

test('Farbton des Covers bleibt, Grau bleibt grau', () => {
  const hue = (color) => toHsl([...lightPoints(rgba(color), BRIGHT)].slice(0, 3)).h;
  for (const name of ['rot', 'grün', 'cyan', 'pink']) {
    const d = Math.abs(hue(loud[name]) - toHsl(loud[name]).h);
    assert.ok(Math.min(d, 360 - d) < 25, `${name}: ${hue(loud[name])}`);
  }
  const [r, g, b] = lightPoints(rgba([140, 140, 140]), BRIGHT);
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 3);
});

test('dunkle Stellen des Covers bleiben im Licht dunkler als helle', () => {
  const out = lightPoints(rgba([20, 20, 20], [240, 240, 240]), [90, 90, 90]);
  assert.ok(luminance(out.slice(0, 3)) < luminance(out.slice(4, 7)));
});

test('Schleier im großen Player: keiner bei dunklen Covern, deutlich bei weißen', () => {
  assert.equal(veil(rgba([20, 20, 30], [40, 10, 10])), 0);
  const white = veil(rgba(loud.weiß));
  assert.ok(white > 0.35 && white < 0.65, String(white));
  // Der hellste Punkt entscheidet
  assert.equal(veil(rgba([10, 10, 10], loud.weiß)), white);
});
