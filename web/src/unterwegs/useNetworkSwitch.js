// Netzwechsel während der Wiedergabe: Aus dem WLAN ins Mobilnetz läuft keine Originaldatei weiter, und nach einem
// Funkloch geht es sofort weiter, statt auf den nächsten Versuch zu warten. Kommt auch bei gesperrtem Bildschirm an:
// Das System meldet den Wechsel (network.js), niemand muss dafür in die App schauen.
import { useEffect } from 'react';
import { checkServer } from '../offline.js';
import { NETWORK, networkKind } from './network.js';
import { convertedIn, mustConvert } from './stream.js';

// Nach dem ersten Lebenszeichen des neuen Netzes ist es oft noch nicht benutzbar
const SETTLE_MS = 700;

export function useNetworkSwitch(R, { spareDeck, emptyDeck, reload }) {
  const { audioRef, fading, trackRef, trouble, vid, srcTurn } = R;
  useEffect(() => {
    let timer = 0;
    const switched = async () => {
      const kind = networkKind();
      if (kind === 'none') return;
      const deck = audioRef.current;
      const item = trackRef.current;
      const turn = srcTurn.current;
      const t = trouble.current;
      const spare = spareDeck();
      // Im anderen Deck liegt schon der nächste Titel als Originaldatei: verwerfen, useGapless lädt ihn passend neu
      if (spare?.dataset.track && spare !== fading.current && spare.paused && (await mustConvert({ id: spare.dataset.track }, spare)) && spare !== audioRef.current) emptyDeck(spare);
      const playable = () => item && !item.spotify && !item.local && trackRef.current?.id === item.id && audioRef.current === deck && turn === srcTurn.current && !vid.current.owns && !t.pending;
      if (!playable()) return;
      const converted = convertedIn(deck);
      // Im WLAN gilt wieder das Original, aber kein laufender Titel reißt dafür ab
      if (converted && kind === 'wifi' && deck.paused && !t.wants) return reload(item.id);
      if (!converted && (await mustConvert(item, deck))) return playable() && reload(item.id);
      // Dasselbe Netz oder ein neues: Alte Verbindungen sind tot, auch wenn es noch niemand gemeldet hat
      converted?.kick();
      const server = await checkServer();
      if (!server || !playable() || !t.wants) return;
      if (t.run) t.run();
      else if (!converted && !deck.paused && deck.readyState < 3) reload(item.id, false, true);
    };
    const onNetwork = () => {
      clearTimeout(timer);
      timer = setTimeout(switched, SETTLE_MS);
    };
    window.addEventListener(NETWORK, onNetwork);
    window.addEventListener('online', onNetwork);
    window.addEventListener('app:mobile-quality', onNetwork);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(NETWORK, onNetwork);
      window.removeEventListener('online', onNetwork);
      window.removeEventListener('app:mobile-quality', onNetwork);
    };
  }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps
}
