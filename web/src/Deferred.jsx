import { Suspense, useEffect, useState } from 'react';
import { notice } from './toast.js';

// Selten gebrauchtes Fenster, das auf ein Ereignis am window wartet (zum Beispiel "app:import-open"): Es wird erst
// nach dem Start im Leerlauf eingehängt, damit der Start nicht darauf wartet. Kommt das Ereignis früher, wird es
// sofort eingehängt und das Ereignis danach noch einmal gesendet, denn vorher hörte noch niemand zu.
// Lässt sich das Fenster nicht laden (Netz weg, Update im Hintergrund), kommt eine Meldung, und ein neuer Versuch
// über dasselbe Ereignis ist wieder möglich.
export default function Deferred({ load, events, delay = 1500, children }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (on) return undefined;
    let idle = null;
    let cancelled = false;
    const mount = () => setOn(true);
    const timer = setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(mount, { timeout: 2000 });
      else mount();
    }, delay);
    // Ein Satz Listener: wird beim Ereignis und beim Aufräumen entfernt, nach einem Ladefehler neu gesetzt
    const listen = () => events.forEach((name) => window.addEventListener(name, early, { once: true }));
    const unlisten = () => events.forEach((name) => window.removeEventListener(name, early));
    function early(e) {
      unlisten();
      // Der Zeitgeber würde nur ein zweites Mal einhängen
      clearTimeout(timer);
      if (idle !== null) window.cancelIdleCallback?.(idle);
      // Erst laden, dann einhängen: Scheitert das Laden, bleibt alles wie vorher und man kann es noch einmal versuchen
      load()
        .then(() => {
          if (cancelled) return;
          mount();
          setTimeout(() => window.dispatchEvent(new CustomEvent(e.type, { detail: e.detail })), 80);
        })
        .catch(() => {
          if (cancelled) return;
          notice('Das Fenster ließ sich nicht laden. Versuch es gleich noch einmal.', 3500);
          listen();
        });
    }
    listen();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (idle !== null) window.cancelIdleCallback?.(idle);
      unlisten();
    };
  }, [on, load, events, delay]);
  return on ? <Suspense fallback={null}>{children}</Suspense> : null;
}
