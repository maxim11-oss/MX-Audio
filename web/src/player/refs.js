// Alle Refs, die mehrere Teile des Players gemeinsam nutzen (Decks, Audiokette, Meldungen, Störung …). Sie werden
// hier genau einmal angelegt und den Hooks als ein Objekt weitergegeben.
import { useRef, useState } from 'react';
import { GAPLESS_LEAD } from '../gapless.js';
import { readSession } from './useSession.js';

export function usePlayerRefs({ volume, eq }) {
  // Zwei <audio>-Decks: Eines spielt (audioRef zeigt darauf), das andere lädt den nächsten Titel vor und
  // übernimmt am Ende des laufenden, beim Überblenden für ein paar Sekunden gleichzeitig
  const audioRef = useRef(null);
  const deckA = useRef(null);
  const deckB = useRef(null);
  const deckGains = useRef(new Map());
  // handoff: Id des Titels, den das andere Deck schon übernommen hat; fading: das Deck, das gerade ausklingt
  const handoff = useRef(null);
  const fading = useRef(null);
  const fadeTimer = useRef(null);
  const analyserRef = useRef(null);
  const contextRef = useRef(null);
  const gainRef = useRef(null);
  const filtersRef = useRef([]);
  const headroomRef = useRef(null);
  // Angleichen je Deck: Beim Überblenden klingt der alte Titel mit seinem eigenen Pegel aus, der neue kommt mit seinem
  // (ein gemeinsamer Regler risse den auslaufenden Titel auf den Pegel des neuen). Deck → Regler
  const deckLevels = useRef(new Map());
  const levelValue = useRef(1);
  // Albumwert statt Titelwert beim Hören eines ganzen Albums in Reihenfolge (level.js)
  const albumModeRef = useRef(false);
  const playStamp = useRef(0);
  const startLead = useRef(GAPLESS_LEAD);
  // Spotify-Titel spielt Spotifys eigener Player, nicht das <audio> unten. uri: der geladene Titel; loaded:
  // ob er dort schon angefordert ist; started/first: ab wann und mit welchem Titel er läuft; at/stamp: die
  // zuletzt gemeldete Stelle, von der aus die Anzeige weiterzählt
  const sp = useRef({ uri: null, loaded: false, started: false, first: null, stale: null, paused: true, wantPause: false, at: 0, stamp: 0 });
  // Musikvideo von YouTube statt der Datei (youtube.js). owns: das Video spielt gerade diesen Titel, die
  // Datei ruht; trackId/videoId: was geladen ist; at/length: Stelle und Länge im Video; paused: ob es steht
  const vid = useRef({ owns: false, trackId: null, videoId: null, at: 0, length: 0, paused: true });
  // Ob der zuletzt geladene Titel gleich spielen soll, und welche Ladung die neueste ist (heruntergeladene
  // Titel kommen einen Augenblick später, siehe Titelwechsel)
  const startWanted = useRef(false);
  const srcTurn = useRef(0);
  // Störung bei der Wiedergabe (playTrouble.js): Versuche für diesen Titel, übersprungene in Folge, was als Nächstes ansteht.
  // pending: Der Titel ist gewählt, seine heruntergeladene Kopie kommt noch; das Deck hat so lange die Quelle des alten
  const trouble = useRef({ wants: false, tries: 0, last: null, skips: 0, timer: 0, stall: 0, run: null, pending: false });
  // Die aktuelle Störungsbehandlung (useTrouble.js), auch für Teile, die vor ihr aufgerufen werden
  const troubledRef = useRef(null);
  const positionRef = useRef(0);
  const shownAt = useRef(0);
  const trackRef = useRef(null);
  const endedRef = useRef(() => {});
  // Was beim letzten Mal lief, steht nach dem Neuladen wieder bereit – pausiert an derselben Stelle
  // Nur beim ersten Render lesen (useState mit Funktion), nicht bei jedem: das Parsen der Reihe kostet bei 500 Titeln
  const [saved] = useState(readSession);
  const restoring = useRef(Boolean(saved?.queue?.length));
  const restored = useRef(null);
  // Von einem anderen Gerät hergeschickt (load): Titel, Stelle und ob er gleich spielen soll. Gilt wie die
  // Wiederherstellung, nur dass der Titel auf Wunsch gleich losspielt.
  const pendingLoad = useRef(null);
  const eqRef = useRef(eq);
  const volumeRef = useRef(volume);
  const lastVolume = useRef(volume || 0.8);
  const sleepRef = useRef(null);
  const reported = useRef(null);
  // Gehörte Zeit des gemeldeten Titels ({ id, listened }), die Id, deren Hörzeit nach einer langen Pause weiterläuft,
  // das letzte Ende, das unterwegs ist, und der Zeitgeber für „lange Pause“
  const listen = useRef(null);
  const keepListen = useRef(null);
  const pendingStop = useRef(null);
  const pauseTimer = useRef(0);
  const remote = useRef({});
  const commands = useRef({});
  return { audioRef, deckA, deckB, deckGains, handoff, fading, fadeTimer, analyserRef, contextRef, gainRef, filtersRef, headroomRef, deckLevels, levelValue, albumModeRef, playStamp, startLead, sp, vid, startWanted, srcTurn, trouble, troubledRef, positionRef, shownAt, trackRef, endedRef, saved, restoring, restored, pendingLoad, eqRef, volumeRef, lastVolume, sleepRef, reported, listen, keepListen, pendingStop, pauseTimer, remote, commands };
}
