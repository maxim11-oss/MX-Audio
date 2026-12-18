// „Zuletzt gehört“ auf der Startseite: Das gerade gespielte Album steht sofort vorn (wie bei Spotify). Jellyfin schreibt
// DatePlayed erst, wenn ein Titel zu Ende gehört gemeldet ist; ohne diese Vorwegnahme käme das Album erst Minuten später.

// Das Album des laufenden Titels in der Form, die die Alben-Reihen erwarten. Nichts für lokale Musik, Spotify oder
// Titel ohne Album (Jellyfin kennt sie nicht als Album).
export function albumOfPlaying(track) {
  if (!track || track.local || track.spotify || !track.albumId) return null;
  return {
    Id: track.albumId,
    Name: track.album,
    AlbumArtist: track.mainArtist || track.artist || '',
    ImageTags: track.imageId === track.albumId ? { Primary: 'lokal' } : {},
  };
}

// Neues Album nach vorn, früher schon gemerkte rücken nach; jedes Album nur einmal, höchstens max
export function putFirst(list, album, max = 12) {
  if (!album) return list;
  if (list[0]?.Id === album.Id) return list;
  return [album, ...list.filter((a) => a.Id !== album.Id)].slice(0, max);
}

// Die Alben dieser Sitzung (neuestes zuerst) vor dem Stand von Jellyfin, ohne Doppelte
export function mergeRecent(playedNow, fromServer) {
  if (!playedNow.length) return fromServer;
  const ids = new Set(playedNow.map((a) => a.Id));
  return [...playedNow, ...fromServer.filter((a) => !ids.has(a.Id))];
}
