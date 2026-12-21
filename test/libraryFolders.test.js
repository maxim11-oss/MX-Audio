// Aufruf: node --test test/libraryFolders.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NAME_MAX,
  FOLDER_ID,
  cleanName,
  newFolderId,
  createFolder,
  renameFolder,
  deleteFolder,
  moveToFolder,
  folderOf,
  playlistsIn
} from '../web/src/libraryFolders.js';

test('cleanName: Leerraum wird zu einem Leerzeichen, Länge beschränkt', () => {
  assert.equal(cleanName('  hallo   welt  '), 'hallo welt');
  assert.equal(cleanName('a'.repeat(NAME_MAX + 10)), 'a'.repeat(NAME_MAX));
});

test('newFolderId: Generiert ID mit 10 Zeichen nach "folder-"', () => {
  const mockRandom = () => 0;
  assert.match(newFolderId(mockRandom), FOLDER_ID);
  assert.equal(newFolderId(mockRandom), 'folder-0000000000');
});

test('createFolder: Legt neuen Ordner zuoberst an, leerer Name ändert nichts', () => {
  const list = [];
  const now = 1700000000000;
  const result = createFolder([{ type: 'playlist', id: 'p1' }], 'Test', { id: 'folder-abcdef', now });
  assert.deepEqual(result, [{ type: 'folder', id: 'folder-abcdef', name: 'Test', addedAt: now }, { type: 'playlist', id: 'p1' }]);
  assert.equal(createFolder(list, '   '), list);
  assert.equal(createFolder(list, ''), list);
});

test('renameFolder: Benennt Ordner um, leerer Name ändert nichts', () => {
  const list = [{ type: 'folder', id: 'folder-abc123', name: 'Alt' }];
  const result = renameFolder(list, 'folder-abc123', 'Neu');
  assert.equal(result[0].name, 'Neu');
  assert.equal(renameFolder(list, 'folder-abc123', ''), list);
});

test('deleteFolder: entfernt den Ordner, seine Playlists bleiben oben, andere Ordner unberührt', () => {
  const folderId = 'folder-abc123';
  const list = [
    { type: 'folder', id: folderId, name: 'Ordner' },
    { type: 'playlist', id: 'p1', folder: folderId },
    { type: 'playlist', id: 'p2', folder: folderId },
    { type: 'playlist', id: 'p3' },
    { type: 'folder', id: 'folder-other1', name: 'Anderer' },
    { type: 'playlist', id: 'p4', folder: 'folder-other1' }
  ];
  const result = deleteFolder(list, folderId);
  assert.deepEqual(result, [
    { type: 'playlist', id: 'p1' },
    { type: 'playlist', id: 'p2' },
    { type: 'playlist', id: 'p3' },
    { type: 'folder', id: 'folder-other1', name: 'Anderer' },
    { type: 'playlist', id: 'p4', folder: 'folder-other1' }
  ]);
});

test('moveToFolder: Legt Playlist in Ordner, nimmt sie heraus, unbekannter Ordner ändert nichts', () => {
  const folderId = 'folder-abc123';
  const list = [
    { type: 'folder', id: folderId, name: 'Ordner' },
    { type: 'playlist', id: 'p1' }
  ];
  const result = moveToFolder(list, 'p1', folderId);
  assert.equal(result[0].type, 'folder');
  assert.equal(result[1].type, 'playlist');
  assert.equal(result[1].id, 'p1');
  assert.equal(result[1].folder, folderId);
  assert.deepEqual(moveToFolder(result, 'p1', null)[1], { type: 'playlist', id: 'p1' });
  assert.equal(moveToFolder(result, 'p1', folderId), result);
  assert.equal(moveToFolder(list, 'p1', null), list);
  assert.equal(moveToFolder(list, 'p1', 'unknown'), list);
  assert.equal(moveToFolder(list, 'unknown', folderId), list);
});

test('folderOf: Gibt null für Playlist mit gelöschtem Ordner zurück', () => {
  const folderId = 'folder-abc123';
  const list = [
    { type: 'folder', id: folderId, name: 'Ordner' },
    { type: 'playlist', id: 'p1', folder: folderId }
  ];
  assert.equal(folderOf(list, list[1]), folderId);
  // Ordner weg, die Playlist trägt ihn aber noch (etwa von einem anderen Gerät): steht oben
  const stale = [{ type: 'playlist', id: 'p1', folder: folderId }];
  assert.equal(folderOf(stale, stale[0]), null);
  assert.equal(folderOf(list, list[0]), null);
});

test('playlistsIn: Gibt Playlists in Reihenfolge zurück', () => {
  const folderId = 'folder-abc123';
  const list = [
    { type: 'folder', id: folderId, name: 'Ordner' },
    { type: 'playlist', id: 'p1', folder: folderId },
    { type: 'playlist', id: 'p2' },
    { type: 'playlist', id: 'p3', folder: folderId }
  ];
  assert.deepEqual(playlistsIn(list, folderId), ['p1', 'p3']);
});
