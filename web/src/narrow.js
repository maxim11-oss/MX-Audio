import { useSyncExternalStore } from 'react';

// Schmaler Bildschirm (Handy). Dieselbe Grenze wie in den Stylesheets (max-width: 760px).
const NARROW = '(max-width: 760px)';

// Ein einziger matchMedia-Listener für alle Aufrufer: Fast jede Zeile und jedes Menü fragt useNarrow(), und je
// ein eigener Listener (mit Abmelden beim Entfernen) kostete beim Aufbau langer Listen spürbar Zeit.
let media = null;
let attached = false;
const listeners = new Set();
const query = () => (media ||= window.matchMedia(NARROW));
const notify = () => listeners.forEach((listener) => listener());
function subscribe(listener) {
  if (!attached) {
    attached = true;
    query().addEventListener('change', notify);
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const snapshot = () => query().matches;

export function useNarrow() {
  return useSyncExternalStore(subscribe, snapshot);
}
