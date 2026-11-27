import { Suspense, useEffect, useState } from 'react';

// Selten gebrauchtes Fenster, das auf ein Ereignis am window wartet (zum Beispiel "app:import-open"): Es wird erst
// nach dem Start im Leerlauf eingehängt, damit der Start nicht darauf wartet. Kommt das Ereignis früher, wird es
// sofort eingehängt und das Ereignis danach noch einmal gesendet, denn vorher hörte noch niemand zu.
export default function Deferred({ load, events, delay = 1500, children }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (on) return undefined;
    const mount = () => setOn(true);
    const timer = setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(mount, { timeout: 2000 }) : mount()), delay);
    const early = (e) => {
      mount();
      load()
        .then(() => setTimeout(() => window.dispatchEvent(new CustomEvent(e.type, { detail: e.detail })), 80))
        .catch(() => {});
    };
    events.forEach((name) => window.addEventListener(name, early, { once: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, early));
    };
  }, [on, load, events]);
  return on ? <Suspense fallback={null}>{children}</Suspense> : null;
}
