// Was in die Regale „Neu erschienen, noch nicht da“ und „Ähnliche Künstler, noch nicht da“ kommt (discover.js). Nur die
// Auswahl, ohne Netz.
import { albumKey, artistKeys, plain } from '../social/requestState.js';

const DAY = 24 * 60 * 60 * 1000;
export const NEW_DAYS = 90;
export const MAX_RELEASES = 20;
export const MAX_ARTISTS = 12;
const PER_ARTIST = 2;
const NOBODY = new Set(['variousartists', 'verschiedeneinterpreten', 'unknownartist', 'unbekannterkunstler', 'soundtrack']);

// Welche Künstler das Konto hört oder mag, der wichtigste zuerst. Ein Herz oder ein Platz in der eigenen Bibliothek
// zählt so viel wie zehn Wiedergaben.
// played: Titel mit UserData.PlayCount, liked: Titel und Alben mit Herz, artists: Namen gefolgter oder favorisierter Künstler
export function seedArtists({ played = [], liked = [], artists = [] }, limit) {
  const scores = new Map();
  const add = (name, points) => {
    const key = plain(name);
    if (!key || NOBODY.has(key)) return;
    const entry = scores.get(key) || { name, score: 0 };
    entry.score += points;
    scores.set(key, entry);
  };
  const mainOf = (item) => item.AlbumArtists?.[0]?.Name || item.AlbumArtist || item.Artists?.[0] || '';
  for (const item of played) add(mainOf(item), Math.min(50, Number(item.UserData?.PlayCount) || 1));
  for (const item of liked) add(mainOf(item), 10);
  for (const name of artists) add(name, 10);
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((entry) => entry.name);
}

// Was auf dem Server liegt, zum Nachschlagen. albums: [{ name, artists }], tracks: [{ title, artist }]
export function ownedIndex({ albums = [], tracks = [] }) {
  const have = new Set();
  const artists = new Set();
  const put = (names, title) => {
    for (const name of names) {
      for (const key of artistKeys(name)) {
        artists.add(key);
        have.add(`${key}|${albumKey(title)}`);
      }
    }
  };
  for (const album of albums) put(album.artists, album.name);
  for (const track of tracks) put([track.artist], track.title);
  return {
    // Ein Album dieses Namens oder (bei Singles) der Titel selbst
    title: (artist, title) => artistKeys(artist).some((key) => have.has(`${key}|${albumKey(title)}`)),
    artist: (name) => artistKeys(name).some((key) => artists.has(key)),
  };
}

// Neue Alben und Singles, die fehlen, das neueste zuerst. releases: [{ artist, title, type, date, image }]
export function missingReleases(releases, owned, now = Date.now()) {
  const seen = new Set();
  const counts = new Map();
  const sorted = (releases || [])
    .filter((one) => {
      const date = Date.parse(one.date);
      return date <= now && date > now - NEW_DAYS * DAY && !owned.title(one.artist, one.title);
    })
    // Am selben Tag das Album vor der Single
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || (b.type === 'Album') - (a.type === 'Album'));
  const out = [];
  for (const one of sorted) {
    const artist = plain(one.artist);
    const key = `${artist}|${albumKey(one.title)}`;
    const count = counts.get(artist) || 0;
    if (seen.has(key) || count >= PER_ARTIST) continue;
    seen.add(key);
    counts.set(artist, count + 1);
    out.push(one);
  }
  return out.slice(0, MAX_RELEASES);
}

// Ähnliche Künstler nach Nähe. groups: [{ seed, related: [{ id, name, image }] }], der wichtigste Ausgangspunkt zuerst
export function missingArtists(groups, owned, limit = MAX_ARTISTS) {
  const scores = new Map();
  groups.forEach(({ seed, related }, rank) => {
    related.forEach((artist, at) => {
      if (!plain(artist.name) || owned.artist(artist.name)) return;
      const entry = scores.get(artist.id) || { ...artist, because: [], score: 0 };
      entry.score += 1 / (1 + rank * 0.15) / (1 + at * 0.1);
      if (entry.because.length < 2) entry.because.push(seed);
      scores.set(artist.id, entry);
    });
  });
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, limit).map(({ score: _score, ...artist }) => artist);
}
