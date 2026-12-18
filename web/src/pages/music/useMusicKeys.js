// Zurück-Taste des Handys, Befehle der Menüleiste und Tastenkürzel der Musikseite.
import { useEffect, useRef } from 'react';
import { AREAS } from './nav.js';

// Zurück-Taste des Handys ganz oben (native/android.js): Suche leeren, Chip zurücknehmen, dann zum Start.
// Erst wenn nichts mehr zu tun ist, geht die App in den Hintergrund.
export function useBackRoot() {
  const backRoot = useRef(() => false);
  useEffect(() => {
    const onBack = (e) => {
      if (backRoot.current()) e.preventDefault();
    };
    window.addEventListener('app:back-root', onBack);
    return () => window.removeEventListener('app:back-root', onBack);
  }, []);
  return backRoot;
}

export function useMusicKeys({ commands, root, search, depth, setSettingsOpen }) {
  // Befehle aus der Menüleiste des Programmfensters (siehe main.js)
  useEffect(() => {
    const onCommand = (e) => {
      if (!document.querySelector('dialog[open]')) commands.current[e.detail.name]?.(e.detail.arg);
    };
    window.addEventListener('app:command', onCommand);
    return () => window.removeEventListener('app:command', onCommand);
  }, []);

  // "/" springt ins Suchfeld, solange der Musikbereich zu sehen ist; Alt+Pfeil links geht eine Ebene zurück
  useEffect(() => {
    const onKey = (e) => {
      // Strg+Komma öffnet die Einstellungen, wie in den meisten Programmen
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
        return;
      }
      // Strg+1 bis Strg+7 wechseln den Bereich, Strg+F sucht, Strg+B blendet die Seitenleiste aus
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !document.querySelector('dialog[open]')) {
        const key = e.key.toLowerCase();
        const area = AREAS[Number(key) - 1];
        const name = area ? 'go' : key === 'f' ? 'search' : key === 'b' ? 'sidebar' : null;
        if (name && commands.current[name]) {
          e.preventDefault();
          commands.current[name](area?.[0]);
          return;
        }
      }
      if (e.altKey && e.key === 'ArrowLeft' && depth.current > 0 && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        window.history.back();
        return;
      }
      // Vor wie im Browser; ob es etwas gibt, weiß useBackStack (sonst bleibt alles stehen)
      if (e.altKey && e.key === 'ArrowRight' && !document.querySelector('dialog[open]') && !e.target.closest?.('input, textarea, select, [contenteditable]')) {
        e.preventDefault();
        window.history.forward();
        return;
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!root.current?.offsetParent || e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
