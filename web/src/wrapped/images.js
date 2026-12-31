import { landscape } from './landscape.js';
import { contrasting, paletteOf, warmPalette } from './palette.js';
import { forgetType, loadFonts } from './type.js';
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

async function loadArt(info) {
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
  const hero = portrait || backdrop || more.find(Boolean) || null;
  return { album, tracks, artists: artists.map((one, i) => one || (i === 0 ? hero : null)), hero, ...(await moodsOf(info.kind, tracks, album, hero, artists)) };
}

// Bilder und Schrift für den Rückblick. fonts: schon früher begonnenes Laden der Schrift (loadFonts)
export async function loadStoryArt(info, fonts = loadFonts()) {
  const [art] = await Promise.all([loadArt(info), fonts]);
  forgetType();
  return art;
}

// Jede Szene bekommt die Farbe ihres Bildes. Sie muss gemessen sein, bevor ein Bild auf eine andere Leinwand kommt.
const breathe = () => new Promise((resolve) => setTimeout(resolve));
export async function moodsOf(kind, tracks, album, hero, artists = []) {
  const warm = warmPalette();
  const found = new Map();
  const read = (image) => {
    if (!image) return null;
    if (!found.has(image)) found.set(image, paletteOf(image));
    return found.get(image);
  };
  const main = read(tracks[0]) || read(album) || read(hero) || warm;
  const all = [...tracks, album, hero, ...artists].map(read);
  const palettes = {
    main,
    album: read(album) || main,
    // Die Uhr hat kein eigenes Bild: Sie nimmt die Farbe, die sich am stärksten absetzt
    uhr: contrasting(all, read(album) || main),
    artist: read(hero) || main,
  };
  const trackColors = tracks.map((image) => read(image) || { band: '#2b282c' });
  const stage = document.querySelector('.story-stage');
  const wide = stage && stage.clientWidth > stage.clientHeight;
  const lands = new Map();
  const moods = {};
  for (const [name, palette] of Object.entries(palettes)) {
    if (!lands.has(palette.key)) {
      // Dazwischen kommt die Oberfläche zum Zug, sonst steht das Handy beim Öffnen am Stück
      await breathe();
      lands.set(palette.key, landscape(kind, palette, wide));
    }
    moods[name] = { palette, land: lands.get(palette.key) };
  }
  return { moods, trackColors };
}
