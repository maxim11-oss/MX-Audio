// Steuerung von außen: window.musikapp (Infobereich, Menüleiste, Fernbedienung), MX Connect (Umziehen, Befehle)
import { useCallback, useEffect } from 'react';
import { queueTargetIndex, upcomingShort } from '../devicesClaim.js';
import { castState, plainOrder } from '../devicesHandover.js';
import { REPEAT_NEXT } from './contexts.jsx';
import { CAST_LIMIT, castTrack } from './track.js';
import { fresh } from '../queueEntries.js';

export function useRemote(R, p) {
  const { positionRef, trackRef, pendingLoad, remote, commands } = R;
  const { toggle, next, previous, seek, pauseNow, closeSession, isFavorite, toggleShuffle, setRepeat, toggleMute, setVolume, startRadio, sleepIn, playNextHere, addToQueueHere, removeFromQueue, moveInQueue, clearUpcoming, jumpTo, queue, index, track, shown, playing, duration, volume, shuffle, repeat, origin, queueOrigin, setOrigin, setQueue, setIndex, orderRef } = p;
  // Das Programmfenster steuert die Wiedergabe über das Symbol im Infobereich und über die Menüleiste.
  // Befehle, die nicht zur Wiedergabe gehören, reicht es als Ereignis an die Oberfläche weiter.
  useEffect(() => {
    window.musikapp = {
      toggle: () => remote.current.toggle?.(),
      next: () => remote.current.next?.(),
      previous: () => remote.current.previous?.(),
      playing: () => Boolean(remote.current.playing),
      // Für die Fernbedienung vom Handy (server/remote.js)
      state: () => remote.current.state?.() ?? null,
      // Wiedergabe auf ein anderes Gerät umziehen (devices.js): snapshot() packt Warteschlange, Titel und Stelle ein,
      // load() nimmt sie auf der Gegenseite wieder aus, pauseHere() hält diese Seite danach an
      snapshot: () => remote.current.snapshot?.() ?? null,
      load: (data) => remote.current.load?.(data) ?? false,
      pauseHere: () => remote.current.pauseHere?.(),
      command: (name, arg) => {
        const run = commands.current[name];
        if (run) run(arg);
        else window.dispatchEvent(new CustomEvent('app:command', { detail: { name, arg } }));
      },
    };
    return () => {
      delete window.musikapp;
    };
  }, []);

  // MX Connect meldet den Stand sofort, wenn sich hier etwas ändert (Titel, Pause, Lautstärke, Modi, Warteschlange), statt
  // erst beim nächsten Takt (devices.js). Nach dem Zeichnen, damit state() schon den neuen Stand liefert.
  useEffect(() => {
    window.dispatchEvent(new Event('app:player-state'));
  }, [shown, playing, volume, shuffle, repeat, queue, index, origin]);

  // Eine von einem anderen Gerät geschickte Wiedergabe übernehmen: Warteschlange ersetzen, an der Stelle
  // weitermachen, spielen oder pausiert bereitstehen. Liefert false, wenn die Daten nicht brauchbar sind.
  const loadSent = useCallback(
    (data) => {
      const cast = Array.isArray(data?.queue) ? data.queue.slice(0, CAST_LIMIT).map(castTrack) : [];
      if (!cast.length || cast.some((item) => !item)) return false;
      const list = fresh(cast);
      const at = Number.isInteger(data.index) ? Math.max(0, Math.min(list.length - 1, data.index)) : 0;
      const from = Number.isFinite(data.position) ? Math.max(0, data.position) : 0;
      const wantPlay = Boolean(data.playing);
      const same = trackRef.current?.id === list[at].id;
      pendingLoad.current = { id: list[at].id, position: from, playing: wantPlay };
      // Zufall und Wiederholen ziehen mit um (ältere Apps und Dienste schicken sie nicht: dann bleibt es, wie es hier war).
      // toggleShuffle mischt dabei noch die alte Reihe; setQueue danach ersetzt sie.
      if (typeof data.shuffle === 'boolean' && data.shuffle !== shuffle) toggleShuffle();
      if (REPEAT_NEXT[data.repeat]) setRepeat(data.repeat);
      orderRef.current = plainOrder(list, data.order);
      setOrigin(data.origin?.label ? data.origin : null);
      setQueue(list);
      setIndex(at);
      if (same) {
        // Derselbe Titel ist schon geladen: kein Titelwechsel, also Stelle und Zustand hier setzen
        pendingLoad.current = null;
        seek(from);
        if (wantPlay && !remote.current.playing) toggle();
        else if (!wantPlay && remote.current.playing) pauseNow();
      }
      return true;
    },
    [seek, toggle, pauseNow, shuffle, toggleShuffle] // eslint-disable-line react-hooks/exhaustive-deps
  );
  remote.current = {
    toggle,
    next,
    previous,
    playing,
    load: loadSent,
    // Abgegeben an ein anderes Gerät: Hier ist die Wiedergabe für Jellyfin zu Ende. Wer sie hier wieder startet, beginnt neu.
    pauseHere: () => {
      if (!remote.current.playing) return;
      pauseNow();
      closeSession(false);
    },
    // Ohne laufenden oder geladenen Titel und bei Spotify gibt es nichts zum Mitnehmen
    snapshot: () => {
      if (!track || track.spotify) return null;
      const part = castState({ queue, index, shuffle, order: orderRef.current }, CAST_LIMIT, castTrack);
      // Die Herkunft der Reihe, nicht „Radio zu …“ des laufenden Titels: Die steht an ihm selbst (radioFrom)
      return part && { ...part, repeat, position: positionRef.current, playing, ...(queueOrigin && { origin: queueOrigin }) };
    },
    state: () => ({
      track: shown
        ? {
            name: shown.name,
            artist: shown.artist,
            album: shown.album,
            imageId: shown.imageId,
            ...(!shown.spotify && { id: shown.id, albumId: shown.albumId, artistId: shown.artistId, favorite: isFavorite(shown) }),
          }
        : null,
      playing,
      position: positionRef.current,
      duration,
      volume,
      // Für die Anzeige und Steuerung auf anderen Geräten (optional, ältere Dienste ignorieren es)
      shuffle,
      repeat,
      upcoming: upcomingShort(queue, index, 30, 7000, castTrack),
      origin: origin ? { label: origin.label, name: origin.name, ...(origin.id && { type: origin.type, id: origin.id }) } : null,
      // Diese App versteht Umsortieren und Leeren von einem anderen Gerät aus
      queueEdit: true,
    }),
  };

  commands.current = {
    toggle,
    next: () => next(),
    previous,
    shuffle: toggleShuffle,
    repeat: () => setRepeat((mode) => REPEAT_NEXT[mode]),
    mute: toggleMute,
    volume: (step) => setVolume((v) => Math.max(0, Math.min(1, Math.round((v + step) * 100) / 100))),
    radio: () => track && !track.spotify && startRadio(track.id),
    sleep: sleepIn,
    setVolume: (value) => setVolume(Math.max(0, Math.min(1, Math.round(value * 100) / 100))),
    seek: (seconds) => seek(seconds),
    // Befehle eines anderen Geräts (devices.js): Titel kommen geprüft vom Dienst, hier nochmal in die Form des Players
    queueNext: (arg) => {
      const list = (arg?.tracks || []).slice(0, CAST_LIMIT).map(castTrack).filter(Boolean);
      if (list.length) playNextHere(list);
    },
    queueAdd: (arg) => {
      const list = (arg?.tracks || []).slice(0, CAST_LIMIT).map(castTrack).filter(Boolean);
      if (list.length) addToQueueHere(list);
    },
    setRepeat: (mode) => REPEAT_NEXT[mode] && setRepeat(mode),
    // Springen und Entfernen nur, wenn an der Stelle noch dieser Titel steht
    jumpTo: (arg) => {
      const at = queueTargetIndex(queue, index, arg);
      if (at >= 0) jumpTo(at);
    },
    removeFromQueue: (arg) => {
      const at = queueTargetIndex(queue, index, arg);
      if (at >= 0 && at !== index) removeFromQueue(at);
    },
    // Umsortieren nur unter den kommenden Titeln
    moveInQueue: (arg) => {
      const at = queueTargetIndex(queue, index, arg);
      if (at > index && Number.isInteger(arg.to) && arg.to >= 1) moveInQueue(at, index + arg.to);
    },
    clearQueue: () => clearUpcoming(),
  };
}
