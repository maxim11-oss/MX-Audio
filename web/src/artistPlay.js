import { sortKey } from './sortName.js';

// Reihenfolge für "Alles abspielen" bei einem Künstler (getestet in test/artistPlay.test.js): nach Erscheinungsjahr
// des Albums, dann Albumname (damit Alben desselben Jahres nicht durcheinander laufen), Disc, Titelnummer.
// albumYears: Map Album-Id → Jahr (aus der Albumliste der Künstlerseite); fehlt es, gilt das Jahr des Titels;
// ohne Jahr steht ein Album am Ende.
export function orderArtistTracks(tracks, albumYears = new Map()) {
  const year = (t) => albumYears.get(t.AlbumId) ?? t.ProductionYear ?? Infinity;
  return tracks
    .map((t, n) => ({ t, n }))
    .sort((a, b) => {
      const [x, y] = [year(a.t), year(b.t)];
      if (x !== y) return x === Infinity ? 1 : y === Infinity ? -1 : x - y;
      const album = (a.t.AlbumId || '').localeCompare(b.t.AlbumId || '') ;
      const byName = sortKey(a.t.Album || '').localeCompare(sortKey(b.t.Album || ''), 'de', { numeric: true, sensitivity: 'base' });
      if (byName) return byName;
      if (album) return album;
      return (a.t.ParentIndexNumber ?? 1) - (b.t.ParentIndexNumber ?? 1) || (a.t.IndexNumber ?? 0) - (b.t.IndexNumber ?? 0) || a.n - b.n;
    })
    .map((x) => x.t);
}
