// Abspielen, Pause, Weiter, Zurück, Spulen, Neuladen – für Datei, Video und Spotify
import { useCallback } from 'react';
import { reachability } from '../api.js';
import { claimStand } from '../devices.js';
import { noteBack, noteNext } from '../taste.js';
import { isDownloaded, localAudio } from '../offline.js';
import * as spotify from '../spotify.js';
import { notice } from '../toast.js';
import * as youtube from '../youtube.js';
import { sourceFor } from '../unterwegs/stream.js';

// Abspielen von Hand ausgelöst und vom Browser abgelehnt: sichtbar machen. AbortError ist normal (Pause oder
// Titelwechsel unterbricht das Anspielen).
const playFailed = (err) => {
  if (err?.name === 'AbortError') return;
  notice('Abspielen hat nicht geklappt');
};

export function useTransport(R, p) {
  const { audioRef, fading, contextRef, sp, vid, srcTurn, trouble, positionRef, trackRef, reported, listen, pauseTimer, remote } = R;
  const { track, repeat, live, goOn, startSpotify, report, stopFading, setIndex, setPlaying, setError, setJumps, setPosition } = p;
  // Den Titel noch einmal holen und an der letzten Stelle weiterspielen: die heruntergeladene Kopie, sonst von Jellyfin.
  // fresh: mit neuer Adresse (freshStreamUrl), damit Chromium nicht wieder seinen Zwischenspeicher nimmt, an dem es gerade hing
  const reload = useCallback((id, loud = false, fresh = false) => {
    const audio = audioRef.current;
    const t = trouble.current;
    if (trackRef.current?.id !== id || vid.current.owns) return;
    const at = positionRef.current;
    // Eine neue Absicht: Späte Antworten für frühere Ladungen setzen keine Quelle mehr
    const turn = (srcTurn.current += 1);
    const begin = (src) => {
      if (turn !== srcTurn.current) return;
      t.pending = false;
      audio.src = src;
      if (at > 0) audio.currentTime = at;
      if (t.wants && !vid.current.owns) audio.play().catch(loud ? playFailed : () => {});
    };
    const remoteUrl = () => sourceFor(trackRef.current, audio, { at, fresh });
    // Hilft die Kopie beim ersten neuen Versuch nicht, nimmt der nächste den Server, wenn er da ist
    if (isDownloaded(id) && (t.tries < 2 || reachability() === false)) {
      t.pending = true;
      localAudio(id).then((url) => url || remoteUrl(), remoteUrl).then(begin);
      return;
    }
    const src = remoteUrl();
    if (typeof src === 'string') begin(src);
    else {
      t.pending = true;
      src.then(begin);
    }
  }, []);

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
      const audio = audioRef.current;
      const t = trouble.current;
      positionRef.current = 0;
      setPosition(0);
      // Vor der Meldung: Der neue Start zählt ab 0:00
      if (!t.pending && !audio.error) audio.currentTime = 0;
      restarted();
      // Die Kopie lädt noch: Sie spielt gleich los
      if (t.pending) {
        t.wants = true;
        return;
      }
      // Nach einem Fehler (oder mitten in neuen Versuchen) spielt das Element nicht mehr von selbst: neu laden
      if (audio.error || t.run) {
        clearTimeout(t.timer);
        Object.assign(t, { wants: true, tries: 0, last: null, skips: 0, run: null });
        setError(null);
        reload(item.id, true);
        return;
      }
      audio.play().catch(() => {});
    },
    [startSpotify, report, reload]
  );

  const next = useCallback(
    (auto = false) => {
      const { queue, index } = live.current;
      // Das Ende eines Titels, von dem gerade schon weitergeschaltet wurde, schaltet nicht noch einmal
      if (auto && queue[index] !== trackRef.current) return;
      if (auto && repeat === 'one') return restart(trackRef.current, true);
      const moves = index + 1 < queue.length || (repeat === 'all' && queue.length > 1);
      // Von Hand weiter: War es früh, kommt der Titel in Mixen und Radios seltener (taste.js). Nicht beim zweiten schnellen
      // Druck (der Titel dazwischen ist noch gar nicht geladen) und nicht, wenn eine Störung weiterschaltet.
      if (!auto && moves && queue[index] === trackRef.current) {
        const item = trackRef.current;
        const t = trouble.current;
        const same = listen.current && listen.current.id === item?.id;
        noteNext(item, {
          listened: same ? listen.current.listened.seconds : 0,
          position: positionRef.current,
          length: (item?.durationMs || 0) / 1000,
          trouble: Boolean(t.tries || t.skips || t.run || t.pending || audioRef.current?.error),
        });
      }
      if (index + 1 < queue.length) setIndex(index + 1);
      else if (repeat === 'all' && queue.length > 1) setIndex(0);
      else if (repeat === 'all' && queue.length === 1) restart(trackRef.current, auto);
      // Ende der Reihe bei Wiederholen aus: ähnliche Titel anhängen und weiterspielen (sonst bleibt es still stehen)
      else if (repeat === 'off' && queue.length > 0) goOn(auto);
    },
    [repeat, restart, goOn]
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
    const { index } = live.current;
    if (positionRef.current > 4 || index <= 0) seek(0);
    else {
      noteBack(live.current.queue[index - 1]);
      setIndex(index - 1);
    }
  }, [seek]);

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
      // Mitten in einer Störung meldet das Element keine Pause (es steht schon): Versuche und Hinweis hier beenden
      if (t.run || t.pending || audioRef.current.error) {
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
    // Während einer Störung steht der Knopf auf Pause, obwohl nichts läuft: Drücken heißt „nicht weiter versuchen“. Das gilt
    // auch, solange die App den Server noch nach der Ursache fragt (Fehler da, nächster Versuch noch nicht geplant)
    const t = trouble.current;
    if (t.run || (audio.error && t.wants)) return pauseNow();
    // Die heruntergeladene Kopie lädt noch, im Deck steckt der alte Titel: nur die Absicht wechseln
    if (t.pending) {
      if (t.wants) return pauseNow();
      t.wants = true;
      setPlaying(true);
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
