import { api, jf, jfRemembered, jfRememberedSync, reachability } from './api.js';
import { loadPlaylist } from './offline.js';
import { readLibrary } from './library.js';
import { readPins } from './pins.js';
import { idleLater } from './saveLater.js';

// Playlists vorladen: Jellyfin braucht für eine lange Playlist ein bis zwei Sekunden. Damit sie beim Öffnen sofort
// steht, holt die App die zuletzt gespielten und angehefteten Playlists schon vorher, im Leerlauf und eine nach der
// anderen. Die Antworten gehen durch api() und landen so im Arbeitsspeicher und (im Leerlauf) im dauerhaften
// Zwischenspeicher; beim nächsten Start sind sie sofort da.
// Wichtig: Dieselben Abfragen wie in PlaylistDetail (Music.jsx), sonst trifft der Zwischenspeicher nicht.

const START_DELAY = 4000; // frühestens so lange nach dem Start
const HYDRATE_DELAY = 1500; // Gespeichertes in den Arbeitsspeicher holen (kein Netz)
const MAX_PLAYLISTS = 15;
const BREATHER = 400; // Pause zwischen zwei Playlists
const REFRESH_DELAY = 1500;

// Die Abfragen der Detailansicht: loadPlaylist (offline.js) lädt Playlists/{id}/Items mit limit 5000
const PLAYLIST_ITEMS = (id) => [`Playlists/${id}/Items`, { limit: 5000 }];
const INFO = (id) => [`Items/${id}`, { fields: 'Overview' }];
// Dieselbe Abfrage wie die Bibliothek (Music.jsx, Library): die Liste aller Playlists mit Datum des letzten Hörens
const PLAYLIST_LIST = ['Items', { includeItemTypes: 'Playlist', recursive: true, fields: 'ChildCount,DateCreated' }];

export const playlistInfo = (id) => jf(...INFO(id));
export const peekPlaylistInfo = (id) => jfRemembered(...INFO(id));
export const peekPlaylistInfoSync = (id) => jfRememberedSync(...INFO(id));
export const peekPlaylistSync = (id) => jfRememberedSync(...PLAYLIST_ITEMS(id));

// ── Wunschliste des Imports (fehlende Titel) je Playlist, damit eine geöffnete Playlist sie sofort mitbringt ──
export const NO_WANTED = [];
const wantedMemo = new Map();
const sameJson = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
export const knownWanted = (id) => wantedMemo.get(id) || NO_WANTED;
// Liefert für gleichen Inhalt immer dasselbe Array (so erkennt settlePlaylist: nichts hat sich geändert)
export function steadyWanted(id, items) {
  if (!items?.length) {
    wantedMemo.delete(id);
    return NO_WANTED;
  }
  const old = wantedMemo.get(id);
  if (old && sameJson(old, items)) return old;
  wantedMemo.delete(id);
  wantedMemo.set(id, items);
  if (wantedMemo.size > 40) wantedMemo.delete(wantedMemo.keys().next().value);
  return items;
}

// Playlists, die jemand anderes mit einem geteilt hat (nur lesen): Dort gibt es nichts nachzutragen
const readOnly = new Set();
export function noteAccess(id, answer) {
  if (answer.canEdit === false) readOnly.add(id);
  else readOnly.delete(id);
}
export const mayEdit = (id) => !readOnly.has(id);

const online = () => document.visibilityState === 'visible' && navigator.onLine !== false && reachability() !== false;

// Welche Playlists zuerst: Angeheftetes (in der Reihenfolge der Pins), dann nach zuletzt gespielt, dann zuletzt
// hinzugefügt. Nur Playlists der Bibliothek; ist die noch leer (erster Start), alle eigenen.
export async function rankedLists({ fresh }) {
  const lists = (await jfRemembered(...PLAYLIST_LIST)) || (fresh ? await jf(...PLAYLIST_LIST).catch(() => null) : null);
  const items = lists?.Items;
  if (!items?.length) return [];
  const added = new Map(readLibrary().filter((e) => e.type === 'playlist').map((e) => [e.id, e.addedAt || 0]));
  const pinned = readPins().map((e) => e.id);
  const byId = new Map(items.map((list) => [list.Id, list]));
  const wanted = (list) => (added.size ? added.has(list.Id) || pinned.includes(list.Id) : true);
  const pinnedFirst = pinned.filter((id) => byId.has(id));
  const rest = items
    .filter((list) => !pinnedFirst.includes(list.Id) && wanted(list))
    .sort((a, b) => {
      const [x, y] = [a.UserData?.LastPlayedDate || '', b.UserData?.LastPlayedDate || ''];
      return y > x ? 1 : y < x ? -1 : (added.get(b.Id) || 0) - (added.get(a.Id) || 0);
    })
    .map((list) => list.Id);
  return [...pinnedFirst, ...rest].map((id) => ({ id, name: byId.get(id).Name || '' }));
}
const candidates = async (options) => (await rankedLists(options)).slice(0, MAX_PLAYLISTS).map((list) => list.id);

// ── Warteschlange: immer nur eine Anfrage gleichzeitig ──
const queue = [];
const warmed = new Set(); // Playlists, die schon einmal vorgeladen wurden (nur dafür gibt es Auffrischen)
let working = false;
let paused = false;
let needSeed = false; // die Auswahl der Playlists steht noch aus (erst wenn die App sichtbar und online ist)

const breather = () => new Promise((resolve) => setTimeout(() => idleLater(resolve, 3000, 0), BREATHER));

async function warmOne(id) {
  try {
    await loadPlaylist(id);
    warmed.add(id);
    await playlistInfo(id).catch(() => {});
    const wanted = await api(`/import/lists/${id}`).catch(() => null);
    if (wanted) {
      noteAccess(id, wanted);
      steadyWanted(id, wanted.items || []);
    }
  } catch {
    // Wird beim Öffnen eben normal geladen
  }
}

// Läuft nicht, solange die App im Hintergrund ist oder Jellyfin fehlt; kommt sie zurück, geht es genau dort weiter
function pause() {
  if (paused) return;
  paused = true;
  const resume = () => {
    if (!online()) return;
    paused = false;
    window.removeEventListener('app:reachability', resume);
    window.removeEventListener('online', resume);
    document.removeEventListener('visibilitychange', resume);
    work();
  };
  window.addEventListener('app:reachability', resume);
  window.addEventListener('online', resume);
  document.addEventListener('visibilitychange', resume);
}

async function work() {
  if (working || paused) return;
  working = true;
  try {
    if (needSeed) {
      if (!online()) {
        pause();
        return;
      }
      needSeed = false;
      const ids = await candidates({ fresh: true }).catch(() => []);
      queue.push(...ids.filter((id) => !queue.includes(id)));
    }
    while (queue.length) {
      if (!online()) {
        pause();
        break;
      }
      await warmOne(queue.shift());
      await breather();
    }
  } finally {
    working = false;
  }
}

function enqueue(id) {
  if (!queue.includes(id)) queue.push(id);
  work();
}

let started = false;
// Einmal pro App-Start aufrufen (weitere Aufrufe tun nichts)
export function scheduleWarmPlaylists() {
  if (started || typeof window === 'undefined') return;
  started = true;
  // Zuerst (ohne Netz): Was schon gespeichert ist, in den Arbeitsspeicher holen
  setTimeout(() => {
    idleLater(async () => {
      for (const id of await candidates({ fresh: false }).catch(() => [])) {
        await jfRemembered(...PLAYLIST_ITEMS(id));
        await jfRemembered(...INFO(id));
      }
    }, 3000, 0);
  }, HYDRATE_DELAY);
  // Danach, im Leerlauf: frisch vom Server
  setTimeout(() => {
    idleLater(() => {
      needSeed = true;
      work();
    }, 5000, 0);
  }, START_DELAY);
  // Ändert sich eine vorgeladene Playlist, wird nur sie aufgefrischt (gebündelt)
  const timers = new Map();
  window.addEventListener('app:playlists-changed', (e) => {
    const id = e.detail?.id;
    if (!id || e.detail.deleted || !warmed.has(id)) return;
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        enqueue(id);
      }, REFRESH_DELAY)
    );
  });
}
