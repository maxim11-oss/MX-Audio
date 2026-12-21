// Hilfen von "Zu Playlist hinzufügen": Laden, Mitgliedschaft, Favoriten und das Speichern selbst
import { jf } from '../api.js';
import { cachedMembers, playlistsChanged, rememberPlaylists, setMembers } from '../playlistArt.jsx';
import { FAVORITES, applyChanges, chunks, failureText, haveFromRows, mapLimit, summarize } from '../playlistMembership.js';
import { loadFavoriteVersions } from '../offline.js';
import { versionIndex } from '../sameSong.js';
import { addToLibrary } from '../library.js';
import { notice } from '../toast.js';

export const rectOf = (anchor) => {
  try {
    const rect = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
    return rect && Number.isFinite(rect.bottom) && (rect.width || rect.height) ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height } : null;
  } catch {
    return null;
  }
};

const BIG = 5000;
// Alle Einträge einer Playlist frisch von Jellyfin (für das Speichern); bei sehr langen Playlists mit allen Titeln.
// Der frische Stand ersetzt den Zwischenspeicher gleich mit.
export const freshEntries = async (id, count) => {
  const data = await jf(`Playlists/${id}/Items`, { limit: Math.max(BIG, count || 0), enableImages: false, enableUserData: false, enableTotalRecordCount: false });
  const rows = (data.Items || []).map((item) => ({ item: item.Id, entry: item.PlaylistItemId }));
  setMembers(id, rows);
  return rows;
};

// Beim Öffnen sofort da: letzte Playlist-Liste und Favoriten-Zähler aus dem Speicher (danach im Hintergrund erneuert)
export const LIST_PARAMS = { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName', fields: 'ChildCount,DateLastMediaAdded,DateCreated' };
// Letzter Stand der Playlist-Liste und des Favoriten-Zählers (Modulspeicher, daher als Objekt zum Ändern)
export const memory = { lists: null, favCount: null };
export const sameLists = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x.Id === b[i].Id && x.Name === b[i].Name && x.ChildCount === b[i].ChildCount && x.DateLastMediaAdded === b[i].DateLastMediaAdded && Boolean(x.ImageTags?.Primary) === Boolean(b[i].ImageTags?.Primary)));

// Mitgliedschaft einer Playlist aus dem Zwischenspeicher: Map Titel-Id -> Eintragskennungen; loose = nach eigenem
// Speichern ohne Kennungen neuer Titel (Entfernen liest dann beim Speichern frisch)
export const haveOf = (members, ids) => {
  const value = haveFromRows(members.rows, ids);
  if (members.loose) value.loose = true;
  return value;
};
export const seedHave = (lists, ids) => {
  const out = new Map();
  for (const list of lists || []) {
    const hit = cachedMembers(list.Id);
    if (hit) out.set(list.Id, haveOf(hit, ids));
  }
  return out;
};

// Welche der Titel sind Favorit? Map Titel-Id -> Ids mit Herz (frisch von Jellyfin). Wie bei Spotify zählt auch eine
// andere Version desselben Songs (Single und Album, sameSong.js): Der Titel gilt dann als Favorit, und Entfernen
// nimmt das Herz von jeder dieser Versionen.
export async function favoriteState(ids) {
  const state = new Map();
  const [versions] = await Promise.all([
    loadFavoriteVersions()
      .then((data) => versionIndex(data.Items))
      .catch(() => versionIndex([])),
    mapLimit(chunks(ids, 100), 4, async (block) => {
      const data = await jf('Items', { ids: block.join(','), enableImages: false });
      for (const item of data.Items || []) state.set(item.Id, { item, own: Boolean(item.UserData?.IsFavorite) });
    }),
  ]);
  const out = new Map();
  for (const [id, { item, own }] of state) {
    const liked = [...(own ? [id] : []), ...versions.others(item)];
    if (liked.length) out.set(id, [...new Set(liked)]);
  }
  return out;
}

export const NEW_PREFIX = 'new:';
// Feste Höhen der Listenteile (passen zu add-to-playlist.css)
export const ROW_H = 60;
export const HEAD_H = 36;
export const OVERSCAN = 320;

// Das eigentliche Speichern, unabhängig vom Dialog (der ist da meist schon zu)
export async function finishSave(plan, ids, io, getPlayer, gone) {
  let results;
  try {
    results = await applyChanges(plan, ids, io, { trusted: true, limit: 4 });
  } catch (err) {
    results = plan.map(({ target }) => ({ id: target.id, name: target.name, kind: target.kind, status: 'failed', added: 0, removed: 0, error: err?.message || 'Das hat nicht geklappt.' }));
  }
  const summary = summarize(results);
  // Alle verständigen, die zeigen, was sich geändert hat: Bibliothek, Cover, Seiten, Herz
  const touched = [];
  for (const result of results) {
    const entry = plan.find((job) => job.target.id === result.id);
    if (result.kind === 'favorites') {
      // Nicht gespeicherte Titel: Herz zurücknehmen (bei Komplettausfall alle)
      const undo = result.status === 'failed' ? result.failedIds || [] : [];
      if (undo.length) getPlayer()?.markFavorite?.(undo, entry?.choice !== 'on');
      if (result.status !== 'failed' || result.changedIds?.length || undo.length) playlistsChanged({ id: FAVORITES, favorites: true });
      continue;
    }
    if (result.status === 'failed' && !result.added && !result.removed && !result.createdId) {
      // Es hat nichts geändert, trotzdem die Anzeige am Server ausrichten
      playlistsChanged({ id: result.id, name: result.name });
      continue;
    }
    const id = result.createdId || result.id;
    // Neu angelegte Playlists stehen gleich in der Bibliothek
    if (result.createdId) addToLibrary({ type: 'playlist', id: result.createdId });
    playlistsChanged({ id, name: result.name });
    if (result.added > 0) touched.push(id);
  }
  if (touched.length) rememberPlaylists(touched);
  if (summary.ok) return;
  // Erst wenn der Dialog weg ist: Der Hinweis hinge sonst in ihm und verschwände mit ihm
  await gone;
  notice(failureText(summary), 6000);
}
