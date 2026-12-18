import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { afterFirstScreenDelay } from './startGate.js';
import { keepPlays, mergePlays } from './playsMerge.js';

export { keepPlays, mergePlays };

// Spalte „Wiedergaben“ auf Album- und Playlistseiten (Maxim 7.12.: „mach dass die zahl nach jedem titel sofort steigt“).
// Die Zahlen zählt der Vergleichsdienst (social/stats.js, plays). Meldet der Player einen Titel als zu Ende gehört
// (player.jsx, report), sagt er das hier an. Steht der Titel auf der offenen Seite, steigt seine Zahl sofort um eins,
// und kurz danach fragt die Seite still am Gemerkten des Dienstes vorbei nach (fresh=1). Die Hör-Regel ist in App und
// Dienst dieselbe (heard.js, HEARD_SHARE), die vorgezogene Eins stimmt also mit dem, was der Dienst danach zählt.

const HEARD = 'app:heard';
// Jellyfin schreibt die Wiedergabe beim Ende in die Datenbank von Playback Reporting; so lange wartet die Seite
const CONFIRM_MS = 2500;

export function announceHeard(id) {
  window.dispatchEvent(new CustomEvent(HEARD, { detail: { id } }));
}

// Zählt hoch, wenn ein Titel als gehört gemeldet wurde (Jellyfin hat dann seinen Verlauf geschrieben): Listen wie
// „Zuletzt gehört“ holen sich still den neuen Stand. Mehrere Titel kurz hintereinander ergeben einen Lauf.
export function useHeardVersion(delay = 800) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let timer = 0;
    const onHeard = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setVersion((v) => v + 1), delay);
    };
    window.addEventListener(HEARD, onHeard);
    return () => {
      window.removeEventListener(HEARD, onHeard);
      clearTimeout(timer);
    };
  }, [delay]);
  return version;
}



// Wartezeiten für weitere Versuche, wenn beim Öffnen keine Zahlen kommen (Dienst kurz nicht erreichbar oder zu langsam)
export const RETRY_MS = [1500, 4000, 10000, 30000];

// ids: Titel-Ids der Seite, durch Komma getrennt ('' = keine Spalte)
export function useHeardPlays(ids) {
  const [server, setServer] = useState(null);
  const [floor, setFloor] = useState({});
  const latest = useRef({ ids, server, floor });
  latest.current = { ids, server, floor };

  // Neue Seite oder andere Titel: von vorn. Bleiben die Zahlen aus, noch ein paar Mal nachfragen, dazu sobald das
  // Netz zurück ist oder das Fenster wieder in den Vordergrund kommt.
  useEffect(() => {
    let alive = true;
    let timer = 0;
    let tries = 0;
    let got = false;
    setServer(null);
    setFloor({});
    if (!ids) return undefined;
    const load = () => {
      clearTimeout(timer);
      api(`/music/plays?ids=${ids}`).then(
        (data) => {
          if (!alive) return;
          if (keepPlays(null, data, ids)) {
            got = true;
            setServer((old) => keepPlays(old, data, ids));
          } else again();
        },
        () => alive && again()
      );
    };
    const again = () => {
      if (got || tries >= RETRY_MS.length) return;
      timer = setTimeout(load, RETRY_MS[tries++]);
    };
    const wake = () => {
      if (!got && alive && document.visibilityState !== 'hidden') {
        tries = 0;
        load();
      }
    };
    // Die Zahlen kommen nach dem ersten Bildschirm (startGate.js): Sie stehen als Spalte neben der Liste
    afterFirstScreenDelay(300).then(() => alive && load());
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [ids]);

  useEffect(() => {
    if (!ids) return undefined;
    let timer = 0;
    let alive = true;
    const onHeard = (event) => {
      const id = event.detail?.id;
      const now = latest.current;
      if (!id || !now.ids.split(',').includes(id)) return;
      // Sofort eins mehr als das, was gerade dasteht
      const before = mergePlays(now.server, now.floor).shown?.[id] ?? 0;
      setFloor((old) => ({ ...old, [id]: before + 1 }));
      // Mehrere Titel kurz hintereinander (Vorspulen): eine Nachfrage
      clearTimeout(timer);
      // Kommt dabei nichts, bleiben die bisherigen Zahlen samt Untergrenze stehen und es gibt einen zweiten Versuch
      const ask = (left) =>
        api(`/music/plays?ids=${ids}&fresh=1`).then(
          (data) => {
            if (!alive) return;
            if (keepPlays(null, data, ids)) setServer((old) => keepPlays(old, data, ids));
            else if (left) timer = setTimeout(() => ask(left - 1), 5000);
          },
          () => alive && left && (timer = setTimeout(() => ask(left - 1), 5000))
        );
      timer = setTimeout(() => ask(1), CONFIRM_MS);
    };
    window.addEventListener(HEARD, onHeard);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener(HEARD, onHeard);
    };
  }, [ids]);

  const merged = mergePlays(server, floor);
  // Nicht mehr gebrauchte Untergrenzen fallen weg, sobald der Dienst sie eingeholt hat. Verglichen wird die Zahl der
  // Einträge, nicht das Objekt: mergePlays darf jedes Mal ein neues liefern, ohne dass die Seite endlos neu zeichnet.
  const kept = merged.floor;
  useEffect(() => {
    if (Object.keys(kept).length !== Object.keys(floor).length) setFloor(kept);
  }, [kept, floor]);
  return merged.shown;
}
