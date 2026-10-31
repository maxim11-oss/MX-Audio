import { useEffect, useState } from 'react';

// Angeheftete Alben, Playlists und Künstler (wie bei Spotify): Sie stehen oben in der Bibliothek. Jedes
// Gerät merkt sich seine eigenen; neu Angeheftetes steht zuoberst, die Reihenfolge lässt sich ziehen.
// Ein Eintrag: { type: 'album' | 'playlist' | 'artist', id, name, imageId, sub }
const KEY = 'musikapp.pins';
const CHANGED = 'app:pins-changed';

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((e) => e && e.id && e.type) : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: list }));
}

export const isPinned = (list, id) => list.some((e) => e.id === id);
// Die Liste ohne React (für offline.js)
export const readPins = read;

export function togglePin(entry) {
  const list = read();
  if (isPinned(list, entry.id)) write(list.filter((e) => e.id !== entry.id));
  else write([{ type: entry.type, id: entry.id, name: entry.name, imageId: entry.imageId || null, sub: entry.sub || '' }, ...list]);
}

// Die aktuelle Liste; folgt Änderungen aus jeder Ansicht
export function usePins() {
  const [pins, setPins] = useState(read);
  useEffect(() => {
    const changed = (e) => setPins(e.detail);
    window.addEventListener(CHANGED, changed);
    return () => window.removeEventListener(CHANGED, changed);
  }, []);
  return pins;
}

// Favoriten und Heruntergeladen sind immer angeheftet; als Eintrag in der Liste stehen sie erst, wenn man sie
// verschoben hat (sonst ganz oben)
export const SPECIAL_PINS = ['favorites', 'downloads'];
export const isSpecialPin = (id) => SPECIAL_PINS.includes(id);

// Eigene Reihenfolge (Ziehen in der Bibliothek): ids in der gewünschten Reihenfolge
export function setPinOrder(ids) {
  const list = read();
  const byId = new Map(list.map((e) => [e.id, e]));
  const ordered = ids.map((id) => byId.get(id) || (isSpecialPin(id) ? { type: id, id } : null)).filter(Boolean);
  write([...ordered, ...list.filter((e) => !ids.includes(e.id))]);
}

// Einen Platz nach vorn (-1) oder hinten (1), wie Ziehen, aber über das Menü. Favoriten und Heruntergeladen
// zählen mit, auch wenn sie noch keinen eigenen Platz in der Liste haben.
export function movePin(id, delta) {
  const ids = read().map((e) => e.id);
  for (const special of ['downloads', 'favorites']) if (!ids.includes(special)) ids.unshift(special);
  const at = ids.indexOf(id);
  const to = at + delta;
  if (at === -1 || to < 0 || to >= ids.length) return;
  [ids[at], ids[to]] = [ids[to], ids[at]];
  setPinOrder(ids);
}
