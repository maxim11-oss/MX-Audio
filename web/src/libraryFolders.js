// Playlist-Ordner (wie bei Spotify): Ordner sind eigene Einträge der Bibliothek (library.js), Playlists merken sich
// ihren Ordner im Feld folder. Reine Funktionen ohne Browser, getestet in test/libraryFolders.test.js.
//
//   Ordner:   { type: 'folder', id: 'folder-…', name, addedAt }
//   Playlist: { type: 'playlist', id, addedAt, folder?: 'folder-…' }
//
// Eine Playlist, deren Ordner es nicht (mehr) gibt, steht oben in der Bibliothek. Ordner in Ordnern gibt es nicht.

export const NAME_MAX = 100;
export const FOLDER_ID = /^folder-[0-9a-z]{6,24}$/;

export const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

export function newFolderId(random = Math.random) {
  let id = '';
  while (id.length < 10) id += Math.floor(random() * 36).toString(36);
  return `folder-${id}`;
}

export const foldersOf = (list) => list.filter((entry) => entry.type === 'folder');

// Gibt es den Ordner, in dem die Playlist steht?
export function folderOf(list, entry) {
  if (entry?.type !== 'playlist' || !entry.folder) return null;
  return foldersOf(list).some((folder) => folder.id === entry.folder) ? entry.folder : null;
}

// Neuer Ordner zuoberst. Ohne Namen kommt nichts dazu (die Liste bleibt dieselbe).
export function createFolder(list, name, { id = newFolderId(), now = Date.now() } = {}) {
  const clean = cleanName(name);
  if (!clean) return list;
  return [{ type: 'folder', id, name: clean, addedAt: now }, ...list];
}

export function renameFolder(list, id, name) {
  const clean = cleanName(name);
  if (!clean) return list;
  return list.map((entry) => (entry.type === 'folder' && entry.id === id ? { ...entry, name: clean } : entry));
}

// Ordner löschen: Die Playlists darin bleiben und stehen wieder oben
export function deleteFolder(list, id) {
  return list
    .filter((entry) => !(entry.type === 'folder' && entry.id === id))
    .map((entry) => (entry.folder === id ? withoutFolder(entry) : entry));
}

function withoutFolder(entry) {
  const { folder, ...rest } = entry; // eslint-disable-line no-unused-vars
  return rest;
}

// Playlist in einen Ordner legen (folderId) oder herausnehmen (null). Nur Playlists der Bibliothek, nur in vorhandene
// Ordner; sonst bleibt die Liste dieselbe.
export function moveToFolder(list, playlistId, folderId) {
  if (folderId && !foldersOf(list).some((folder) => folder.id === folderId)) return list;
  let changed = false;
  const next = list.map((entry) => {
    if (entry.type !== 'playlist' || entry.id !== playlistId) return entry;
    if ((entry.folder || null) === (folderId || null)) return entry;
    changed = true;
    return folderId ? { ...entry, folder: folderId } : withoutFolder(entry);
  });
  return changed ? next : list;
}

// Kennungen der Playlists in einem Ordner, in der Reihenfolge der Bibliothek
export const playlistsIn = (list, folderId) => list.filter((entry) => entry.type === 'playlist' && entry.folder === folderId).map((entry) => entry.id);
