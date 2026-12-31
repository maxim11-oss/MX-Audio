import { loadAlbum, loadFavorites, loadPlaylist } from './offline.js';

// Die Titel eines Albums, einer Playlist oder der Favoriten als Jellyfin-Einträge. Der einzige Weg dafür: Es sind genau
// die Abfragen, die das Herunterladen festhält, darum klappt das Abspielen auch ohne Netz.
export async function tracksOf({ type, id }) {
  if (type === 'album') return (await loadAlbum(id))[1].Items;
  return (await (type === 'favorites' ? loadFavorites() : loadPlaylist(id))).Items;
}
