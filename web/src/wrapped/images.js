import { landscape } from './landscape.js';
import { cover, isNative } from '../api.js';
import { localImage } from '../offline.js';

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
  const [tracks, artists, portrait, backdrop, more, album] = await Promise.all([
    all(info.tracks.map((t) => t.image), 1000),
    all(info.artists.map((a) => a.image), 640),
    get(first?.image, 1000),
    // Breites Foto des Künstlers, falls Jellyfin eins hat
    primary?.includes('/Images/Primary') ? load(primary.replace('/Images/Primary', '/Images/Backdrop').replace(/&tag=[^&]*/, '').replace(/fillWidth=\d+&fillHeight=\d+/, 'maxHeight=1080'), first.image) : null,
    all(first?.covers || [], 1000),
    get(info.album?.image, 1000),
  ]);
  const others = more.filter(Boolean);
  const hero = [portrait || backdrop || others[0] || tracks[0], backdrop || portrait || others[0]];
  const label = info.kind === 'month' ? info.short.slice(0, 3).toUpperCase() : info.short;
  return { label, backdrop: landscape(info.kind), album, tracks, artists, hero };
}
