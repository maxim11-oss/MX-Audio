// Woraus wird gerade gehört? Abspielknöpfe (Pause statt Abspielen) und die Bibliothek (grüner Name) fragen dasselbe.
//   from / origin  Herkunft einer Wiedergabe: { label, name } für den Kopf des großen Players und, wo es eine feste
//                  Seite gibt, { type, id }. Die Kennung zählt: Zwei Playlists dürfen gleich heißen.
export const fromAlbum = (id, name) => ({ type: 'album', id, label: 'Aus dem Album', name });
export const fromPlaylist = (id, name) => ({ type: 'playlist', id, label: 'Aus der Playlist', name });
export const fromArtist = (id, name) => ({ type: 'artist', id, label: 'Vom Künstler', name });
export const FAVORITES_FROM = { type: 'favorites', id: 'favorites', label: 'Aus deinen Favoriten', name: 'Favoriten' };
export const DOWNLOADS_FROM = { type: 'downloads', id: 'downloads', label: 'Offline', name: 'Heruntergeladen' };

// Die Herkunft zu einem Eintrag der Bibliothek oder einer Kachel ({ type, id, name })
export function fromEntry({ type, id, name }) {
  if (type === 'album') return fromAlbum(id, name);
  if (type === 'playlist') return fromPlaylist(id, name);
  if (type === 'artist') return fromArtist(id, name);
  if (type === 'favorites') return FAVORITES_FROM;
  if (type === 'downloads') return DOWNLOADS_FROM;
  return null;
}

// origin: woher die laufende Wiedergabe kommt (oder null), albumId: Album des laufenden Titels
export function playsFrom(from, origin, albumId) {
  if (!from) return false;
  // Herkunft unbekannt (von einem Gerät mit älterer App übernommen): Dann gilt das Album des Titels
  if (!origin) return from.type === 'album' && Boolean(albumId) && from.id === albumId;
  if (from.id && origin.id) return from.type === origin.type && from.id === origin.id;
  // Seiten ohne Kennung (Genre, Verlauf): Art und Name zusammen
  return !from.id && !origin.id && from.label === origin.label && from.name === origin.name;
}
