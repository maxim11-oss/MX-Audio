// Welches Video zu einer Anfrage passt: das zum gewünschten Titel, sonst das erste zu den vorderen Titeln des Albums.
// api(pfad) wie in api.js. Ergebnis: { song, videos } oder null
const TRIES = 4;

export async function findStandIn(api, { artist, title, album }) {
  let songs = title ? [{ name: title, ms: 0 }] : [];
  if (!songs.length) {
    const known = await api(`/requests/lookup?${new URLSearchParams({ artist, title: '', album })}`).catch(() => null);
    songs = (known?.tracks || []).slice(0, TRIES);
    // Singles heißen wie ihr Titel
    if (!songs.length) songs = [{ name: album, ms: 0 }];
  }
  for (const song of songs) {
    const { videos } = await api(`/videos/find?${new URLSearchParams({ artist, title: song.name, length: String(Math.round((song.ms || 0) / 1000)) })}`);
    if (videos?.length) return { song: song.name, videos };
  }
  return null;
}
