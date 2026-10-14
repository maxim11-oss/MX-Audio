// Öffentliche Cover für den Discord-Status: Discord lädt Bilder selbst aus dem Netz und erreicht die aus
// Jellyfin nicht. Gesucht wird dasselbe Album erst bei Spotify (wenn verbunden), sonst bei Apple Music;
// jedes Album nur einmal, auch wenn nichts gefunden wurde.
const PUBLIC = /^https:\/\/(i\.scdn\.co|is\d+-ssl\.mzstatic\.com)\/[\w./%+-]+$/;
const LIMIT = 500;
const loose = (text) => String(text || '').toLowerCase().replace(/[\s\p{P}]+/gu, '');

export function createCovers(spotifyToken) {
  const found = new Map();

  async function fromSpotify({ artist, album, title }) {
    const token = await spotifyToken().catch(() => null);
    if (!token) return null;
    const type = album ? 'album' : 'track';
    const query = album ? `album:${album} artist:${artist}` : `track:${title} artist:${artist}`;
    const res = await fetch(`https://api.spotify.com/v1/search?${new URLSearchParams({ q: query, type, limit: '3' })}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const items = (album ? data.albums?.items : data.tracks?.items.map((track) => track.album)) || [];
    const hit = items.find((item) => item && (!album || loose(item.name) === loose(album))) || items[0];
    return hit?.images?.[1]?.url || hit?.images?.[0]?.url || null;
  }

  async function fromApple({ artist, album, title }) {
    const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term: `${artist} ${album || title}`, entity: album ? 'album' : 'song', limit: '5' })}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const results = (await res.json()).results || [];
    const hit = results.find((item) => loose(item.artistName).includes(loose(artist))) || results[0];
    return hit?.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/600x600bb.') || null;
  }

  return {
    isPublic: (url) => PUBLIC.test(String(url || '')),
    // track: { artist, album, title }; liefert eine öffentliche Bildadresse oder null
    async find(track) {
      const artist = track.artist.split(', ')[0];
      if (!artist || (!track.album && !track.title)) return null;
      const key = `${loose(artist)}|${loose(track.album || track.title)}`;
      if (found.has(key)) return found.get(key);
      let url = null;
      for (const source of [fromSpotify, fromApple]) {
        url = await source({ artist, album: track.album, title: track.title }).catch(() => null);
        if (url && PUBLIC.test(url)) break;
        url = null;
      }
      if (found.size >= LIMIT) found.delete(found.keys().next().value);
      found.set(key, url);
      return url;
    },
  };
}
