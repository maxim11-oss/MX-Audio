import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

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

// Was die Seite zeigt: die Zahlen vom Dienst (server, null solange sie fehlen) und für Titel, die gerade gehört
// wurden, die Untergrenze aus der App (floor: Id → Zahl, die mindestens dastehen muss).
// Liefert { shown, floor }: shown die angezeigten Zahlen, floor die Untergrenzen, die noch gebraucht werden.
export function mergePlays(server, floor) {
  // Ohne Zahlen vom Dienst bleibt die Spalte leer: Eine Untergrenze von 1 wäre vor der ersten Antwort meist falsch
  if (!server) return { shown: null, floor };
  const shown = { ...server };
  const kept = {};
  for (const [id, least] of Object.entries(floor)) {
    // Das Größere gewinnt, damit die Zahl nie zurückspringt; hat der Dienst aufgeholt, wird die Untergrenze nicht mehr gebraucht
    shown[id] = Math.max(server[id] ?? 0, least);
    if ((server[id] ?? 0) < least) kept[id] = least;
  }
  return { shown, floor: kept };
}

// ids: Titel-Ids der Seite, durch Komma getrennt ('' = keine Spalte)
export function useHeardPlays(ids) {
  const [server, setServer] = useState(null);
  const [floor, setFloor] = useState({});
  const latest = useRef({ ids, server, floor });
  latest.current = { ids, server, floor };

  // Neue Seite oder andere Titel: von vorn
  useEffect(() => {
    let alive = true;
    setServer(null);
    setFloor({});
    if (ids) api(`/music/plays?ids=${ids}`).then((data) => alive && setServer(data), () => {});
    return () => {
      alive = false;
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
      timer = setTimeout(() => {
        api(`/music/plays?ids=${ids}&fresh=1`).then((data) => alive && setServer(data), () => {});
      }, CONFIRM_MS);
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
