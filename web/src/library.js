import { useSyncExternalStore } from 'react';
import { api, jf } from './api.js';
import { isPinned, readPins, togglePin } from './pins.js';
import { afterFirstScreenIn } from './startGate.js';
import { createFolder, deleteFolder, FOLDER_ID, moveToFolder, newFolderId, renameFolder } from './libraryFolders.js';

// Die Bibliothek (wie bei Spotify): Sie enthält nur, was man selbst hinzugefügt hat, also Alben, Künstler und
// Playlists. Die Liste liegt im Gerät und wird, genau wie die Pins (pins.js), mit dem Jellyfin-Konto abgeglichen
// (syncLibrary, Route /library im Vergleichsdienst): Wer sich auf einem anderen Gerät mit demselben Konto anmeldet,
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
const KEY = 'musikapp.library';
const SYNC = 'musikapp.library.sync'; // { user, at, dirty }: Konto, Stand des Servers, noch nicht hochgeladene Änderung
const SEEDED = 'musikapp.library.seeded'; // '1', sobald die Liste für dieses Konto gefüllt wurde (Migration erledigt)
const LOCAL_CHANGE = 'app:library-local-change';
const TYPES = ['album', 'artist', 'playlist'];
// Ordner (libraryFolders.js) stehen mit in der Liste, kommen aber nur über die Ordner-Aktionen hinein
const validEntry = (e) => e && e.id && (TYPES.includes(e.type) || (e.type === 'folder' && FOLDER_ID.test(e.id) && typeof e.name === 'string' && e.name));

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(validEntry) : [];
  } catch {
    return [];
  }
}

let cache = read();
const listeners = new Set();

function store(list) {
  cache = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
  listeners.forEach((listener) => listener());
}

function readSync() {
  try {
    const state = JSON.parse(localStorage.getItem(SYNC) || '{}');
    return state && typeof state === 'object' ? state : {};
  } catch {
    return {};
  }
}

// Stand des Servers, den dieses Gerät zuletzt übernommen hat (für den Live-Abgleich in pins.js)
export const librarySyncAt = () => Number(readSync().at) || 0;

function writeSync(state) {
  try {
    // Ob der Dienst Ordner kann, bleibt stehen, bis der nächste Abgleich es neu feststellt
    localStorage.setItem(SYNC, JSON.stringify({ folders: readSync().folders, ...state }));
  } catch {
    // Dann gleicht der nächste Start eben noch einmal ab
  }
}

const seeded = () => {
  try {
    return localStorage.getItem(SEEDED) === '1';
  } catch {
    return false;
  }
};
const markSeeded = () => {
  try {
    localStorage.setItem(SEEDED, '1');
  } catch {
    // Dann füllt der nächste Start die Liste noch einmal (Vereinigung, es geht nichts verloren)
  }
};

// Eine Änderung des Nutzers: merken, dass sie noch zum Konto muss
function write(list) {
  store(list);
  writeSync({ ...readSync(), dirty: true });
  window.dispatchEvent(new Event(LOCAL_CHANGE));
}

export const readLibrary = () => cache;
export const inLibrary = (list, id) => list.some((e) => e.id === id);

// Die aktuelle Liste; folgt Änderungen aus jeder Ansicht
export function useLibrary() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => cache
  );
}

// Fügt hinzu (neu zuoberst); gibt es den Eintrag schon, bleibt alles wie es ist. Liefert, ob etwas dazukam.
export function addToLibrary(entry, addedAt = Date.now()) {
  if (!entry?.id || !TYPES.includes(entry.type) || inLibrary(cache, entry.id)) return false;
  write([{ type: entry.type, id: entry.id, addedAt }, ...cache]);
  return true;
}

// Entfernt; Angeheftetes wird dabei gelöst (erst lösen, sonst käme es über das Anheften wieder hinein)
export function removeFromLibrary(id) {
  if (isPinned(readPins(), id)) togglePin({ id });
  if (inLibrary(cache, id)) write(cache.filter((e) => e.id !== id));
}

// Für den Knopf "Zur Bibliothek hinzufügen" / "Aus Bibliothek entfernen"; liefert, ob der Eintrag jetzt drin ist
export function toggleLibrary(entry) {
  if (inLibrary(cache, entry.id)) {
    removeFromLibrary(entry.id);
    return false;
  }
  addToLibrary(entry);
  return true;
}

// ── Ordner ───────────────────────────────────────────────────
// Ordner gibt es, wenn der Vergleichsdienst sie mitspeichert (folders: true in /library) oder wenn es gar keinen Dienst
// gibt (dann bleibt alles auf diesem Gerät). Ein älterer Dienst würde sie beim Abgleich verwerfen; dort fehlen die Knöpfe.
export const foldersAvailable = () => readSync().folders !== false;
const FOLDERS_CHANGED = 'app:library-folders';
export function useFoldersAvailable() {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener(FOLDERS_CHANGED, listener);
      return () => window.removeEventListener(FOLDERS_CHANGED, listener);
    },
    foldersAvailable
  );
}
export function addFolder(name) {
  const id = newFolderId();
  const next = createFolder(cache, name, { id });
  if (next === cache) return null;
  write(next);
  return id;
}
export function renameLibraryFolder(id, name) {
  const next = renameFolder(cache, id, name);
  if (next !== cache) write(next);
}
export function removeLibraryFolder(id) {
  write(deleteFolder(cache, id));
}
// Playlist in einen Ordner legen (null: herausnehmen). Steht sie noch nicht in der Bibliothek, kommt sie dazu.
export function putInFolder(playlistId, folderId) {
  if (!inLibrary(cache, playlistId)) addToLibrary({ type: 'playlist', id: playlistId });
  const next = moveToFolder(cache, playlistId, folderId);
  if (next !== cache) write(next);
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
    if (e.detail?.deleted && e.detail.id && inLibrary(cache, e.detail.id)) write(cache.filter((x) => x.id !== e.detail.id));
  };
  window.addEventListener('app:playlists-changed', changed);
  return () => window.removeEventListener('app:playlists-changed', changed);
}

// Playlists, die der Server angelegt hat (Import, Spotify-Spiegelung): abholen und aufnehmen. Erst nach dem
// Befüllen, denn das nimmt ohnehin alle eigenen Playlists auf.
// Läuft schon ein Abholen, startet kein zweites daneben; kommt währenddessen ein Aufruf, folgt genau ein weiterer Lauf.
let draining = null;
let drainAgain = false;
function drainInbox() {
  if (!seeded()) return Promise.resolve();
  if (draining) {
    drainAgain = true;
    return draining;
  }
  draining = (async () => {
    do {
      drainAgain = false;
      const taken = await api('/music/library-inbox', { method: 'POST' }).catch(() => null);
      for (const id of taken?.ids || []) addToLibrary({ type: 'playlist', id });
    } while (drainAgain);
  })().finally(() => {
    draining = null;
  });
  return draining;
}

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
// Der Vergleichsdienst am Server hält je Konto eine Liste samt Zeitstempel (Serverzeit). Wie bei den Pins gilt, wer
// zuletzt etwas ändert: Eine Änderung von diesem Gerät, die noch nicht oben ist (dirty), ersetzt die Liste am Server
// als Ganzes. Deshalb setzt sich auch eine Löschung durch. Vereinigt wird nur beim allerersten Abgleich eines Geräts,
// damit dort nichts verloren geht; danach nie mehr.

const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Die Liste des Servers, danach die Einträge, die nur dieses Gerät kennt
export function mergeLibrary(remote, local) {
  const known = new Set(remote.map((e) => e.id));
  return [...remote, ...local.filter((e) => !known.has(e.id))];
}

let syncing = null;
let again = false;

async function push(list, user) {
  const sent = await api('/library', { method: 'PUT', body: { items: list } });
  if (!sent?.available) return false;
  // Hat sich die Liste währenddessen weiter geändert, bleibt die Änderung offen und der nächste Lauf holt sie nach
  const unchanged = sameList(read(), list);
  writeSync({ user: sent.user || user, at: sent.updatedAt, dirty: !unchanged });
  if (!unchanged) again = true;
  return true;
}

async function runSync() {
  const remote = await api('/library');

  // Kann der Dienst Ordner speichern? Ohne Dienst gelten sie nur auf diesem Gerät, also ja.
  const folders = !remote?.available || remote.folders === true;
  if (readSync().folders !== folders) {
    writeSync({ ...readSync(), folders });
    window.dispatchEvent(new Event(FOLDERS_CHANGED));
  }

  // Ohne Dienst bleibt die Bibliothek auf diesem Gerät; die erste Füllung gibt es trotzdem
  if (!remote?.available) {
    if (!seeded()) {
      const seed = await seedEntries();
      store(mergeLibrary(read(), seed));
      markSeeded();
    }
    return;
  }

  let state = readSync();
  const local = read();

  // Anderes Konto als zuletzt auf diesem Gerät: Die Liste von dort gehört nicht hierher
  if (state.user && state.user !== remote.user) {
    if (remote.library) {
      writeSync({ user: remote.user, at: remote.updatedAt, dirty: false });
      markSeeded();
      store(remote.library);
      return;
    }
    // Das neue Konto hat noch keine Bibliothek: Erstfüllung für dieses Konto
    const seed = await seedEntries();
    store(seed);
    markSeeded();
    await push(seed, remote.user);
    return;
  }

  // Erster Abgleich auf diesem Gerät: Server und Gerät zusammenführen
  if (!state.user) {
    let mine = local;
    if (!remote.library && !seeded()) mine = mergeLibrary(local, await seedEntries());
    markSeeded();
    const merged = remote.library ? mergeLibrary(remote.library, mine) : mine;
    if (!sameList(merged, local)) store(merged);
    if (remote.library === null && merged.length === 0) return writeSync({ user: remote.user, at: remote.updatedAt, dirty: false });
    if (remote.library && sameList(merged, remote.library)) return writeSync({ user: remote.user, at: remote.updatedAt, dirty: false });
    await push(merged, remote.user);
    return;
  }

  // Eine Änderung von diesem Gerät, die noch fehlt, oder ein Server ohne Liste: hochladen
  if (state.dirty || (remote.library === null && local.length > 0)) {
    await push(local, remote.user);
    return;
  }
  // Sonst die neuere Liste vom Server übernehmen
  if (remote.library && remote.updatedAt > (state.at || 0)) {
    writeSync({ user: remote.user, at: remote.updatedAt, dirty: false });
    if (!sameList(remote.library, local)) store(remote.library);
  }
}

// Gleicht ab; läuft schon einer, folgt genau ein weiterer danach. Fehler (kein Netz, Dienst weg) bleiben still,
// der nächste Lauf versucht es wieder.
export function syncLibrary() {
  if (syncing) {
    again = true;
    return syncing;
  }
  syncing = runSync()
    .then(drainInbox)
    .catch(() => {})
    .finally(() => {
      syncing = null;
      if (again) {
        again = false;
        setTimeout(syncLibrary, 500);
      }
    });
  return syncing;
}

// Beim Start, beim Zurückkehren zur App, alle zwei Minuten und kurz nach jeder eigenen Änderung
export function startLibrarySync() {
  let timer = null;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(syncLibrary, 800);
  };
  const visible = () => {
    if (document.visibilityState === 'visible') syncLibrary();
  };
  // Mehrere Ereignisse kurz hintereinander (Hinzufügen samt Nachläufern) ergeben ein Abholen
  let drainTimer = null;
  const created = () => {
    clearTimeout(drainTimer);
    drainTimer = setTimeout(() => drainInbox().catch(() => {}), 400);
  };
  const stopPins = followPins();
  const stopDeletes = followDeletes();
  const stopFirst = afterFirstScreenIn(900, syncLibrary);
  const every = setInterval(visible, 2 * 60 * 1000);
  window.addEventListener(LOCAL_CHANGE, soon);
  window.addEventListener('app:playlists-changed', created);
  window.addEventListener('focus', visible);
  document.addEventListener('visibilitychange', visible);
  return () => {
    stopPins();
    stopDeletes();
    stopFirst();
    clearTimeout(timer);
    clearTimeout(drainTimer);
    clearInterval(every);
    window.removeEventListener(LOCAL_CHANGE, soon);
    window.removeEventListener('app:playlists-changed', created);
    window.removeEventListener('focus', visible);
    document.removeEventListener('visibilitychange', visible);
  };
}
