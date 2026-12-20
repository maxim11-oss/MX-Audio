// Smart Shuffle (wie bei Spotify): eine Playlist gemischt, und nach je EVERY Titeln (und am Ende) kommt eine passende Empfehlung,
// die noch nicht in der Playlist steht. Die Empfehlungen holt PlaylistDetail.jsx bei Jellyfin (InstantMix der
// Playlist); sie tragen suggested: true, damit die Warteschlange sie kennzeichnen kann.

export const EVERY = 3;

// Gleiches Mischen wie in der Warteschlange (Fisher-Yates), mit wählbarem Zufall für die Tests
export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// tracks: Titel der Playlist (Player-Form, mit id), suggestions: Empfehlungen in Player-Form
export function smartMix(tracks, suggestions, { every = EVERY, random = Math.random } = {}) {
  const own = shuffle(tracks.filter(Boolean), random);
  const seen = new Set(own.map((track) => track.id));
  const extra = [];
  for (const track of suggestions || []) {
    if (!track?.id || seen.has(track.id)) continue;
    seen.add(track.id);
    extra.push({ ...track, suggested: true });
  }
  const out = [];
  own.forEach((track, i) => {
    out.push(track);
    // Nach jedem vollen Block und nach dem letzten Titel, damit auch kurze Playlists Neues bekommen
    if (((i + 1) % every === 0 || i === own.length - 1) && extra.length) out.push(extra.shift());
  });
  return out;
}
