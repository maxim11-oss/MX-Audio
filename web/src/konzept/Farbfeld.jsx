import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cover, isNative } from '../api.js';
import { IMAGE_TAG_CHANGED } from '../imageTags.js';
import { localImage } from '../offline.js';
import { measureCover } from '../tint.js';
import { lightPoints, veil } from './farbpunkte.js';

// Farbfeld (D-plus, Etappe 2): das Cover als weiches Licht. Aus dem Cover bleiben 5 × 3 Farbpunkte, groß gezogen ergeben
// sie ruhige Farbflächen in der Anordnung des Covers (links bleibt links). Idee und Maß stammen aus Konzept A
// (Buehne.jsx, Projection); hier ist alles fertig in eine kleine Leinwand gerechnet, auch das Auslaufen nach unten:
// Der Browser schiebt nur noch ein fertiges Bild, ohne Weichzeichner, Maske oder Mischmodus auf der Seite.
//
// Lesbarkeit: Helligkeit und Grenze der Punkte rechnet farbpunkte.js; weiße Schrift hält darauf überall 4,5:1.
const DOTS_W = 5;
const DOTS_H = 3;
const W = 32;
const H = 48;
// Ohne Titel, ohne Cover oder mit abgeschalteten Coverfarben: neutrales, sehr dunkles Grau
const NEUTRAL = '#333333';
const NONE = 'ohne';

// Fertige Felder (volle Deckung, noch ohne Auslauf); wenige genügen, eines ist 6 KB groß
const fields = new Map();
const KEEP = 24;
if (typeof window !== 'undefined') window.addEventListener(IMAGE_TAG_CHANGED, (e) => fields.delete(e.detail));

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// Farbe als [r, g, b]
function rgbOf(color) {
  const ctx = canvasOf(1, 1).getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

// { canvas, veil }; ohne Bild eine gleichmäßige Fläche
function bake(color, image) {
  const canvas = canvasOf(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
  if (!image) return { canvas, veil: 0 };
  const dots = canvasOf(DOTS_W, DOTS_H);
  const small = dots.getContext('2d', { willReadFrequently: true });
  small.imageSmoothingQuality = 'high';
  small.drawImage(image, 0, 0, DOTS_W, DOTS_H);
  const points = small.getImageData(0, 0, DOTS_W, DOTS_H);
  const dark = veil(points.data);
  points.data.set(lightPoints(points.data, rgbOf(color)));
  small.putImageData(points, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(dots, 0, 0, W, H);
  return { canvas, veil: dark };
}

function load(src, id) {
  return new Promise((resolve) => {
    const image = new Image();
    // Wie in tint.js: ohne CORS bliebe die Leinwand gesperrt
    if (isNative || id.startsWith('https://')) image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

// Auch vorab aufgerufen (platte.js), damit das Feld beim Aufgehen einer Seite schon steht
export async function prepare(id) {
  if (fields.has(id)) return fields.get(id);
  let field;
  if (id === NONE) field = bake(NEUTRAL, null);
  else {
    // Dieselbe Farbe wie Köpfe, Leiste und Player (tint.js misst jedes Cover nur einmal)
    const src = localImage(id, 64) || cover(id, 64);
    const [found, image] = await Promise.all([measureCover(id), src ? load(src, id) : null]);
    if (!found) return null;
    field = bake(found.color, image);
  }
  fields.set(id, field);
  if (fields.size > KEEP) fields.delete(fields.keys().next().value);
  return field;
}

// Der Ton, den das Feld im Kopf im Mittel hat (kräftiger als die gemessene Coverfarbe): Damit öffnet der Kreis in
// platte.js, sonst spränge die Farbe beim Freigeben der Seite
export async function fieldTone(id) {
  const field = await prepare(id);
  if (!field) return null;
  const ctx = canvasOf(1, 1).getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(field.canvas, 0, 0, W, H / 2, 0, 0, 1, 1);
  return `rgb(${[...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(' ')})`;
}

// fall: Deckkraft von oben nach unten als [Stelle, Deckkraft]; ohne Angabe gleichmäßig auslaufend
const FALL = [[0, 1], [0.22, 0.86], [0.46, 0.55], [0.74, 0.2], [1, 0]];

function Layer({ field, fall, still, leaving }) {
  const node = useRef(null);
  useLayoutEffect(() => {
    const ctx = node.current.getContext('2d');
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(field.canvas, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    const fade = ctx.createLinearGradient(0, 0, 0, H);
    for (const [at, alpha] of fall) fade.addColorStop(at, `rgb(0 0 0 / ${alpha})`);
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, W, H);
  }, [field, fall]);
  return <canvas ref={node} className={[still && 'steht', leaving && 'geht'].filter(Boolean).join(' ') || undefined} width={W} height={H} />;
}

// Zwei Bilder zugleich nur während des Wechsels: Das neue blendet auf, das alte ab, dann fällt es weg
const CHANGE_MS = 1300;
export default function Farbfeld({ imageId, className = '', fall = FALL }) {
  const id = imageId || NONE;
  const next = useRef(1);
  // Schon einmal gerechnet (großer Player öffnet, Zurück auf eine Seite): steht sofort, ohne aufzublenden
  const [layers, setLayers] = useState(() => (fields.has(id) ? [{ key: 0, id, field: fields.get(id), still: true }] : []));
  useEffect(() => {
    let alive = true;
    prepare(id)
      // Gesperrtes oder kaputtes Bild: neutral statt gar nichts
      .catch(() => null)
      .then((field) => field || prepare(NONE))
      .then((field) => {
        if (!alive) return;
        setLayers((now) => {
          const last = now.at(-1);
          if (last && last.field === field) return now;
          return [...now.slice(-1).map((layer) => ({ ...layer, leaving: true })), { key: next.current++, id, field }];
        });
      });
    return () => {
      alive = false;
    };
  }, [id]);
  const changing = layers.length > 1;
  const top = layers.at(-1)?.key;
  useEffect(() => {
    if (!changing) return undefined;
    const timer = setTimeout(() => setLayers((now) => now.slice(-1)), CHANGE_MS);
    return () => clearTimeout(timer);
  }, [changing, top]);
  return (
    <div className={`farbfeld ${className}`} aria-hidden="true">
      {layers.map((layer) => (
        <Layer key={layer.key} field={layer.field} fall={fall} still={layer.still} leaving={layer.leaving} />
      ))}
    </div>
  );
}

// Schleier über dem treibenden Hintergrund des großen Players am PC (farbpunkte.js, veil)
export function Schleier({ imageId }) {
  const [dark, setDark] = useState(() => fields.get(imageId)?.veil || 0);
  useEffect(() => {
    let alive = true;
    if (imageId)
      prepare(imageId)
        .then((field) => alive && setDark(field?.veil || 0))
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [imageId]);
  return <div className="np-schleier" style={{ opacity: dark }} aria-hidden="true" />;
}
