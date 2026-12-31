import { useEffect, useState } from 'react';
import { cover, isNative } from './api.js';
import { coverColors } from './coverColor.js';
import { imageReady, localImage } from './offline.js';
import { IMAGE_TAG_CHANGED } from './imageTags.js';

// Die Farbe eines Covers, für alle Flächen dieselbe (Rechnung: coverColor.js): Kopf von Album, Playlist und Künstler,
// großer Player, Mini-Player, Songtext. Jedes Cover wird nur einmal ausgewertet. Ein Mosaik (vier Cover einer Playlist)
// ist eine Liste von Kennungen und zählt als ein Bild, damit die Farbe zu allen vieren passt.
const known = new Map();
// Laufende Auswertungen: Wer dasselbe Cover gleichzeitig will (Vorladen beim Antippen und die Seite selbst),
// teilt sich eine Anfrage
const pending = new Map();
const idsOf = (imageId) => {
  const list = [imageId].flat().filter(Boolean);
  return list.length >= 4 ? list.slice(0, 4) : list.slice(0, 1);
};

if (typeof window !== 'undefined') {
  // Neues Bild unter derselben Kennung (geändertes Cover): neu messen
  window.addEventListener(IMAGE_TAG_CHANGED, (e) => {
    for (const key of known.keys()) if (key.split(' ').includes(e.detail)) known.delete(key);
  });
}

// Ein Bild für die Leinwand laden; null, wenn es nicht kommt. Ohne CORS bliebe die Leinwand gesperrt (in der App kommt
// das Bild direkt von Jellyfin)
export function loadImage(src, id) {
  return new Promise((resolve) => {
    const image = new Image();
    if (isNative || id.startsWith('https://')) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

async function load(id) {
  // Heruntergeladen zuerst: So stimmt die Farbe auch ohne Netz
  const src = localImage(id, 64) || (await imageReady(id, 64)) || cover(id, 64);
  return src ? loadImage(src, id) : null;
}

const SAMPLE = 36;
function sample(images) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SAMPLE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const grid = images.length >= 4 ? 2 : 1;
  const size = SAMPLE / grid;
  images.slice(0, grid * grid).forEach((image, i) => ctx.drawImage(image, (i % grid) * size, Math.floor(i / grid) * size, size, size));
  return ctx.getImageData(0, 0, SAMPLE, SAMPLE).data;
}

// { color, accent, hue, tone } oder null (kein Bild, Leinwand gesperrt)
export function measureCover(imageId) {
  const ids = idsOf(imageId);
  if (!ids.length) return Promise.resolve(null);
  const key = ids.join(' ');
  if (known.has(key)) return Promise.resolve(known.get(key));
  if (!pending.has(key)) {
    pending.set(
      key,
      Promise.all(ids.map(load))
        .then((images) => {
          const found = images.filter(Boolean);
          const colors = found.length ? coverColors(sample(found)) : null;
          if (colors) known.set(key, colors);
          return colors;
        })
        // Ohne Farbe bleibt der Kopf schwarz
        .catch(() => null)
        .finally(() => pending.delete(key))
    );
  }
  return pending.get(key);
}

// Farbe schon beim Antippen einer Karte holen (Music.jsx): Bis die Seite offen ist, steht sie bereit, und der Kopf
// springt nicht von Grau auf Farbe
export function warmTint(imageId) {
  if (imageId) measureCover(imageId);
}

export function useTint(imageId) {
  const key = idsOf(imageId).join(' ');
  const [tint, setTint] = useState(() => known.get(key)?.color || null);
  useEffect(() => {
    if (!key) return setTint(null);
    if (known.has(key)) return setTint(known.get(key).color);
    setTint(null);
    let alive = true;
    measureCover(key.split(' ')).then((colors) => alive && colors && setTint(colors.color));
    return () => {
      alive = false;
    };
  }, [key]);
  return tint;
}
