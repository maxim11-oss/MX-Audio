// Cover der Genre-Kacheln in "Alle durchsuchen". Früher fragte jede Kachel für sich Jellyfin (Abfrage, dann Bild),
// bei 700 Genres am Handy viele Runden übers Netz und nach jedem Start wieder von vorn. Jetzt: eine schlanke
// Sammelabfrage der meistgehörten Alben mit ihren Genres, daraus je Kachel das erste passende Album; das Ergebnis
// liegt in localStorage und wird höchstens alle paar Stunden im Hintergrund aufgefrischt. Nur Kacheln ohne Treffer
// fragen einzeln nach (gedrosselt, erst wenn sie sichtbar sind).

import { jf } from './api.js';
import { store, stored } from './player/storage.js';
import { pickCovers } from './genreCoverPick.js';

export const KEY = 'musikapp.genreCovers';
// So lange gilt die gemerkte Zuordnung, ohne dass im Hintergrund neu geholt wird
export const MAX_AGE = 6 * 3600 * 1000;
const BULK_LIMIT = 1500;
const PARALLEL = 3;

const map = new Map();
const listeners = new Set();
let at = 0;
let loaded = false;
let bulk = null;

function load() {
  if (loaded) return;
  loaded = true;
  const saved = stored(KEY, null);
  if (!saved?.map || typeof saved.map !== 'object') return;
  at = Number(saved.at) || 0;
  for (const [key, id] of Object.entries(saved.map)) if (typeof id === 'string' || id === null) map.set(key, id);
}

let saving = 0;
function save() {
  clearTimeout(saving);
  saving = setTimeout(() => store(KEY, { at, map: Object.fromEntries(map) }), 500);
}

const notify = () => listeners.forEach((fn) => fn());

export function coverOf(key) {
  load();
  return map.has(key) ? map.get(key) : undefined;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Sammelabfrage, falls die Zuordnung fehlt oder älter als MAX_AGE ist; alle Kacheln warten auf dieses Ergebnis
export function refresh(groups) {
  load();
  if (bulk) return bulk;
  if (map.size && Date.now() - at < MAX_AGE) return Promise.resolve();
  bulk = jf('Items', {
    includeItemTypes: 'MusicAlbum',
    recursive: true,
    imageTypes: 'Primary',
    // Erst „Genres“ bringt auch GenreItems mit; „GenreItems“ allein liefert bei Alben leere Listen (gemessen 18.12.)
    fields: 'Genres',
    enableUserData: false,
    enableImages: false,
    sortBy: 'PlayCount,SortName',
    sortOrder: 'Descending',
    limit: BULK_LIMIT,
  })
    .then((data) => {
      const found = pickCovers(data.Items, groups);
      // Neu Gefundenes ersetzt; frühere Treffer bleiben, Lücken (null) werden beim Sichtbarwerden neu versucht
      for (const [key, id] of found) map.set(key, id);
      for (const [key, id] of [...map]) if (id === null) map.delete(key);
      at = Date.now();
      save();
      notify();
    })
    .catch(() => {})
    .finally(() => {
      bulk = null;
    });
  return bulk;
}

// Einzelabfrage für Kacheln ohne Treffer, höchstens PARALLEL gleichzeitig
let running = 0;
const queue = [];
function pump() {
  while (running < PARALLEL && queue.length) {
    const { group, done } = queue.shift();
    running++;
    jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, genreIds: group.ids.join(','), imageTypes: 'Primary', sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: 1, enableUserData: false, enableImages: false })
      .then((data) => {
        map.set(group.key, data.Items[0]?.Id || null);
        save();
        notify();
      })
      .catch(() => {})
      .finally(() => {
        running--;
        done();
        pump();
      });
  }
}
// Farbe der Kachel je Cover, damit sie beim nächsten Öffnen gleich steht: { AlbumId: 'hsl(…)' }
const TINTS = 'musikapp.genreTints';
let tints = null;
let savingTints = 0;
function loadTints() {
  if (tints) return tints;
  tints = new Map(Object.entries(stored(TINTS, null) || {}).filter(([, color]) => typeof color === 'string'));
  return tints;
}
export const tintOf = (id) => (id ? loadTints().get(id) || null : null);
export function keepTint(id, color) {
  if (!id || loadTints().get(id) === color) return;
  tints.set(id, color);
  clearTimeout(savingTints);
  savingTints = setTimeout(() => {
    // Nur Cover, die gerade eine Kachel schmücken: Sonst wüchse der Merkzettel mit jeder neuen Zuordnung
    const used = new Set(map.values());
    store(TINTS, Object.fromEntries([...tints].filter(([key]) => used.has(key))));
  }, 500);
}

export const fetchOne = (group) => new Promise((done) => (queue.push({ group, done }), pump()));
