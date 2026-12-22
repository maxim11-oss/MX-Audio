// Für Empfehlungen: Ist ein Titel nur eine andere Fassung (Live, Remaster, Remix, Radio Edit …) eines Titels, den man
// schon hat? Strenger als sameSong.js (gleicher Name und gleiche Länge): Einen Vorschlag zu viel wegzulassen schadet
// nicht, denselben Song noch einmal vorzuschlagen schon. Für Herz und Zählung gilt weiter nur sameSong.js.
// Nimmt Jellyfin-Einträge (Name, Artists) und Titel aus toTrack (name, artists/mainArtist).
import { foldText } from './searchText.js';

const WORDS = String.raw`(?:versions?|fassung|edit|(?:re)?mix|remaster(?:ed)?|live|acoustic|akustik|unplugged|instrumental|demo|deluxe|bonus|explicit|clean|mono|stereo|sped up|slowed|nightcore|a ?cappella|extended|re-?recorded|feat|ft|featuring|with|prod)`;
// In der Klammer darf eine weitere stehen: „Halo (Live (at Wembley))“
const INNER = String.raw`(?:[^()[\]]|[([][^()[\]]*[)\]])*`;
const BRACKETS = new RegExp(String.raw`\s*[([]${INNER}(?<![\p{L}\p{N}])${WORDS}(?![\p{L}\p{N}])${INNER}[)\]]`, 'gu');
const SUFFIX = new RegExp(String.raw`\s+[-–—]\s+(?:[^-–—]*[^-–—\p{L}\p{N}])?${WORDS}(?![\p{L}\p{N}]).*$`, 'u');
const GUESTS = /\s+(?:feat\.?|ft\.?|featuring)\s.*$/u;

// Titel ohne Zusätze der Fassung; besteht er nur aus einem Zusatz („(Live)“), zählt er ganz
export function baseTitle(name) {
  const full = foldText(name);
  const base = full.replace(BRACKETS, '').replace(SUFFIX, '').replace(GUESTS, '').trim();
  return base || full;
}

// Hauptkünstler in Vergleichsform, '' wenn keiner bekannt ist
export function mainArtist(item) {
  const first = item?.mainArtist || item?.artists?.[0]?.name || item?.ArtistItems?.[0]?.Name || item?.Artists?.[0] || item?.artist || item?.AlbumArtist;
  return foldText(first);
}

// Ohne Namen oder Künstler lässt sich nichts vergleichen: ''
export function versionKey(item) {
  const title = baseTitle(item?.Name ?? item?.name);
  const artist = mainArtist(item);
  return title && artist ? `${title}\u0000${artist}` : '';
}
