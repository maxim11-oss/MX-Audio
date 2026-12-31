import { useSyncExternalStore } from 'react';

// Ein Stand außerhalb von React, dem Ansichten folgen. set meldet nur einen anderen Wert; wer ein Objekt hält, gibt deshalb
// immer ein neues hinein. use(select) zeichnet nur neu, wenn sich der ausgewählte Teil ändert.
export function createStore(value) {
  const listeners = new Set();
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe,
    use: (select = (all) => all) => useSyncExternalStore(subscribe, () => select(value)),
  };
}
