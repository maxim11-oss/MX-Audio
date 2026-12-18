// Hooks zum Laden und Stückeln von Listen, gemeinsam für die Ansichten der Musikseite
import { useEffect, useRef, useState } from 'react';
import { jf, jfRemembered } from '../../api.js';
import { afterFirstScreenDelay, firstScreenReached } from '../../startGate.js';

// peek (wahlweise): liefert sofort den zuletzt gespeicherten Stand (api.js). Dann steht die Seite gleich, und der
// frische Stand ersetzt ihn, sobald er da ist; scheitert das Laden, bleibt der gespeicherte stehen.
// soft: zählt stilles Neuladen hoch (etwa nach app:playlists-changed). Die bisherigen Daten bleiben dabei stehen,
// bis die neuen da sind (kein Skelett, kein Leerzustand); ändern sich dagegen deps, beginnt die Ansicht von vorn.
// fresh im Ergebnis: Die Abfrage selbst ist durch (geklappt oder gescheitert), nicht nur der gespeicherte Stand da.
// peekSync (wahlweise): wie peek, aber ohne zu warten. Liefert er etwas, steht es schon im ersten Zeichnen (kein Skelett).
export function useLoad(loader, deps, peek, soft = 0, peekSync) {
  const seed = useRef(undefined);
  const [state, setState] = useState(() => {
    const cached = peekSync?.();
    seed.current = cached;
    return { data: cached === undefined ? null : cached, error: null };
  });
  const [attempt, setAttempt] = useState(0);
  const hard = useRef(null);
  useEffect(() => {
    let alive = true;
    let fresh = false;
    const key = JSON.stringify(deps);
    const keep = hard.current === key;
    hard.current = key;
    if (!keep) {
      // Der erste Stand kam schon beim Anlegen des Zustands (peekSync): nichts zurücksetzen
      const seeded = seed.current;
      seed.current = undefined;
      const quick = seeded !== undefined ? seeded : peekSync?.();
      if (seeded === undefined) setState({ data: quick === undefined ? null : quick, error: null });
      if (quick === undefined) {
        peek?.()
          .then((cached) => alive && !fresh && cached !== undefined && setState({ data: cached, error: null }))
          .catch(() => {});
      }
    }
    loader()
      .then((data) => {
        fresh = true;
        if (alive) setState({ data, error: null, fresh: true });
      })
      .catch((err) => {
        fresh = true;
        if (alive) setState((now) => (now.data ? { ...now, fresh: true } : { data: null, error: err.message, fresh: true }));
      });
    return () => {
      alive = false;
    };
  }, [...deps, attempt, soft]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Erneut versuchen" unter einer Fehlermeldung lädt alles neu, was gerade gescheitert ist
  const failed = Boolean(state.error);
  useEffect(() => {
    if (!failed) return undefined;
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener(RETRY, retry);
    return () => window.removeEventListener(RETRY, retry);
  }, [failed]);
  return state;
}
export const RETRY = 'app:retry';
// Zählt hoch, wenn sich Playlists geändert haben, gebündelt: mehrere Ereignisse kurz hintereinander ergeben einen
// Lauf. onEvent sieht jedes Ereignis sofort und liefert false, wenn es diese Ansicht nicht betrifft.
export function usePlaylistsVersion(onEvent, delay = 300) {
  const [version, setVersion] = useState(0);
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    let timer = 0;
    const changed = (e) => {
      if (handler.current && handler.current(e) === false) return;
      clearTimeout(timer);
      timer = setTimeout(() => setVersion((v) => v + 1), delay);
    };
    window.addEventListener('app:playlists-changed', changed);
    return () => {
      window.removeEventListener('app:playlists-changed', changed);
      clearTimeout(timer);
    };
  }, [delay]);
  return version;
}
// Zählt hoch, wenn eine Ansicht wieder in den Blick kommt (erneut geöffnet, Fenster oder App wieder vorn), damit
// sie holt, was inzwischen auf einem anderen Gerät dazukam. Den ersten Aufbau lädt die Ansicht ohnehin selbst.
export function useReturns(active) {
  const [count, setCount] = useState(0);
  const seen = useRef(false);
  useEffect(() => {
    if (!active) return undefined;
    const again = () => {
      if (document.visibilityState === 'visible') setCount((n) => n + 1);
    };
    if (seen.current) again();
    seen.current = true;
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [active]);
  return count;
}
// Eine Jellyfin-Abfrage für eine Ansicht: zuerst der gespeicherte Stand, dann der frische
// late: Steht schon ein gespeicherter Stand da, kommt der frische erst nach dem ersten Bildschirm (startGate.js). Beim
// Start belegen große Listen sonst die wenigen Verbindungen zum Server, und sogar Cover aus dem Zwischenspeicher warten.
// soft: zählt stilles Neuladen hoch (wie bei useLoad); dann steht der erste Bildschirm schon, es gibt nichts abzuwarten
export function useJf(path, params, deps = [], late = false, soft = 0) {
  const loader = late
    ? async () => {
        if (!firstScreenReached() && (await jfRemembered(path, params)) !== undefined) await afterFirstScreenDelay(150);
        return jf(path, params);
      }
    : () => jf(path, params);
  return useLoad(loader, deps, () => jfRemembered(path, params), soft);
}
// Gespeicherter Stand mehrerer Jellyfin-Abfragen, nur wenn alle da sind
export const peekAll = (queries) => Promise.all(queries.map(([path, params]) => jfRemembered(path, params))).then((parts) => (parts.every((part) => part !== undefined) ? parts : undefined));

// Lange Listen wachsen beim Scrollen stückweise, statt tausend Einträge auf einmal aufzubauen. Der erste Schwung
// ist klein: So steht eine geöffnete Seite sofort, und die Animation beim Öffnen läuft nicht in einen
// blockierten Hauptthread hinein.
const FIRST = 40;
const CHUNK = 100;
export function useChunked(items) {
  const [count, setCount] = useState(FIRST);
  const sentinel = useRef(null);
  const total = items.length;
  useEffect(() => setCount(FIRST), [total]);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || count >= total) return undefined;
    const observer = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setCount((c) => Math.min(c + CHUNK, total)),
      { rootMargin: '800px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [count, total]);
  return { shown: count >= total ? items : items.slice(0, count), more: count < total ? <div ref={sentinel} className="list-more" /> : null };
}
