// Der eine Dialog, der gerade offen ist (ein Speicher für den Host in AddToPlaylist.jsx)
import { notice } from '../toast.js';

let current = null;
let counter = 0;
const watchers = new Set();
const emit = () => watchers.forEach((fn) => fn());
const subscribe = (fn) => {
  watchers.add(fn);
  return () => watchers.delete(fn);
};

export const getCurrent = () => current;

export function openAddToPlaylist(tracks, anchor) {
  const list = Array.isArray(tracks) ? tracks : tracks ? [tracks] : [];
  if (!list.length) {
    notice('Kein Titel ausgewählt.');
    return;
  }
  current = { tracks: list, anchor: anchor || null, key: (counter += 1) };
  emit();
}

function closeAddToPlaylist() {
  current = null;
  emit();
}

export { closeAddToPlaylist, subscribe };
