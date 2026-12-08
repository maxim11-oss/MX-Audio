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
    const mount = () => setOn(true);
    const timer = setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(mount, { timeout: 2000 });
      else mount();
    }, delay);
    const early = (e) => {
      // Erst laden, dann einhängen: Scheitert das Laden, bleibt alles wie vorher und man kann es noch einmal versuchen
      load()
        .then(() => {
          mount();
          setTimeout(() => window.dispatchEvent(new CustomEvent(e.type, { detail: e.detail })), 80);
        })
        .catch(() => {
          notice('Das Fenster ließ sich nicht laden. Versuch es gleich noch einmal.', 3500);
          events.forEach((name) => window.addEventListener(name, early, { once: true }));
        });
    };
    events.forEach((name) => window.addEventListener(name, early, { once: true }));
    return () => {
      clearTimeout(timer);
      if (idle !== null) window.cancelIdleCallback?.(idle);
      events.forEach((name) => window.removeEventListener(name, early));
    };
  }, [on, load, events, delay]);
  return on ? <Suspense fallback={null}>{children}</Suspense> : null;
}
