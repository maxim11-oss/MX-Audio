import { colorGroups, fromLch, mainGroup } from '../coverColor.js';

// Die Farben einer Szene kommen aus einem Cover oder Foto. Ohne Bild bleibt das warme Abendlicht der Landschaften.
const SAMPLE = 36;
const NIGHT = [16, 14, 16];
const WARM = { C: 0.15, h: 38, h2: 62 };
const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const css = (rgb) => `rgb(${rgb.join(' ')})`;

// Farbtöne eines Bildes: der prägende und, wenn es ihn gibt, ein deutlich anderer. Grau bleibt grau.
export function huesOf(data) {
  const groups = colorGroups(data);
  const main = mainGroup(groups);
  if (!main) return WARM;
  if (main.C < 0.0175) return { C: 0.008, h: main.h, h2: main.h };
  const other = groups.filter((g) => g.C > 0.05 && g.share > 0.05 && apart(g.h, main.h) > 38).sort((a, b) => b.share * b.C - a.share * a.C)[0];
  // Ohne zweite Farbe wandert das Licht am Horizont ein Stück Richtung Gelb, wie bei jedem Sonnenuntergang
  const warmer = ((85 - main.h + 540) % 360) - 180;
  const least = apart(main.h, 58) < 35 ? 0.13 : 0.08;
  return { C: Math.min(0.17, Math.max(least, main.C * 1.25)), h: main.h, h2: other ? other.h : (main.h + Math.sign(warmer) * Math.min(30, Math.abs(warmer)) + 360) % 360 };
}

// Helligkeit der Landschaft → Farbe. Der hellste Himmel bleibt so dunkel, dass die helle Schrift davor lesbar ist.
export function paletteFrom({ C, h, h2 }) {
  // Dunkles Orange wäre Braun: Warme Töne bleiben eine Stufe heller
  const warm = (hue) => (C < 0.05 ? 0 : 0.06 * Math.max(0, 1 - apart(hue, 58) / 45));
  const stops = [
    [0, NIGHT],
    [20, NIGHT],
    [62, fromLch(0.25, C * 0.55, h)],
    [112, fromLch(0.4 + warm(h), C * 0.95, h)],
    [165, fromLch(0.53 + warm(h), C * 1.1, h)],
    [215, fromLch(0.63 + warm(h2) * 0.6, C, h2)],
    [255, fromLch(0.74, C * 0.8, h2)],
  ];
  const ramp = new Uint8ClampedArray(256 * 3);
  for (let v = 0, s = 0; v < 256; v++) {
    while (v > stops[s + 1][0]) s++;
    const k = (v - stops[s][0]) / (stops[s + 1][0] - stops[s][0]);
    for (let c = 0; c < 3; c++) ramp[v * 3 + c] = stops[s][1][c] + (stops[s + 1][1][c] - stops[s][1][c]) * k;
  }
  return {
    ramp,
    key: [C.toFixed(3), Math.round(h), Math.round(h2)].join(' '),
    h,
    grey: C < 0.02,
    // Helle Schrift und Marken, die Sonne, und eine dunkle Fläche für helle Schrift
    accent: css(fromLch(0.85, Math.min(0.12, C), h2)),
    sun: css(fromLch(0.79, Math.min(0.13, C), h2)),
    band: css(fromLch(0.42, C * 0.9, h)),
    deep: css(fromLch(0.27, C * 0.6, h)),
  };
}

export const warmPalette = () => paletteFrom(WARM);

let probe;
export function paletteOf(image) {
  if (!image) return null;
  try {
    probe ??= Object.assign(document.createElement('canvas'), { width: SAMPLE, height: SAMPLE }).getContext('2d', { willReadFrequently: true });
    probe.clearRect(0, 0, SAMPLE, SAMPLE);
    probe.drawImage(image, 0, 0, SAMPLE, SAMPLE);
    return paletteFrom(huesOf(probe.getImageData(0, 0, SAMPLE, SAMPLE).data));
  } catch {
    // Fremdes Bild ohne Freigabe: Es darf zu sehen sein, aber nicht gelesen werden. Die Leinwand ist danach gesperrt.
    probe = null;
    return null;
  }
}

// Unter mehreren Farben die, die sich am deutlichsten von einer anderen abhebt (damit der Film nicht in einer Farbe bleibt)
export function contrasting(palettes, from) {
  const all = palettes.filter((p) => p && !p.grey);
  return all.sort((a, b) => apart(b.h, from.h) - apart(a.h, from.h))[0] || from;
}
