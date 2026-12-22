// Öffentliche Cover für den Discord-Status: Discord lädt Bilder selbst aus dem Netz und erreicht die aus
// Jellyfin nicht. Gesucht wird dasselbe Album erst bei Spotify (wenn verbunden), sonst bei Apple Music;
// jedes Album nur einmal, auch wenn nichts gefunden wurde. Ging dabei etwas schief (Netz weg, Apple bremst bei vielen
// Suchen), ist nichts entschieden: Dann wird nach einer Minute neu gesucht statt erst nach einem Neustart.
const PUBLIC = /^https:\/\/(i\.scdn\.co|is\d+-ssl\.mzstatic\.com)\/[\w./%+-]+$/;
const LIMIT = 500;
const RETRY_MS = 60 * 1000;
const loose = (text) => String(text || '').toLowerCase().replace(/[\s\p{P}]+/gu, '');

export function createCovers(spotifyToken, { now = Date.now } = {}) {
  const found = new Map(); // Album → { url, until }
  const running = new Map();

  async function fromSpotify({ artist, album, title }) {
    const token = await spotifyToken().catch(() => null);
    if (!token) return null;
    const type = album ? 'album' : 'track';
    const query = album ? `album:${album} artist:${artist}` : `track:${title} artist:${artist}`;
    const res = await fetch(`https://api.spotify.com/v1/search?${new URLSearchParams({ q: query, type, limit: '3' })}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Antwort ${res.status}`);
    const data = await res.json();
    const items = (album ? data.albums?.items : data.tracks?.items.map((track) => track.album)) || [];
    const hit = items.find((item) => item && (!album || loose(item.name) === loose(album))) || items[0];
    return hit?.images?.[1]?.url || hit?.images?.[0]?.url || null;
  }

  async function fromApple({ artist, album, title }) {
    const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term: `${artist} ${album || title}`, entity: album ? 'album' : 'song', limit: '5' })}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Antwort ${res.status}`);
    const results = (await res.json()).results || [];
    // Lieber kein Bild als das eines anderen Künstlers oder Albums; Zusätze wie „(Deluxe)“ oder „- Single“ dürfen abweichen
    const wanted = loose(album || title);
    const hit = results.find((item) => {
      const name = loose(album ? item.collectionName : item.trackName);
      return loose(item.artistName).includes(loose(artist)) && name && (name.startsWith(wanted) || wanted.startsWith(name));
    });
    return hit?.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/600x600bb.') || null;
  }

  return {
    isPublic: (url) => PUBLIC.test(String(url || '')),
    // track: { artist, album, title }; liefert eine öffentliche Bildadresse oder null
    async find(track) {
      const artist = track.artist.split(', ')[0];
      if (!artist || (!track.album && !track.title)) return null;
      const key = `${loose(artist)}|${loose(track.album || track.title)}`;
      const known = found.get(key);
      if (known && now() < known.until) return known.url;
      if (running.has(key)) return running.get(key);
      const job = (async () => {
        let url = null;
        let failed = false;
        for (const source of [fromSpotify, fromApple]) {
          url = await source({ artist, album: track.album, title: track.title }).catch(() => {
            failed = true;
            return null;
          });
          if (url && PUBLIC.test(url)) break;
          url = null;
        }
        found.delete(key);
        if (found.size >= LIMIT) found.delete(found.keys().next().value);
        found.set(key, { url, until: !url && failed ? now() + RETRY_MS : Infinity });
        return url;
      })().finally(() => running.delete(key));
      running.set(key, job);
      return job;
    },
  };
}
