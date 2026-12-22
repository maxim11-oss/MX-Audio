// „Neu von deinen Künstlern“ (wie Spotifys Release Radar): Alben, die in den letzten Wochen in Jellyfin dazukamen und
// von einem Künstler stammen, dem man folgt (Künstler in der Bibliothek, library.js). Jellyfin kennt kein
// Erscheinungsdatum zuverlässig, darum zählt der Tag, an dem das Album auf den Server kam (DateCreated).

import { foldText } from './searchText.js';

export const NEW_DAYS = 60;
// So viele Künstler gehen höchstens in eine Abfrage (die Adresse bleibt kurz genug)
export const MAX_ARTISTS = 150;
// So viele Alben eines Künstlers stehen höchstens vorn; weitere folgen erst nach denen der anderen
export const PER_ARTIST = 3;
const DAY = 24 * 60 * 60 * 1000;

// Kennungen der gefolgten Künstler aus der Bibliothek, die zuletzt hinzugefügten zuerst
export function followedArtists(entries) {
  const ids = (entries || [])
    .filter((entry) => entry?.type === 'artist' && /^[0-9a-f]{32}$/.test(entry.id))
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    .map((entry) => entry.id);
  return [...new Set(ids)].slice(0, MAX_ARTISTS);
}

// „Album (Deluxe Edition)“ und „Album [Explicit]“ sind dasselbe Album; „Album (Live)“, „Album (Live Edition)“ und „Album - Single“ nicht
const EDITION = /\s*[([](?![^()[\]]*\blive\b)[^()[\]]*\b(?:deluxe|expanded|edition|explicit|clean|bonus|remaster(?:ed)?|anniversary)\b[^()[\]]*[)\]]/gu;
const artistOf = (album) => album.AlbumArtists?.[0]?.Id || foldText(album.AlbumArtist) || album.ArtistItems?.[0]?.Id || '';
function albumKey(album) {
  const full = foldText(album.Name);
  const name = full.replace(EDITION, '').trim() || full;
  return name ? `${name}\u0000${artistOf(album)}` : album.Id;
}

// Aus Jellyfins Antwort nur Alben der gefolgten Künstler, die höchstens `days` Tage alt sind, das neueste zuerst.
// Dasselbe Album in zwei Ausgaben steht nur einmal da, und ein Künstler mit vielen neuen Alben (eine ganze
// Diskografie auf einmal) verdrängt die anderen nicht.
export function newFromArtists(albums, artistIds, now = Date.now(), days = NEW_DAYS) {
  const followed = new Set(artistIds);
  if (!followed.size) return [];
  const since = now - days * DAY;
  const sorted = (albums || [])
    .filter((album) => {
      const added = Date.parse(album?.DateCreated);
      if (!Number.isFinite(added) || added < since) return false;
      const ids = [...(album.AlbumArtists || []), ...(album.ArtistItems || [])].map((artist) => artist?.Id);
      return ids.some((id) => followed.has(id));
    })
    .sort((a, b) => Date.parse(b.DateCreated) - Date.parse(a.DateCreated));
  const seen = new Set();
  const counts = new Map();
  const front = [];
  const more = [];
  for (const album of sorted) {
    const key = albumKey(album);
    if (key && seen.has(key)) continue;
    seen.add(key);
    const artist = artistOf(album);
    const count = (counts.get(artist) || 0) + 1;
    counts.set(artist, count);
    (artist && count > PER_ARTIST ? more : front).push(album);
  }
  return [...front, ...more];
}
