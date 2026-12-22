// Abspielen, Pause, Weiter, Zurück, Spulen, Neuladen – für Datei, Video und Spotify
import { useCallback } from 'react';
import { freshStreamUrl, streamUrl } from '../api.js';
import { claimStand } from '../devices.js';
import * as spotify from '../spotify.js';
import { notice } from '../toast.js';
import * as youtube from '../youtube.js';

// Abspielen von Hand ausgelöst und vom Browser abgelehnt: sichtbar machen. AbortError ist normal (Pause oder
// Titelwechsel unterbricht das Anspielen).
const playFailed = (err) => {
  if (err?.name === 'AbortError') return;
  notice('Abspielen hat nicht geklappt');
};

export function useTransport(R, p) {
  const { audioRef, fading, contextRef, sp, vid, trouble, positionRef, trackRef, reported, listen, pauseTimer, remote } = R;
  const { track, repeat, index, queue, goOn, startSpotify, report, stopFading, setIndex, setPlaying, setError, setJumps, setPosition } = p;
  // Den geladenen Titel von vorn abspielen
  // Ein neuer Anlauf desselben Titels (Wiederholen, noch einmal angetippt) ist für Jellyfin eine neue Wiedergabe: Ende der
  // alten, Start der neuen. Sonst zählte der Titel nur einmal. finished: Der Titel lief von selbst zu Ende.
  const restart = useCallback(
    (item, finished = false) => {
      if (item.spotify) return startSpotify(item);
      const again = reported.current?.id === item.id;
      if (again) {
        clearTimeout(pauseTimer.current);
        report('stop', item, false, finished);
      }
      const restarted = () => {
        if (!again) return;
        reported.current = item;
        report('start', item);
      };
      if (vid.current.owns) {
        vid.current.intent = true;
        youtube.seek(0);
        restarted();
        return youtube.play();
      }
      audioRef.current.currentTime = 0;
      restarted();
      audioRef.current.play().catch(() => {});
    },
    [startSpotify, report]
  );

  const next = useCallback(
    (auto = false) => {
      if (auto && repeat === 'one') return restart(trackRef.current, true);
      const go = (at) => {
        setIndex(at);
        // Steht derselbe Titel gleich noch einmal in der Reihe, bleibt der Titelwechsel aus (gleiche Id): von vorn abspielen
        if (queue[at].id === queue[index]?.id) restart(queue[at], auto);
      };
      if (index + 1 < queue.length) go(index + 1);
      else if (repeat === 'all' && queue.length > 1) go(0);
      else if (repeat === 'all' && queue.length === 1) restart(trackRef.current, auto);
      // Ende der Reihe bei Wiederholen aus: ähnliche Titel anhängen und weiterspielen (sonst bleibt es still stehen)
      else if (repeat === 'off' && queue.length > 0) goOn(auto);
    },
    [index, queue, repeat, restart, goOn]
  );

  const seek = useCallback((seconds) => {
    const audio = audioRef.current;
    const item = trackRef.current;
    setJumps((n) => n + 1);
    const v = vid.current;
    if (v.owns) {
      const target = Math.max(0, Math.min(seconds, (v.length || seconds) - 0.5));
      v.at = target;
      listen.current?.listened.jump();
      youtube.seek(target);
      positionRef.current = target;
      setPosition(target);
      return;
    }
    if (item?.spotify) {
      const target = Math.max(0, Math.min(seconds, item.durationMs / 1000 - 0.25));
      Object.assign(sp.current, { at: target * 1000, stamp: performance.now() });
      // Vor dem ersten Abspielen (nach dem Neustart der App) merkt sich nur die Anzeige die Stelle
      if (sp.current.loaded) spotify.seek(target * 1000);
      positionRef.current = target;
      setPosition(target);
      return;
    }
    const target = Math.max(0, Math.min(seconds, (audio.duration || seconds) - 0.25));
    audio.currentTime = target;
    // Sofort merken wie bei Video und Spotify: Mehrmals schnell Pfeil rechts springt sonst vom alten Stand aus
    positionRef.current = target;
    setPosition(target);
  }, []);

  const previous = useCallback(() => {
    if (positionRef.current > 4 || index <= 0) seek(0);
    else setIndex(index - 1);
  }, [index, seek]);

  // Anhalten, egal welcher Player gerade spielt
  const pauseNow = useCallback(() => {
    if (vid.current.owns) {
      vid.current.intent = false;
      return youtube.pause();
    }
    if (!trackRef.current?.spotify) {
      if (fading.current) stopFading();
      const t = trouble.current;
      t.wants = false;
      // Während einer Störung steht das Element schon, es kommt also kein pause-Ereignis mehr: Den anstehenden Versuch
      // hier absagen, sonst zeigte der Knopf (auch auf anderen Geräten) weiter eine laufende Wiedergabe
      if (t.run) {
        clearTimeout(t.timer);
        t.run = null;
        setPlaying(false);
        setError(null);
      }
      return audioRef.current.pause();
    }
    sp.current.wantPause = true;
    spotify.pause();
  }, []);

  // Den Titel noch einmal von Jellyfin holen und an der letzten Stelle weiterspielen. fresh: mit neuer Adresse
  // (freshStreamUrl), damit Chromium nicht wieder seinen Zwischenspeicher nimmt, an dem es gerade hing
  const reload = useCallback((id, loud = false, fresh = false) => {
    const audio = audioRef.current;
    if (trackRef.current?.id !== id || vid.current.owns) return;
    const at = positionRef.current;
    audio.src = fresh ? freshStreamUrl(id) : streamUrl(id);
    if (at > 0) audio.currentTime = at;
    audio.play().catch(loud ? playFailed : () => {});
  }, []);

  // own: genau die Reihe hier weiterspielen (Abspielknopf ihrer Seite), nie den Stand eines anderen Geräts holen
  const toggle = useCallback((options) => {
    const audio = audioRef.current;
    if (!track) return;
    // MX Connect: Hat ein anderes Gerät jünger gespielt und steht dort pausiert, holt Play dessen Stand,
    // statt hier den alten anzuspielen
    if (options?.own !== true && !remote.current.playing && claimStand()) return;
    const v = vid.current;
    if (v.owns) {
      if (!v.paused) return pauseNow();
      v.intent = true;
      return youtube.play();
    }
    if (track.spotify) {
      const now = sp.current;
      if (!now.loaded) startSpotify(track, positionRef.current * 1000);
      else if (now.paused) {
        now.wantPause = false;
        spotify.resume();
      } else pauseNow();
      return;
    }
    // Während einer Störung steht der Knopf auf Pause, obwohl nichts läuft: Drücken heißt „nicht weiter versuchen“
    const t = trouble.current;
    if (t.run) {
      pauseNow();
      return;
    }
    if (audio.paused || audio.error) {
      // Im Hintergrund hält Android den Audiokontext nach dem Pausieren an: Ohne Fortsetzen bliebe das Abspielen
      // über die Benachrichtigung stumm
      const context = contextRef.current;
      if (context && context.state !== 'running') context.resume().catch(() => {});
      // Nach einem Fehler spielt das Element nie wieder von selbst: neu laden und an der Stelle weitermachen
      if (audio.error) {
        Object.assign(t, { wants: true, tries: 0, last: null, skips: 0 });
        setError(null);
        reload(track.id, true);
      } else audio.play().catch(playFailed);
    } else pauseNow();
  }, [track, startSpotify, pauseNow, reload]);
  return { restart, next, seek, previous, pauseNow, reload, toggle };
}
