// Playlist-Ordner: anlegen, umbenennen und eine Playlist hineinlegen (libraryFolders.js, library.js). Wie „Neue
// Playlist“ über Ereignisse, damit jede Zeile, jedes Menü und die Playlist-Seite sie öffnen können.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../icons.jsx';
import { tap } from '../../haptics.js';
import { notice } from '../../toast.js';
import { addFolder, putInFolder, renameLibraryFolder, useLibrary } from '../../library.js';
import { NAME_MAX, folderOf, foldersOf } from '../../libraryFolders.js';
import { PlaylistSheet } from './PlaylistDialogs.jsx';

const NEW = 'app:folder-new';
const RENAME = 'app:folder-rename';
const MOVE = 'app:folder-move';

// playlist: { id, name } legt diese Playlist gleich in den neuen Ordner
export const newFolder = (playlist = null) => window.dispatchEvent(new CustomEvent(NEW, { detail: { playlist } }));
export const renameFolderDialog = (folder) => window.dispatchEvent(new CustomEvent(RENAME, { detail: { folder } }));
export const moveToFolderDialog = (playlist) => window.dispatchEvent(new CustomEvent(MOVE, { detail: { playlist } }));

export function FolderDialogs() {
  const [request, setRequest] = useState(null);
  useEffect(() => {
    const on = (kind) => (e) => setRequest({ kind, ...e.detail, key: Date.now() });
    const handlers = [
      [NEW, on('new')],
      [RENAME, on('rename')],
      [MOVE, on('move')],
    ];
    handlers.forEach(([name, fn]) => window.addEventListener(name, fn));
    return () => handlers.forEach(([name, fn]) => window.removeEventListener(name, fn));
  }, []);
  if (!request) return null;
  // Nur diesen Dialog schließen: Am Handy meldet sich ein ausgleitendes Blatt erst später, dann kann schon der nächste offen sein
  const key = request.key;
  const done = () => setRequest((now) => (now?.key === key ? null : now));
  if (request.kind === 'move') return <MoveSheet key={request.key} playlist={request.playlist} onClose={done} />;
  return <NameForm key={request.key} folder={request.folder} playlist={request.playlist} onClose={done} />;
}

// Name eines neuen Ordners (folder fehlt) oder eines vorhandenen
function NameForm({ folder, playlist, onClose }) {
  const [name, setName] = useState(folder?.name || 'Neuer Ordner');
  const input = useRef(null);
  useEffect(() => input.current?.select(), []);
  const submit = (e, close) => {
    e.preventDefault();
    if (!name.trim()) return;
    tap();
    if (folder) {
      renameLibraryFolder(folder.id, name);
    } else {
      const id = addFolder(name);
      if (id && playlist) {
        putInFolder(playlist.id, id);
        notice(`„${playlist.name}“ liegt jetzt in „${name.trim()}“`, 2500);
      } else if (id) notice('Ordner erstellt');
    }
    close();
  };
  const label = folder ? 'Ordner umbenennen' : 'Neuer Ordner';
  return (
    <PlaylistSheet label={label} onClose={onClose}>
      {(close) => (
        <form className="pm-create" onSubmit={(e) => submit(e, close)}>
          <h2>{folder ? 'Ordner umbenennen' : 'Gib deinem Ordner einen Namen'}</h2>
          <input ref={input} className="pm-create-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} placeholder="Name des Ordners" aria-label="Name des Ordners" autoFocus required />
          <div className="pm-create-actions">
            <button type="button" className="ghost pm-round" onClick={close}>
              Abbrechen
            </button>
            <button className="primary pm-round" disabled={!name.trim()}>
              {folder ? 'Speichern' : 'Erstellen'}
            </button>
          </div>
        </form>
      )}
    </PlaylistSheet>
  );
}

// „In Ordner verschieben“: alle Ordner, der aktuelle mit Haken, dazu „Neuer Ordner“ und „Aus Ordner nehmen“
function MoveSheet({ playlist, onClose }) {
  const library = useLibrary();
  const folders = foldersOf(library);
  const current = folderOf(library, library.find((entry) => entry.id === playlist.id));
  const pick = (folderId, close) => {
    tap();
    putInFolder(playlist.id, folderId);
    const target = folders.find((folder) => folder.id === folderId);
    notice(target ? `In „${target.name}“ verschoben` : 'Aus dem Ordner genommen', 2000);
    close();
  };
  return (
    <PlaylistSheet label="In Ordner verschieben" onClose={onClose}>
      {(close) => (
        <div className="folder-move">
          <h2>In Ordner verschieben</h2>
          <p className="folder-move-what">{playlist.name}</p>
          <ul className="folder-move-list">
            <li>
              <button
                type="button"
                onClick={() => {
                  close();
                  newFolder(playlist);
                }}
              >
                <Icon name="plus" size={20} />
                Neuer Ordner …
              </button>
            </li>
            {folders.map((folder) => (
              <li key={folder.id}>
                <button type="button" aria-current={current === folder.id ? 'true' : undefined} onClick={() => pick(folder.id, close)}>
                  <Icon name="folder" size={20} />
                  {folder.name}
                  {current === folder.id && <Icon name="check" size={18} />}
                </button>
              </li>
            ))}
            {current && (
              <li>
                <button type="button" onClick={() => pick(null, close)}>
                  <Icon name="close" size={20} />
                  Aus Ordner nehmen
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </PlaylistSheet>
  );
}
