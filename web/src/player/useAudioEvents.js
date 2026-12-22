// Ereignisse der beiden <audio>-Decks
import { nextLead } from '../gapless.js';
import { END_STOP_MS, PAUSE_STOP_MS } from './useReporting.js';

export function useAudioEvents(R, p) {
  const { audioRef, handoff, playStamp, startLead, vid, trouble, positionRef, shownAt, endedRef, reported, listen, pauseTimer } = R;
  const { track, setPlaying, setPosition, setDuration, setError, ensureAnalyser, report, closeSession, reportNative, watchStall, troubled } = p;
  // Beide Decks melden ihre Ereignisse; zählen tut nur das, das gerade spielt (nicht das ausklingende).
  // Spielt das Musikvideo, ruht die Datei, und was sie meldet, zählt nicht.
  const mine = (e) => e.currentTarget === audioRef.current && !vid.current.owns;
  const audioEvents = {
    onPlay: (e) => {
      ensureAnalyser();
      if (!mine(e)) return;
      trouble.current.wants = true;
      setPlaying(true);
      clearTimeout(pauseTimer.current);
      // Nach einer Übergabe meldet der Titelwechsel selbst den neuen Titel an
      if (!track || handoff.current) return;
      if (reported.current?.id === track.id) report('progress', track, false);
      else {
        reported.current = track;
        report('start', track);
      }
    },
    onPause: (e) => {
      // Ein Fehler hält das Element auch an; darum kümmert sich troubled(), gewollt ist die Pause nicht
      // Beim Wechsel der Quelle kann das alte pause-Ereignis erst nach play() eintreffen.
      if (!mine(e) || audioRef.current.error || !e.currentTarget.paused) return;
      // Der alte Titel ist zu Ende, während die Kopie des neuen noch lädt: keine gewollte Pause, der neue spielt gleich
      if (trouble.current.pending && e.currentTarget.ended) return;
      setPlaying(false);
      clearTimeout(trouble.current.timer);
      clearTimeout(trouble.current.stall);
      Object.assign(trouble.current, { wants: false, run: null });
      listen.current?.listened.jump();
      if (track && reported.current?.id === track.id && !audioRef.current.ended) {
        report('progress', track, true);
        // Lange Pause: für Jellyfin ist die Wiedergabe zu Ende (und zählt, wenn genug gehört wurde)
        clearTimeout(pauseTimer.current);
        pauseTimer.current = setTimeout(() => closeSession(true), PAUSE_STOP_MS);
      } else if (reported.current && audioRef.current.ended) {
        // Zu Ende, und kommt nichts mehr (Ende der Reihe, Schlummern bis Titelende): Jellyfin erfährt es jetzt, nicht
        // erst beim nächsten Titel. Geht es weiter, hebt der Titelwechsel den Zeitgeber auf.
        clearTimeout(pauseTimer.current);
        pauseTimer.current = setTimeout(() => closeSession(false), END_STOP_MS);
      }
    },
    onWaiting: (e) => mine(e) && watchStall(e.currentTarget),
    onStalled: (e) => mine(e) && watchStall(e.currentTarget),
    onPlaying: (e) => {
      if (!mine(e)) return;
      clearTimeout(trouble.current.stall);
      // Erster Ton nach einer Übergabe: Die Dauer seit play() ist die Startverzögerung dieses Geräts
      if (playStamp.current) {
        startLead.current = nextLead(startLead.current, (performance.now() - playStamp.current) / 1000);
        playStamp.current = 0;
      }
    },
    onTimeUpdate: (e) => {
      // pending: Das Deck spielt noch den alten Titel aus, seine Stelle gehört nicht zum neuen
      if (!mine(e) || trouble.current.pending) return;
      // Es läuft wieder: Zähler zurück, Hinweis weg
      const t = trouble.current;
      if ((t.tries || t.skips) && !e.currentTarget.paused && e.currentTarget.readyState > 2 && e.currentTarget.currentTime > positionRef.current) {
        if (t.tries) setError(null);
        Object.assign(t, { tries: 0, last: null, skips: 0 });
      }
      positionRef.current = e.currentTarget.currentTime;
      if (listen.current && listen.current.id === reported.current?.id && !e.currentTarget.paused) {
        listen.current.listened.tick(e.currentTarget.currentTime, performance.now());
      }
      // Im Hintergrund sieht niemand die Leiste: nur alle 5 Sekunden neu zeichnen (die Stelle selbst stimmt immer)
      if (document.hidden && Math.abs(positionRef.current - shownAt.current) < 5) return;
      shownAt.current = positionRef.current;
      setPosition(positionRef.current);
    },
    // Gespult: Der Sprung zählt nicht als gehört
    onSeeking: (e) => mine(e) && listen.current?.listened.jump(),
    onSeeked: (e) => mine(e) && reportNative(),
    onDurationChange: (e) => {
      if (mine(e) && Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
    },
    onEnded: (e) => mine(e) && !trouble.current.pending && endedRef.current(),
    onError: (e) => {
      if (!mine(e) || trouble.current.pending || !track || track.spotify || !audioRef.current.getAttribute('src')) return;
      troubled(audioRef.current.error?.code);
    },
  };
  return audioEvents;
}
