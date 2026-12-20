import { foldText, fuzzySearchScore } from './searchText.js';

// Bester Treffer: ein exakter Namenstreffer zuerst (Künstler vor Album vor Song vor Playlist), dann ein Name, der
// mit dem Suchbegriff beginnt, sonst der erste Song. Verglichen wird ohne Akzente und Groß-/Kleinschreibung.
export function topResult(term, { artists, albums, songs, playlists }, fuzzy = false) {
  if (fuzzy) {
    let best = null;
    for (const [kind, items] of [['artist', artists], ['album', albums], ['song', songs], ['playlist', playlists]]) {
      for (const item of items) {
        const score = fuzzySearchScore(item.Name, term);
        if (score !== null && (!best || score < best.score)) best = { kind, item, score };
      }
    }
    if (best) return { kind: best.kind, item: best.item };
  }
  const q = foldText(term);
  const same = (item) => foldText(item.Name) === q;
  const exact = [
    ['artist', artists.find(same)],
    ['album', albums.find(same)],
    ['song', songs.find(same)],
    ['playlist', playlists.find(same)],
  ].find(([, item]) => item);
  if (exact) return { kind: exact[0], item: exact[1] };
  // Wie bei Spotify: Name beginnt mit dem Suchbegriff ("bonez" → Bonez MC), Künstler vor Album vor Song
  const starts = (item) => foldText(item.Name).startsWith(q);
  const prefix = [
    ['artist', artists.find(starts)],
    ['album', albums.find(starts)],
    ['song', songs.find(starts)],
  ].find(([, item]) => item);
  if (prefix) return { kind: prefix[0], item: prefix[1] };
  // Ein Künstler, dessen Name den Suchbegriff enthält, schlägt den ersten Song (artists sind nur Einzelkünstler)
  const inside = artists.find((item) => foldText(item.Name).includes(q));
  if (inside) return { kind: 'artist', item: inside };
  if (songs.length) return { kind: 'song', item: songs[0] };
  if (artists.length) return { kind: 'artist', item: artists[0] };
  if (albums.length) return { kind: 'album', item: albums[0] };
  if (playlists.length) return { kind: 'playlist', item: playlists[0] };
  return null;
}
