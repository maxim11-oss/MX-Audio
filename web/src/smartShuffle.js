// Smart Shuffle (wie bei Spotify): eine Playlist gemischt, und nach je EVERY Titeln (und am Ende) kommt eine passende Empfehlung,
// die noch nicht in der Playlist steht. Die Empfehlungen holt PlaylistDetail.jsx bei Jellyfin (InstantMix der
// Playlist); sie tragen suggested: true, damit die Warteschlange sie kennzeichnen kann.

import { mainArtist, versionKey } from './songVersion.js';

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

// Gemischte Liste so umstellen, dass derselbe Hauptkünstler nur dann zweimal hintereinander kommt, wenn es nicht anders
// geht. Sonst bleibt die Reihenfolge; Titel ohne Künstler gelten nie als gleich. Hat einer mehr als die Hälfte der
// Titel, verteilen sich die übrigen gleichmäßig darunter (statt dass sein Rest am Ende am Stück läuft).
export function spreadArtists(list, artistOf = mainArtist) {
  const waiting = list.map((track) => ({ track, name: artistOf(track) }));
  const counts = new Map(); // Künstler → Titel, die noch kommen
  for (const { name } of waiting) if (name) counts.set(name, (counts.get(name) || 0) + 1);
  const having = []; // Zahl → so viele Künstler haben gerade so viele Titel
  for (const count of counts.values()) having[count] = (having[count] || 0) + 1;
  let most = Math.max(0, having.length - 1);
  let leader = null;
  const lead = () => {
    if (counts.get(leader) !== most) leader = [...counts].find(([, count]) => count === most)[0];
    return leader;
  };
  if (most * 2 > waiting.length + 1) {
    const name = lead();
    const own = waiting.filter((entry) => entry.name === name).map(({ track }) => track);
    const rest = spreadArtists(waiting.filter((entry) => entry.name !== name).map(({ track }) => track), artistOf);
    let used = 0;
    return own.flatMap((track, i) => {
      const upTo = Math.floor(((i + 1) * (rest.length + 1)) / own.length);
      return [track, ...rest.slice(used, (used = Math.min(rest.length, Math.max(used, upTo))))];
    });
  }
  const out = [];
  let last = '';
  while (waiting.length) {
    // Wer mehr als die Hälfte des Rests stellt, muss jetzt dran sein, sonst steht er am Ende mehrmals hintereinander
    const must = most * 2 > waiting.length && lead() !== last ? leader : '';
    const at = Math.max(0, waiting.findIndex(({ name }) => (must ? name === must : !name || name !== last)));
    const [{ track, name }] = waiting.splice(at, 1);
    if (name) {
      const count = counts.get(name);
      counts.set(name, count - 1);
      having[count]--;
      having[count - 1] = (having[count - 1] || 0) + 1;
      while (most && !having[most]) most--;
    }
    out.push(track);
    last = name;
  }
  return out;
}

// tracks: Titel der Playlist (Player-Form, mit id), suggestions: Empfehlungen in Player-Form. Weg fallen Empfehlungen,
// die es in der Playlist schon gibt, auch in anderer Fassung (songVersion.js), und jeder Song kommt nur einmal.
export function smartMix(tracks, suggestions, { every = EVERY, random = Math.random } = {}) {
  const own = spreadArtists(shuffle(tracks.filter(Boolean), random));
  const seen = new Set(own.map((track) => track.id));
  const songs = new Set(own.map(versionKey));
  const extra = [];
  for (const track of suggestions || []) {
    const song = versionKey(track);
    if (!track?.id || seen.has(track.id) || (song && songs.has(song))) continue;
    seen.add(track.id);
    songs.add(song);
    extra.push({ ...track, suggested: true });
  }
  const out = [];
  let before = '';
  own.forEach((track, i) => {
    out.push(track);
    // Nach jedem vollen Block und nach dem letzten Titel, damit auch kurze Playlists Neues bekommen
    if (((i + 1) % every !== 0 && i !== own.length - 1) || !extra.length) return;
    // Möglichst ein anderer Künstler als davor, danach und bei der letzten Empfehlung
    const near = [mainArtist(track), mainArtist(own[i + 1])].filter(Boolean);
    let at = extra.findIndex((t) => !near.includes(mainArtist(t)) && (!before || mainArtist(t) !== before));
    if (at < 0) at = extra.findIndex((t) => !near.includes(mainArtist(t)));
    const [pick] = extra.splice(Math.max(0, at), 1);
    before = mainArtist(pick);
    out.push(pick);
  });
  return out;
}
