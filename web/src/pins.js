import { useEffect, useState } from 'react';

// Angeheftete Alben und Playlists (wie bei Spotify): Sie stehen oben in der Bibliothek auf dem Handy. Jedes
// Gerät merkt sich seine eigenen; der zuletzt angeheftete Eintrag steht zuoberst.
// Ein Eintrag: { type: 'album' | 'playlist', id, name, imageId, sub }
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
