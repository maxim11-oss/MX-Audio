// Android Auto: der Bibliotheksbaum, den das Auto anzeigt, ohne Netz und ohne Plugin (Tests in test/autoTree.test.js).
// Kennungen:  root · recent · favorites · playlists · albums · playlist:<id> · album:<id>
//             retry:<liste>           (Hinweis statt einer Liste; Öffnen lädt sie noch einmal)
//             play:<liste>:<stelle>   (liste ist eine der obigen Kennungen mit Titeln, z. B. play:playlist:<id>:3)

const HEX = /^[0-9a-f]{32}$/;
export const LIMIT = 200; // so viele Einträge zeigt das Auto
// Gespielt wird die ganze Liste (Grenzen wie in der App); Alben kommen ohnehin ganz, „Zuletzt gehört“ bleibt kurz
export const FULL = { playlist: 5000, favorites: 2000 };

export const ROOT = [
  { id: 'recent', title: 'Zuletzt gehört', browsable: true },
  { id: 'favorites', title: 'Lieblingssongs', browsable: true },
  { id: 'playlists', title: 'Playlists', browsable: true },
  { id: 'albums', title: 'Alben', browsable: true },
];

// Was hinter einer Kennung steckt; null, wenn sie unbekannt ist
export function parseId(id) {
  if (typeof id !== 'string') return null;
  if (id === 'root' || id === 'recent' || id === 'favorites' || id === 'playlists' || id === 'albums') return { kind: id };
  const folder = /^(playlist|album):([0-9a-f]{32})$/.exec(id);
  if (folder) return { kind: folder[1], target: folder[2] };
  const play = /^play:(.+):(\d{1,4})$/.exec(id);
  if (play) {
    const list = parseId(play[1]);
    if (!list || !['recent', 'favorites', 'playlist', 'album'].includes(list.kind)) return null;
    return { kind: 'play', list: play[1], index: Number(play[2]) };
  }
  return null;
}

// Die Liste hinter einem Hinweis (closed: „Öffne MX Audio auf dem Handy“ aus AutoBrowserService.java)
export const retryTarget = (id) => (id === 'closed' ? 'root' : String(id ?? '').replace(/^(retry:)+/, ''));

// Eintrag statt einer Liste, die sich nicht laden ließ
export const failureEntry = (id, signedIn) => ({
  id: `retry:${retryTarget(id)}`,
  title: signedIn ? 'Deine Musik ist gerade nicht erreichbar' : 'Melde dich in MX Audio auf dem Handy an',
  subtitle: 'Noch einmal versuchen',
  browsable: true,
});

// Die Jellyfin-Abfrage für eine Liste: [Pfad, Parameter] oder null (root, unbekannt)
export function queryFor(id, limit = LIMIT) {
  const at = parseId(id);
  if (!at) return null;
  const audio = { includeItemTypes: 'Audio', recursive: true, limit };
  switch (at.kind) {
    case 'recent':
      return ['Items', { ...audio, filters: 'IsPlayed', sortBy: 'DatePlayed', sortOrder: 'Descending', limit: 50 }];
    case 'favorites':
      return ['Items', { ...audio, filters: 'IsFavorite', sortBy: 'DateCreated', sortOrder: 'Descending' }];
    case 'playlists':
      return ['Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName', limit: LIMIT }];
    case 'albums':
      return ['Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy: 'DatePlayed,DateCreated', sortOrder: 'Descending', limit: 100 }];
    case 'playlist':
      return [`Playlists/${at.target}/Items`, { limit }];
    case 'album':
      return ['Items', { parentId: at.target, includeItemTypes: 'Audio', recursive: true, sortBy: 'ParentIndexNumber,IndexNumber,SortName' }];
    default:
      return null;
  }
}

// Ist die Liste eine mit Titeln (abspielbar) oder eine mit Ordnern (Playlists, Alben)?
export const holdsTracks = (id) => ['recent', 'favorites', 'playlist', 'album'].includes(parseId(id)?.kind);

const text = (value, max = 120) => String(value ?? '').slice(0, max);

// Titel einer Liste als abspielbare Einträge; tracks im Format des Players (toTrack)
export function trackEntries(listId, tracks) {
  return tracks.slice(0, LIMIT).map((t, i) => ({ id: `play:${listId}:${i}`, title: text(t.name), subtitle: text(t.artist), playable: true }));
}

// Playlists und Alben aus Jellyfin als Ordner
export function folderEntries(kind, items) {
  return items
    .filter((item) => HEX.test(item?.Id || ''))
    .slice(0, LIMIT)
    .map((item) => ({
      id: `${kind}:${item.Id}`,
      title: text(item.Name),
      subtitle: kind === 'album' ? text(item.AlbumArtist) : Number.isFinite(item.ChildCount) ? `${item.ChildCount} Titel` : '',
      browsable: true,
    }));
}

// Kopfzeile des Players im Auto („Aus der Playlist …“), wie options.from beim Abspielen
export function originFor(listId, name) {
  const kind = parseId(listId)?.kind;
  if (kind === 'recent') return { label: 'Zuletzt gehört', name: 'Android Auto' };
  if (kind === 'favorites') return { label: 'Playlist', name: 'Lieblingssongs' };
  if (kind === 'playlist') return { label: 'Playlist', name: name || '' };
  if (kind === 'album') return { label: 'Album', name: name || '' };
  return null;
}
