// Stelle und Dauer des laufenden Titels als kleiner Speicher neben React. set() nimmt nur, was sich ändert, und meldet
// sich nur bei einer echten Änderung; get() liefert zwischen zwei Änderungen dasselbe Objekt (useSyncExternalStore).
export function createProgress(start = {}) {
  let now = { position: 0, duration: 0, ...start };
  const listeners = new Set();
  return {
    get: () => now,
    set(part) {
      const next = { ...now, ...part };
      if (Object.is(next.position, now.position) && Object.is(next.duration, now.duration)) return;
      now = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
