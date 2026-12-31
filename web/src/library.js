import { api, jf } from './api.js';
import { createAccountList } from './accountList.js';
import { createStore } from './createStore.js';
import { isPinned, readPins, togglePin } from './pins.js';
import { serial } from './serial.js';
import { createFolder, deleteFolder, FOLDER_ID, moveToFolder, newFolderId, renameFolder } from './libraryFolders.js';

// Die Bibliothek (wie bei Spotify): Sie enthält nur, was man selbst hinzugefügt hat, also Alben, Künstler und
// Playlists. Die Liste liegt im Gerät und wird, genau wie die Pins (pins.js), mit dem Jellyfin-Konto abgeglichen
// (accountList.js, Route /library im Vergleichsdienst): Wer sich auf einem anderen Gerät mit demselben Konto anmeldet,
// hat dieselbe Bibliothek. Gibt es den Dienst nicht, bleibt alles auf diesem Gerät.
//
// Ein Eintrag: { type: 'album' | 'artist' | 'playlist', id, addedAt }   (addedAt: Millisekunden)
// Namen und Cover stehen nicht in der Liste, die Bibliothek holt sie frisch von Jellyfin.
//
// Regeln:
//  - Anheften fügt hinzu (Hören auf app:pins-changed); Entfernen löst auch das Anheften (removeFromLibrary).
//  - Selbst angelegte oder importierte Playlists kommen von selbst hinein (addToLibrary beim Anlegen; was der Server
//    anlegt, etwa die Spotify-Spiegelung, holt drainInbox über POST /music/library-inbox ab).
//  - Erster Start je Konto: Die Bibliothek bekommt alle eigenen Playlists (ohne die Freigaben von Freunden) und alles
//    Angeheftete, danach gilt nur noch die Liste (seedEntries).
const TYPES = ['album', 'artist', 'playlist'];
// Ordner (libraryFolders.js) stehen mit in der Liste, kommen aber nur über die Ordner-Aktionen hinein
const validEntry = (e) => e && e.id && (TYPES.includes(e.type) || (e.type === 'folder' && FOLDER_ID.test(e.id) && typeof e.name === 'string' && e.name));

// Ordner gibt es, wenn der Vergleichsdienst sie mitspeichert (folders: true in /library) oder wenn es gar keinen Dienst
// gibt (dann bleibt alles auf diesem Gerät). Ein älterer Dienst würde sie beim Abgleich verwerfen; dort fehlen die Knöpfe.
function noteFolders(answer) {
  const can = !answer?.available || answer.folders === true;
  if (libraryList.state().folders !== can) libraryList.note({ folders: can });
  folders.set(can);
}

export const libraryList = createAccountList({
  key: 'musikapp.library',
  load: async () => {
    const answer = await api('/library');
    noteFolders(answer);
    return { ...answer, list: answer?.library };
  },
  save: (items) => api('/library', { method: 'PUT', body: { items } }),
  clean: (list) => list.filter(validEntry),
  seed: seedEntries,
});
const { read, write } = libraryList;
const folders = createStore(libraryList.state().folders !== false);
export const foldersAvailable = folders.get;
export const useFoldersAvailable = () => folders.use();

export const readLibrary = read;
export const inLibrary = (list, id) => list.some((e) => e.id === id);
// Die aktuelle Liste; folgt Änderungen aus jeder Ansicht
export const useLibrary = libraryList.use;

// Fügt hinzu (neu zuoberst); gibt es den Eintrag schon, bleibt alles wie es ist. Liefert, ob etwas dazukam.
export function addToLibrary(entry, addedAt = Date.now()) {
  if (!entry?.id || !TYPES.includes(entry.type) || inLibrary(read(), entry.id)) return false;
  write([{ type: entry.type, id: entry.id, addedAt }, ...read()]);
  return true;
}

// Entfernt; Angeheftetes wird dabei gelöst (erst lösen, sonst käme es über das Anheften wieder hinein)
export function removeFromLibrary(id) {
  if (isPinned(readPins(), id)) togglePin({ id });
  if (inLibrary(read(), id)) write(read().filter((e) => e.id !== id));
}

// Für den Knopf "Zur Bibliothek hinzufügen" / "Aus Bibliothek entfernen"; liefert, ob der Eintrag jetzt drin ist
export function toggleLibrary(entry) {
  if (inLibrary(read(), entry.id)) {
    removeFromLibrary(entry.id);
    return false;
  }
  addToLibrary(entry);
  return true;
}

// ── Ordner ───────────────────────────────────────────────────
export function addFolder(name) {
  const id = newFolderId();
  const list = read();
  const next = createFolder(list, name, { id });
  if (next === list) return null;
  write(next);
  return id;
}
export function renameLibraryFolder(id, name) {
  const list = read();
  const next = renameFolder(list, id, name);
  if (next !== list) write(next);
}
export function removeLibraryFolder(id) {
  write(deleteFolder(read(), id));
}
// Playlist in einen Ordner legen (null: herausnehmen). Steht sie noch nicht in der Bibliothek, kommt sie dazu.
export function putInFolder(playlistId, folderId) {
  if (!inLibrary(read(), playlistId)) addToLibrary({ type: 'playlist', id: playlistId });
  const list = read();
  const next = moveToFolder(list, playlistId, folderId);
  if (next !== list) write(next);
}

// ── Kopplung ─────────────────────────────────────────────────
// Neu Angeheftetes kommt in die Bibliothek. Nur was gegenüber dem letzten Stand neu ist, damit ein Pin, der von einem
// anderen Gerät noch auf dem alten Stand steht, nicht Entferntes zurückbringt.
function followPins() {
  let known = new Set(readPins().map((p) => p.id));
  const changed = (e) => {
    const pins = e.detail || [];
    for (const pin of pins) {
      if (!known.has(pin.id) && TYPES.includes(pin.type)) addToLibrary(pin);
    }
    known = new Set(pins.map((p) => p.id));
  };
  window.addEventListener('app:pins-changed', changed);
  return () => window.removeEventListener('app:pins-changed', changed);
}

// Gelöschte Playlists verschwinden auch aus der Bibliothek
function followDeletes() {
  const changed = (e) => {
    if (e.detail?.deleted && e.detail.id && inLibrary(read(), e.detail.id)) write(read().filter((x) => x.id !== e.detail.id));
  };
  window.addEventListener('app:playlists-changed', changed);
  return () => window.removeEventListener('app:playlists-changed', changed);
}

// Playlists, die der Server angelegt hat (Import, Spotify-Spiegelung): abholen und aufnehmen. Erst nach dem
// Befüllen, denn das nimmt ohnehin alle eigenen Playlists auf.
const drain = serial(async () => {
  const taken = await api('/music/library-inbox', { method: 'POST' }).catch(() => null);
  for (const id of taken?.ids || []) addToLibrary({ type: 'playlist', id });
});
export const drainInbox = () => (libraryList.seeded() ? drain() : Promise.resolve());

// ── Erster Start je Konto ───────────────────────────────────
// Alle eigenen Playlists (die Freigaben von Freunden gehören nicht dazu) plus alles Angeheftete. Wirft, wenn Jellyfin
// gerade nicht antwortet; dann folgt der nächste Lauf.
async function seedEntries() {
  const [lists, shares] = await Promise.all([jf('Items', { includeItemTypes: 'Playlist', recursive: true, fields: 'DateCreated', enableImages: false }), api('/music/social/shares').catch(() => null)]);
  const foreign = new Set((shares?.incoming || []).map((share) => share.playlistId));
  const entries = (lists.Items || []).filter((list) => !foreign.has(list.Id)).map((list) => ({ type: 'playlist', id: list.Id, addedAt: Date.parse(list.DateCreated) || Date.now() }));
  const have = new Set(entries.map((e) => e.id));
  const now = Date.now();
  for (const pin of readPins()) {
    if (TYPES.includes(pin.type) && !have.has(pin.id)) {
      have.add(pin.id);
      entries.push({ type: pin.type, id: pin.id, addedAt: now });
    }
  }
  // Was der Server schon vor dem Befüllen angelegt hat, steckt in den Playlists oben
  await api('/music/library-inbox', { method: 'POST' }).catch(() => {});
  return entries;
}

// ── Abgleich mit dem Jellyfin-Konto ─────────────────────────
export const syncLibrary = () => libraryList.sync().then(drainInbox);

// Hört auf Angeheftetes und Playlists und gleicht beim Start und nach eigenen Änderungen ab (Takt und Rückkehr: pins.js)
export function startLibrary() {
  // Mehrere Ereignisse kurz hintereinander (Hinzufügen samt Nachläufern) ergeben ein Abholen
  let timer = null;
  const created = () => {
    clearTimeout(timer);
    timer = setTimeout(drainInbox, 400);
  };
  window.addEventListener('app:playlists-changed', created);
  const stops = [followPins(), followDeletes(), libraryList.start(900, syncLibrary)];
  return () => {
    window.removeEventListener('app:playlists-changed', created);
    clearTimeout(timer);
    for (const stop of stops) stop();
  };
}
