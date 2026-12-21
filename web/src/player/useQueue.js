// Warteschlange und Zufall: der Stand (Reihe, Stelle, Herkunft) und alles, was die Reihe ändert
import { useEffect, useRef, useState, useCallback } from 'react';
import { jf } from '../api.js';
import { afterLook, lookFirst, playOnTarget, queueOnTarget } from '../devices.js';
import { castWindow } from '../devicesClaim.js';
import { noticeAction } from '../toast.js';
import { CAST_LIMIT, castTrack, toTrack } from './track.js';
import { prefetchHeads } from '../prefetchHeads.js';
import { orderWithNext } from '../queueOrder.js';
import { jamInsertIndex } from '../jamSync.js';

export function useQueueState(R) {
  const { trackRef, saved, restoring } = R;
  const [queue, setQueue] = useState(() => (restoring.current ? saved.queue : []));
  const [index, setIndex] = useState(() => (restoring.current ? Math.min(saved.index ?? 0, saved.queue.length - 1) : -1));
  // Woher die laufende Reihe kommt, für den Kopf des großen Players ("Aus der Playlist · Liked Songs"), die Abspielknöpfe
  // und die Bibliothek (playsFrom.js); options.from = { label, name, type, id } beim Abspielen, sonst null
  const [origin, setOrigin] = useState(() => (restoring.current && saved.origin?.label ? saved.origin : null));
  const orderRef = useRef(queue); // Reihenfolge ohne Zufall, um sie wiederherstellen zu können
  const track = queue[index] || null;
  trackRef.current = track;
  // Die Köpfe der nächsten drei Titel liegen beim Weiterspielen schon auf der Platte des Servers (server/headCache.js)
  useEffect(() => {
    if (index >= 0) prefetchHeads(queue.slice(index + 1, index + 4).map((t) => (t?.spotify || t?.local ? null : t?.id)));
  }, [queue, index]);
  return { queue, setQueue, index, setIndex, origin, setOrigin, orderRef, track };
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
  const { queue, index, shuffle, setShuffle, setQueue, setIndex, setOrigin, setError, restart, orderRef } = p;
  const playTracks = useCallback(
    (tracks, startAt = 0, options = {}) => {
      if (!tracks.length) return;
      let list = tracks;
      let at = startAt;
      if (options.shuffle) {
        setShuffle(true);
        list = shuffled(tracks);
        at = 0;
      } else if (shuffle && options.shuffle !== false) {
        // Der gewählte Titel zuerst, der Rest gemischt
        list = [tracks[startAt], ...shuffled(tracks.filter((_, i) => i !== startAt))];
        at = 0;
      }
      const here = () => {
        orderRef.current = tracks;
        setOrigin(options.from || null);
        setQueue(list);
        setIndex(at);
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
    const current = queue[index];
    if (!shuffle) {
      orderRef.current = queue;
      if (current) {
        setQueue([current, ...shuffled(queue.filter((_, i) => i !== index))]);
        setIndex(0);
      }
    } else if (current) {
      const inQueue = new Set(queue);
      const order = orderRef.current.filter((t) => inQueue.has(t));
      const known = new Set(order);
      const restored = [...order, ...queue.filter((t) => !known.has(t))];
      setQueue(restored);
      setIndex(Math.max(0, restored.indexOf(current)));
    }
    setShuffle(!shuffle);
  }, [queue, index, shuffle]);

  // Hier einreihen (auch für Befehle von einem anderen Gerät); addToQueue und playNext leiten bei einem verbundenen Gerät dorthin
  const addToQueueHere = useCallback(
    (tracks) => {
      orderRef.current = [...orderRef.current, ...tracks];
      setQueue((q) => [...q, ...tracks]);
      if (index === -1) setIndex(0);
    },
    [index]
  );
  const addToQueue = useCallback(
    (tracks) => {
      if (!queueOnTarget('end', tracks, castTrack)) addToQueueHere(tracks);
    },
    [addToQueueHere]
  );

  const playNextHere = useCallback(
    (tracks) => {
      orderRef.current = orderWithNext(orderRef.current, queue[index], tracks);
      setQueue((q) => [...q.slice(0, index + 1), ...tracks, ...q.slice(index + 1)]);
      if (index === -1) setIndex(0);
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
      orderRef.current = [...orderRef.current, ...tracks];
      setQueue((q) => {
        const at = jamInsertIndex(q, index);
        return [...q.slice(0, at), ...tracks, ...q.slice(at)];
      });
      if (index === -1) setIndex(0);
    },
    [index]
  );

  const jumpTo = useCallback((i) => setIndex(i), []);

  const removeFromQueue = useCallback(
    (i) => {
      if (i === index) return;
      setQueue((q) => q.filter((_, n) => n !== i));
      if (i < index) setIndex(index - 1);
    },
    [index]
  );

  // Verschiebt einen Titel der Warteschlange; der laufende bleibt, wo er ist
  const moveInQueue = useCallback(
    (from, to) => {
      if (from === to || from === index || from < 0 || to < 0) return;
      setQueue((q) => {
        if (from >= q.length) return q;
        const next = [...q];
        const [moved] = next.splice(from, 1);
        next.splice(Math.min(to, next.length), 0, moved);
        return next;
      });
      if (from < index && to >= index) setIndex(index - 1);
      else if (from > index && to <= index) setIndex(index + 1);
    },
    [index]
  );

  const clearUpcoming = useCallback(() => setQueue((q) => q.slice(0, index + 1)), [index]);

  // Warteschlange leeren: alle kommenden Titel weg, der laufende und die Vergangenheit bleiben (die Wiedergabe läuft
  // weiter). Mit Hinweis und "Rückgängig", das die Titel an derselben Stelle (hinter dem laufenden) zurückbringt.
  const clearQueue = useCallback(() => {
    const removed = queue.slice(index + 1);
    if (!removed.length) return;
    const current = queue[index];
    clearUpcoming();
    noticeAction('Warteschlange geleert', 'Rückgängig', () => {
      setQueue((q) => {
        const at = current ? q.indexOf(current) : -1;
        if (at === -1) return q;
        const have = new Set(q);
        return [...q.slice(0, at + 1), ...removed.filter((t) => !have.has(t)), ...q.slice(at + 1)];
      });
    }, 7000);
  }, [queue, index, clearUpcoming]);

  // Radio: Jellyfin stellt passende Titel zu einem Titel, Album oder Künstler zusammen
  const startRadio = useCallback(
    async (itemId) => {
      if (String(itemId).startsWith('local:')) return setError('Radio gibt es nur für Titel aus Jellyfin.');
      try {
        const mix = await jf(`Items/${itemId}/InstantMix`, { limit: 80 });
        if (!mix.Items.length) return setError('Dazu findet Jellyfin keine passenden Titel.');
        playTracks(mix.Items.map(toTrack), 0, { shuffle: false, from: { label: 'Radio', name: mix.Items[0]?.Name || '' } });
      } catch (err) {
        setError(err.message);
      }
    },
    [playTracks]
  );
  return { playTracks, addJamTracks, toggleShuffle, addToQueueHere, addToQueue, playNextHere, playNext, jumpTo, removeFromQueue, moveInQueue, clearUpcoming, clearQueue, startRadio };
}
