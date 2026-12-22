import { useLayoutEffect } from 'react';

// Solange der Baustein steht (und on gilt), trägt <html> diese Klasse. Für Regeln, die weit weg vom Baustein gelten: Als
// .shell:has(.bottom-nav) prüfte der Browser sie bei jeder Änderung auf der Seite neu, beim Öffnen eines Albums am Handy
// über hundert Mal.
const counts = new Map();
export function useRootClass(name, on = true) {
  useLayoutEffect(() => {
    if (!on) return undefined;
    counts.set(name, (counts.get(name) || 0) + 1);
    document.documentElement.classList.add(name);
    return () => {
      counts.set(name, counts.get(name) - 1);
      if (!counts.get(name)) document.documentElement.classList.remove(name);
    };
  }, [name, on]);
}

// Dasselbe als Baustein, wenn er nur unter einer Bedingung steht
export function RootClass({ name }) {
  useRootClass(name);
  return null;
}
