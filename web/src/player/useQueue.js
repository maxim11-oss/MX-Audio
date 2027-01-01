// Warteschlange und Zufall: der Stand (Reihe, Stelle, Herkunft) und alles, was die Reihe ändert
import { useEffect, useRef, useState, useCallback } from 'react';
import { api, jf } from '../api.js';
import { askRelated, radioTracks } from '../recommendations.js';
import { afterLook, lookFirst, playOnTarget, queueOnTarget } from '../devices.js';
import { castWindow } from '../devicesClaim.js';
import { gentle } from '../taste.js';
import { noticeAction } from '../toast.js';
import { CAST_LIMIT, castTrack, toTrack } from './track.js';
import { prefetchHeads } from '../prefetchHeads.js';
import { appendEntries, dropUpcoming, fresh, insertEntries, moveEntry, orderWithNext, removeEntry, restoreAfter, sameTrackAgain, shuffleOff, shuffleOn, startState, withIds } from '../queueEntries.js';
import { jamInsertIndex } from '../jamSync.js';

export function useQueueState(R) {
  const { trackRef, saved, restoring } = R;
  // Reihe und Stelle in einem Zustand, damit jede Änderung beide zusammen setzt (queueEntries.js). setQueue und setIndex
  // bleiben für die übrigen Teile des Players; eine neue Reihe bekommt dabei eigene Kennungen je Eintrag (withIds).
  const [state, setShown] = useState(() => (restoring.current ? startState(saved.queue, saved.index ?? 0) : startState([], -1)));
  const { queue, index } = state;
  // Der jüngste Stand, auch vor dem nächsten Zeichnen: Zwei schnelle „Weiter“ (Medientaste, anderes Gerät) zählen sonst nur einmal
  const live = useRef(state);
  const setState = useCallback((value) => {
    const to = typeof value === 'function' ? value(live.current) : value;
    if (to === live.current) return;
    live.current = to;
    setShown(to);
  }, []);
  const setQueue = useCallback((value) => setState((s) => {
    const list = withIds(typeof value === 'function' ? value(s.queue) : value);
    return list === s.queue ? s : { queue: list, index: s.index };
  }), []);
  const setIndex = useCallback((value) => setState((s) => {
    const next = typeof value === 'function' ? value(s.index) : value;
    return next === s.index ? s : { queue: s.queue, index: next };
  }), []);
  // Woher die laufende Reihe kommt, für den Kopf des großen Players ("Aus der Playlist · Liked Songs"), die Abspielknöpfe
  // und die Bibliothek (playsFrom.js); options.from = { label, name, type, id } beim Abspielen, sonst null
  const [origin, setOrigin] = useState(() => (restoring.current && saved.origin?.label ? saved.origin : null));
  const orderRef = useRef(queue); // Reihenfolge ohne Zufall, um sie wiederherstellen zu können
  const track = queue[index] || null;
  trackRef.current = track;
  // Zählt hoch, wenn derselbe Titel als nächster Eintrag noch einmal drankommt (useTrackLoad lädt dann neu)
  const again = useRef({ entry: null, count: 0 });
  if (sameTrackAgain(again.current.entry, track, queue)) again.current.count += 1;
  again.current.entry = track;
  // Die Köpfe der nächsten drei Titel liegen beim Weiterspielen schon auf der Platte des Servers (server/headCache.js)
  useEffect(() => {
    if (index >= 0) prefetchHeads(queue.slice(index + 1, index + 4).map((t) => (t?.spotify || t?.local ? null : t?.id)));
  }, [queue, index]);
  return { queue, setQueue, index, setIndex, setState, live, origin, setOrigin, orderRef, track, again: again.current.count };
}

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function useQueueActions(R, p) {
  const { trackRef } = R;
  const { queue, index, shuffle, setShuffle, setState, setOrigin, setError, restart, orderRef } = p;
  const playTracks = useCallback(
    (tracks, startAt = 0, options = {}) => {
      if (!tracks.length) return;
      const entries = fresh(tracks);
      let list = entries;
      let at = startAt;
      if (options.shuffle) {
        setShuffle(true);
        list = shuffled(entries);
        at = 0;
      } else if (shuffle && options.shuffle !== false) {
        // Der gewählte Titel zuerst, der Rest gemischt
        list = [entries[startAt], ...shuffled(entries.filter((_, i) => i !== startAt))];
        at = 0;
      }
      const here = () => {
        orderRef.current = entries;
        setOrigin(options.from || null);
        setState({ queue: list, index: at });
        // Ist genau dieser Titel schon geladen (etwa pausiert nach dem Start), wechselt nichts – dann von vorn abspielen
        if (trackRef.current?.id === list[at].id) restart(list[at]);
      };
      // MX Connect wie bei Spotify: Läuft es auf einem anderen Gerät oder ist eins gewählt, spielt die Wahl dort; hier
      // ändert sich nichts. Weiß dieses Gerät noch nicht, was woanders läuft, sieht es erst nach.
      const remoteList = castWindow(list, at, CAST_LIMIT, castTrack);
      const start = () => {
        if (!remoteList || !playOnTarget({ ...remoteList, origin: options.from || null }, here)) here();
      };
      if (remoteList && lookFirst()) afterLook(start);
      else start();
    },
    [shuffle, restart]
  );

  const toggleShuffle = useCallback(() => {
    if (!shuffle) {
      orderRef.current = queue;
      setState((s) => shuffleOn(s, shuffled));
    } else {
      const order = orderRef.current;
      setState((s) => shuffleOff(s, order));
    }
    setShuffle(!shuffle);
  }, [queue, shuffle]);

  // Hier einreihen (auch für Befehle von einem anderen Gerät); addToQueue und playNext leiten bei einem verbundenen Gerät dorthin
  const addToQueueHere = useCallback(
    (tracks) => {
      const entries = fresh(tracks);
      orderRef.current = [...orderRef.current, ...entries];
      setState((s) => appendEntries(s, entries));
    },
    []
  );
  const addToQueue = useCallback(
    (tracks) => {
      if (!queueOnTarget('end', tracks, castTrack)) addToQueueHere(tracks);
    },
    [addToQueueHere]
  );

  const playNextHere = useCallback(
    (tracks) => {
      const entries = fresh(tracks);
      orderRef.current = orderWithNext(orderRef.current, queue[index], entries);
      setState((s) => insertEntries(s, s.index + 1, entries));
    },
    [index, queue]
  );
  const playNext = useCallback(
    (tracks) => {
      if (!queueOnTarget('next', tracks, castTrack)) playNextHere(tracks);
    },
    [playNextHere]
  );

  // Jam: Wünsche der Gäste hinter den laufenden Titel und hinter frühere Wünsche, immer hier (nicht auf ein anderes Gerät)
  const addJamTracks = useCallback(
    (tracks) => {
      if (!tracks.length) return;
      const entries = fresh(tracks);
      orderRef.current = [...orderRef.current, ...entries];
      setState((s) => insertEntries(s, jamInsertIndex(s.queue, s.index), entries));
    },
    []
  );

  // Steht dort derselbe Titel noch einmal, lädt useTrackLoad ihn neu (again)
  const jumpTo = useCallback((i) => setState((s) => (i >= 0 && i < s.queue.length && i !== s.index ? { queue: s.queue, index: i } : s)), []);

  const removeFromQueue = useCallback((i) => setState((s) => removeEntry(s, i)), []);

  // Verschiebt einen Titel der Warteschlange; der laufende bleibt, wo er ist
  const moveInQueue = useCallback((from, to) => setState((s) => moveEntry(s, from, to)), []);

  const clearUpcoming = useCallback(() => setState(dropUpcoming), []);

  // Warteschlange leeren: alle kommenden Titel weg, der laufende und die Vergangenheit bleiben (die Wiedergabe läuft
  // weiter). Mit Hinweis und "Rückgängig", das die Titel an derselben Stelle (hinter dem laufenden) zurückbringt.
  const clearQueue = useCallback(() => {
    const removed = queue.slice(index + 1);
    if (!removed.length) return;
    const current = queue[index];
    clearUpcoming();
    noticeAction('Warteschlange geleert', 'Rückgängig', () => {
      if (current) setState((s) => restoreAfter(s, current.qid, removed));
    }, 7000);
  }, [queue, index, clearUpcoming]);

  // Radio zu einem Titel, Album oder Künstler (recommendations.js). Zweimal kurz nacheinander gedrückt: Das letzte gilt.
  const lastRadio = useRef(0);
  const startRadio = useCallback(
    async (itemId) => {
      if (String(itemId).startsWith('local:')) return setError('Radio gibt es nur für Titel aus Jellyfin.');
      const own = ++lastRadio.current;
      try {
        const found = await radioTracks(itemId, jf, askRelated(api));
        const list = gentle(found, { first: found[0]?.Id === itemId ? 1 : 0, enough: 25 });
        if (own !== lastRadio.current) return;
        if (!list.length) return setError('Dazu findet Jellyfin keine passenden Titel.');
        playTracks(list.map(toTrack), 0, { shuffle: false, from: { label: 'Radio', name: list[0]?.Name || '' } });
      } catch (err) {
        if (own === lastRadio.current) setError(err.message);
      }
    },
    [playTracks]
  );
  return { playTracks, addJamTracks, toggleShuffle, addToQueueHere, addToQueue, playNextHere, playNext, jumpTo, removeFromQueue, moveInQueue, clearUpcoming, clearQueue, startRadio };
}
