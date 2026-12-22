import { Suspense, useEffect, useRef, useState } from 'react';
import { notice } from './toast.js';

// Selten gebrauchtes Fenster, das auf ein Ereignis am window wartet (zum Beispiel "app:import-open"): Es wird erst
// nach dem Start im Leerlauf eingehängt, damit der Start nicht darauf wartet. Kommt das Ereignis früher, lädt es sofort.
// Bis das Fenster wirklich selbst zuhört, merkt sich Deferred das letzte Ereignis und sendet es dann noch einmal: Ein Tipp
// während des Ladens geht so nicht verloren.
// Lässt sich das Fenster nicht laden (Netz weg, Update im Hintergrund), kommt nach einem Tipp eine Meldung, und ein neuer
// Versuch über dasselbe Ereignis ist wieder möglich.
export default function Deferred({ load, events, delay = 1500, children }) {
  const [on, setOn] = useState(false);
  const ready = useRef(null);
  useEffect(() => {
    let idle = null;
    let cancelled = false;
    let loading = false;
    let waiting = null;
    // Erst laden, dann einhängen: Scheitert das Laden, bleibt alles wie vorher und man kann es noch einmal versuchen
    const mount = () => {
      if (loading) return;
      loading = true;
      load()
        .then(() => !cancelled && setOn(true))
        .catch(() => {
          loading = false;
          if (cancelled || !waiting) return;
          waiting = null;
          notice('Das Fenster ließ sich nicht laden. Versuch es gleich noch einmal.', 3500);
        });
    };
    const timer = setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(mount, { timeout: 2000 });
      else mount();
    }, delay);
    const early = (e) => {
      waiting = e;
      mount();
    };
    const unlisten = () => events.forEach((name) => window.removeEventListener(name, early));
    events.forEach((name) => window.addEventListener(name, early));
    // Das Fenster hört jetzt selbst zu
    ready.current = () => {
      unlisten();
      const e = waiting;
      waiting = null;
      if (e) window.dispatchEvent(new CustomEvent(e.type, { detail: e.detail }));
    };
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (idle !== null) window.cancelIdleCallback?.(idle);
      unlisten();
    };
  }, [load, events, delay]);
  if (!on) return null;
  return (
    <Suspense fallback={null}>
      {children}
      <Ready run={ready} />
    </Suspense>
  );
}

// Steht hinter dem Fenster: Sein Effekt läuft erst, wenn das Fenster geladen ist und dessen Effekte schon liefen
function Ready({ run }) {
  useEffect(() => run.current?.(), [run]);
  return null;
}
