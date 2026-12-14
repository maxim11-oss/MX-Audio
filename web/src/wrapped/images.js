import { cover, isNative } from '../api.js';
import { localImage } from '../offline.js';
import { tintOf } from './color.js';

// Bilder für die Szenen laden. Was fehlt oder zu lange braucht, ist null; die Szenen zeichnen dann eine Platte.
const LIMIT = 4500;
function load(src, id) {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    const finish = (result) => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), LIMIT);
    // Ohne CORS bliebe die Leinwand gesperrt und ließe sich nicht speichern (wie in tint.js)
    if (isNative || id.startsWith('https://')) image.crossOrigin = 'anonymous';
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

export async function loadArt(info) {
  const loaded = new Map();
  const get = (id, size) => {
    if (!id) return Promise.resolve(null);
    const key = `${id} ${size}`;
    if (!loaded.has(key)) loaded.set(key, load(localImage(id, size) || cover(id, size, true), id));
    return loaded.get(key);
  };
  const all = (ids, size) => Promise.all(ids.map((id) => get(id, size)));
  const first = info.artists[0];
  const primary = first?.image ? cover(first.image, 1000, true) : null;
  const [wall, tracks, artists, portrait, backdrop, more] = await Promise.all([
    all(info.wall, 640),
    all(info.tracks.map((t) => t.image), 1000),
    all(info.artists.map((a) => a.image), 640),
    get(first?.image, 1000),
    // Breites Foto des Künstlers, falls Jellyfin eins hat
    primary?.includes('/Images/Primary') ? load(primary.replace('/Images/Primary', '/Images/Backdrop').replace(/&tag=[^&]*/, '').replace(/fillWidth=\d+&fillHeight=\d+/, 'maxHeight=1080'), first.image) : null,
    all(first?.covers || [], 1000),
  ]);
  const others = more.filter(Boolean);
  // Drei Auftritte des Künstlers, möglichst mit verschiedenen Bildern
  const pool = [...new Set([portrait, backdrop, ...others.slice(1), others[0], tracks[0]].filter(Boolean))];
  const hero = [0, 1, 2].map((i) => pool[i] || pool[0] || null);
  // Die buntesten und hellsten Cover füllen Zahl und Uhr
  const vivid = [...new Set([...tracks, ...wall].filter(Boolean))].map((image) => [image, tintOf(image).vivid * (0.3 + tintOf(image).light)]).sort((a, b) => b[1] - a[1]).map(([image]) => image);
  return { wall: wall.filter(Boolean), tracks, artists, hero, vivid: vivid.slice(0, 2) };
}
