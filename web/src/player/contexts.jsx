// Die Kontexte des Players (usePlayer, usePlayerValue, usePlayerActions, useProgress) und der Spiegel für MX Connect
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createProgress } from './progress.js';

const PlayerContext = createContext(null);
const ProgressContext = createContext(createProgress());
export const usePlayer = () => useContext(PlayerContext);

// usePlayer() zeichnet eine Ansicht bei jeder Änderung am Player neu (Titel, Pause, Lautstärke, Warteschlange …).
// Für Listen und Seiten ist das zu teuer. Sie holen sich deshalb nur ihren Ausschnitt:
//   const albumId = usePlayerValue((p) => p.track?.albumId);
// Die Ansicht zeichnet erst neu, wenn sich genau dieser Wert ändert. Die Auswahl muss einen einfachen Wert oder
// ein Objekt liefern, das zwischen zwei Aufrufen dasselbe bleibt (kein neu gebautes Objekt).
const StoreContext = createContext(null);
export function usePlayerValue(select) {
  const hub = useContext(StoreContext);
  return useSyncExternalStore(hub.subscribe, () => select(hub.value));
}
// Die Funktionen des Players (abspielen, einreihen, Favorit …) als ein Objekt, das sich nie ändert: Wer nur
// etwas auslöst, zeichnet bei Änderungen am Player gar nicht neu.
const ActionsContext = createContext(null);
export const usePlayerActions = () => useContext(ActionsContext);
const ACTIONS = [
  'setEq', 'setVolume', 'setRepeat', 'toggle', 'next', 'previous', 'seek', 'playTracks', 'addJamTracks', 'playNext', 'addToQueue', 'jumpTo', 'removeFromQueue',
  'moveInQueue', 'clearUpcoming', 'clearQueue', 'toggleShuffle', 'startRadio', 'toggleFavorite', 'markFavorite', 'sleepIn', 'toggleMute', 'setVideoMode', 'setNormalize', 'setCrossfade',
];
// Position und Dauer ändern sich mehrmals pro Sekunde – nur wer sie anzeigt, liest sie hier. Sie stehen in einem Speicher
// neben React (progress.js): Der Takt zeichnet so nur die Anzeigen neu, nicht den PlayerProvider mit allen Hooks.
export function useProgress() {
  const store = useContext(ProgressContext);
  return useSyncExternalStore(store.subscribe, store.get);
}
// Nur ein Ausschnitt, etwa die laufende Songtextzeile: zeichnet erst neu, wenn sich dieser Wert ändert (einfacher Wert)
export function useProgressValue(select) {
  const store = useContext(ProgressContext);
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}
// Der Speicher selbst, für Anzeigen, die direkt ins Element schreiben
export const useProgressStore = () => useContext(ProgressContext);

// Speicher für usePlayerValue: hält den aktuellen Stand und sagt den Abonnenten Bescheid, sobald er sich ändert.
// Dazu die Funktionen als ein Objekt, das sich nie ändert: Jede ruft die jeweils aktuelle Fassung auf.
export function useHub(value) {
  const hub = useRef(null);
  if (!hub.current) {
    const listeners = new Set();
    hub.current = {
      value: null,
      listeners,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  }
  hub.current.value = value;
  useLayoutEffect(() => {
    hub.current.listeners.forEach((listener) => listener());
  }, [value]);
  const actions = useMemo(() => Object.fromEntries(ACTIONS.map((name) => [name, (...args) => hub.current.value[name](...args)])), []);
  return [hub.current, actions];
}

export function PlayerContexts({ value, progress, hub, actions, children }) {
  return (
    <PlayerContext.Provider value={value}>
      <StoreContext.Provider value={hub}>
        <ActionsContext.Provider value={actions}>
          <ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider>
        </ActionsContext.Provider>
      </StoreContext.Provider>
    </PlayerContext.Provider>
  );
}

// MX Connect: Dieselbe Oberfläche zeigt ein anderes Gerät. mirror: was dort anders ist als hier (gemerktes Objekt)
// Die Stelle im Titel kommt von MirrorProgress darin, damit die laufende Uhr nur trifft, wer sie anzeigt.
export function PlayerMirror({ mirror, children }) {
  const real = useContext(PlayerContext);
  // Dasselbe Objekt, solange sich hier und dort nichts ändert: Sonst zeichnete jeder Takt der Uhr alles neu
  const value = useMemo(() => ({ ...real, ...mirror }), [real, mirror]);
  const [hub, actions] = useHub(value);
  return (
    <PlayerContext.Provider value={value}>
      <StoreContext.Provider value={hub}>
        <ActionsContext.Provider value={actions}>{children}</ActionsContext.Provider>
      </StoreContext.Provider>
    </PlayerContext.Provider>
  );
}
export function MirrorProgress({ position, duration, children }) {
  const [store] = useState(() => createProgress({ position, duration }));
  useLayoutEffect(() => store.set({ position, duration }), [store, position, duration]);
  return <ProgressContext.Provider value={store}>{children}</ProgressContext.Provider>;
}

export const REPEAT_NEXT = { off: 'all', all: 'one', one: 'off' };
export const REPEAT_LABEL = { off: 'Wiederholen: aus', all: 'Wiederholen: alle', one: 'Wiederholen: dieser Titel' };