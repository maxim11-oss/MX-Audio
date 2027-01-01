// Start ohne Server: Ist Jellyfin nicht zu erreichen und liegt Musik auf dem Gerät, beginnt die App in „Heruntergeladen“.
// Den Hinweis dazu zeigt die Offline-Leiste (App.jsx). Kommt der Server zurück, lädt alles Gescheiterte von selbst nach.
import { useEffect, useRef } from 'react';
import './unterwegs.css';
import { reachability } from '../api.js';
import { offlineAvailable, usage } from '../offline.js';
import { stored } from '../player/storage.js';

// Nur der Start zählt: Fällt der Server später aus, bleibt jeder, wo er ist
const START_MS = 12000;
const HANDS = ['pointerdown', 'keydown', 'wheel'];
// Stand vom vorigen Mal, gelesen, bevor die erste Prüfung ihn überschreibt
const wasGone = stored('musikapp.reachable', null) === false;

// Was tun? Reine Entscheidung (getestet in test/unterwegs.test.js). reachable: null heißt noch nicht geprüft
export function startStep({ reachable, gone, downloads, touched, level, opened }) {
  if (touched) return 'stay';
  if (opened) return reachable === true && level === 'downloads' ? 'back' : 'stay';
  if (!downloads || level) return 'stay';
  return reachable === false || (reachable === null && gone) ? 'open' : 'stay';
}

export function useOfflineStart({ connected, stack, open }) {
  const level = useRef(null);
  level.current = stack.at(-1)?.type || null;
  useEffect(() => {
    if (!connected) return undefined;
    let touched = false;
    let opened = false;
    let over = false;
    const step = () => {
      // Nach dem Start öffnet sich nichts mehr von selbst; zurück geht es auch später noch, solange niemand etwas berührt hat
      const todo = startStep({ reachable: reachability(), gone: wasGone, downloads: offlineAvailable && !over ? usage().count : 0, touched, level: level.current, opened });
      if (todo === 'open') {
        opened = true;
        open({ type: 'downloads' });
      } else if (todo === 'back') {
        opened = false;
        over = true;
        window.history.back();
      }
    };
    const hand = () => (touched = true);
    const end = setTimeout(() => (over = true), START_MS);
    for (const name of HANDS) window.addEventListener(name, hand, { capture: true, passive: true });
    window.addEventListener('app:reachability', step);
    step();
    return () => {
      clearTimeout(end);
      for (const name of HANDS) window.removeEventListener(name, hand, true);
      window.removeEventListener('app:reachability', step);
    };
  }, [connected, open]);
  // Wieder da: Ansichten, die ohne Server gescheitert sind, laden nach, ohne dass jemand „Erneut versuchen“ drückt
  useEffect(() => {
    const back = (e) => e.detail === true && window.dispatchEvent(new Event('app:retry'));
    window.addEventListener('app:reachability', back);
    return () => window.removeEventListener('app:reachability', back);
  }, []);
}
