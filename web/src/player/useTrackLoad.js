// Titelwechsel: den neuen Titel laden und abspielen, den alten bei Jellyfin abmelden
import { useEffect, useRef } from 'react';
import { isDownloaded, localAudio } from '../offline.js';
import { noticeAction } from '../toast.js';
import * as spotify from '../spotify.js';
import * as youtube from '../youtube.js';
import { playsLocal, sourceFor } from '../unterwegs/stream.js';

// Der Browser verweigert das Abspielen ohne Berührung der Seite (nach "load" von einem anderen Gerät): Der Titel
// bleibt geladen und pausiert, ein Tipp auf den Hinweis startet ihn
export function blockedHint(err) {
  if (err?.name !== 'NotAllowedError') return;
  noticeAction('Zum Abspielen hier tippen', 'Abspielen', () => window.musikapp?.toggle(), 10000);
}

export function useTrackLoad(R, p) {
  const { audioRef, handoff, sp, vid, startWanted, srcTurn, trouble, troubledRef, positionRef, saved, restoring, restored, pendingLoad, reported, pauseTimer } = R;
  const { track, again, report, startSpotify, stopFading, setError, setDuration, setPlaying, setPosition } = p;
  const seenAgain = useRef(again);
  // Neuer Titel: laden, abspielen, den alten bei Jellyfin abmelden
  useEffect(() => {
    const audio = audioRef.current;
    // Derselbe Titel als nächster Eintrag noch einmal (gleiche Id): eine neue Wiedergabe von vorn
    const repeated = seenAgain.current !== again;
    seenAgain.current = again;
    if (repeated) {
      pendingLoad.current = null;
      restored.current = null;
    }
    clearTimeout(trouble.current.timer);
    clearTimeout(trouble.current.stall);
    Object.assign(trouble.current, { tries: 0, last: null, run: null, pending: false });
    clearTimeout(pauseTimer.current);
    if (reported.current && (repeated || reported.current.id !== track?.id)) {
      report('stop', reported.current);
      reported.current = null;
    }
    if (sp.current.uri && sp.current.uri !== track?.id) {
      spotify.pause();
      Object.assign(sp.current, { stale: sp.current.first, uri: null, loaded: false, started: false });
    }
    // Das andere Deck spielt diesen Titel schon (Überblenden oder lückenloser Übergang): nur noch melden
    if (track && handoff.current === track.id) {
      handoff.current = null;
      // Die gemerkte Stelle vom Start oder von einem anderen Gerät ist verbraucht. Sonst stünde der alte Titel beim Zurückgehen
      // pausiert an ihr, statt von vorn zu spielen.
      pendingLoad.current = null;
      restored.current = null;
      setError(null);
      setDuration(track.durationMs / 1000);
      // Bis zur ersten Zeitmeldung des neuen Decks stünde hier noch das Ende des alten Titels: Andere Geräte und die
      // Gäste einer Jam bekämen den neuen Titel sonst mit dieser Stelle gemeldet und sprängen an sein Ende. Und lädt der
      // neue gleich neu, finge er sonst dort an.
      positionRef.current = audio.currentTime;
      setPosition(audio.currentTime);
      reported.current = track;
      report('start', track);
      // Schon beim Vorladen gescheitert: Der Fehler kam, bevor dieses Deck zählte, und kommt nicht noch einmal
      if (audio.error) troubledRef.current?.(audio.error.code);
      return;
    }
    handoff.current = null;
    // Das Musikvideo spielt diesen Titel schon: von vorn
    if (repeated && vid.current.owns && vid.current.trackId === track.id) {
      Object.assign(vid.current, { intent: true, at: 0 });
      positionRef.current = 0;
      setPosition(0);
      reported.current = track;
      report('start', track);
      youtube.seek(0);
      youtube.play();
      return;
    }
    // Jede neue Absicht zählt (auch Leeren und Spotify): Eine späte Antwort von localAudio() für einen früheren Titel
    // setzt dann keine alte Quelle mehr
    const turn = (srcTurn.current += 1);
    stopFading();
    if (!track) {
      audio.removeAttribute('src');
      audio.load();
      setPlaying(false);
      setPosition(0);
      positionRef.current = 0;
      setDuration(0);
      return;
    }
    setError(null);
    setDuration(track.durationMs / 1000);
    // Der wiederhergestellte Titel startet nicht von selbst – auch nicht, wenn React diesen Effekt beim
    // Entwickeln zweimal ausführt
    if (pendingLoad.current && pendingLoad.current.id !== track.id) pendingLoad.current = null;
    const sent = pendingLoad.current;
    const resumed = Boolean(sent) || restoring.current || restored.current === track.id;
    // Auf einem frisch eingerichteten Gerät gibt es noch keine gespeicherte Sitzung
    const from = sent ? sent.position : saved?.position || 0;
    const at = resumed ? Math.max(0, track.durationMs ? Math.min(from, track.durationMs / 1000 - 5) : from) : 0;
    const wantPlay = sent ? sent.playing : !resumed;
    restoring.current = false;
    restored.current = resumed ? track.id : null;
    setPosition(at);
    positionRef.current = at;
    if (track.spotify) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setPlaying(false);
      if (resumed) Object.assign(sp.current, { uri: track.id, loaded: false, started: false, paused: true });
      else startSpotify(track);
      return;
    }
    // Heruntergeladen: die Kopie auf dem Handy (offline.js), sonst von Jellyfin. Die Kopie kommt einen Augenblick
    // später; bis dahin merkt sich startWanted, ob der Titel gleich spielen soll (das Musikvideo fragt danach).
    startWanted.current = wantPlay;
    trouble.current.wants = wantPlay;
    if (sent && !wantPlay) {
      audio.pause();
      setPlaying(false);
    }
    const begin = (src) => {
      if (turn !== srcTurn.current) return;
      trouble.current.pending = false;
      audio.src = src;
      if (resumed) audio.currentTime = at;
      // Die Absicht von jetzt zählt, nicht die vom Ladebeginn: Eine Pause, während die Kopie noch kam, bleibt eine Pause
      // Gehört die Wiedergabe noch dem Musikvideo des vorigen Titels, startet die Datei trotzdem: Hat der neue auch eins,
      // hält useVideoPlayback sie gleich danach an, sonst bliebe er stumm
      if (trouble.current.wants && !(vid.current.owns && vid.current.trackId === track.id)) audio.play().catch(sent ? blockedHint : () => {});
    };
    if (isDownloaded(track.id)) {
      trouble.current.pending = true;
      playsLocal(track.id);
      const remote = () => sourceFor(track, audio, { at });
      localAudio(track.id).then((url) => url || remote(), remote).then(begin);
      return;
    }
    // Am Handy im Mobilnetz klärt sich erst, ob umgewandelt wird (unterwegs/stream.js); sonst steht die Adresse sofort fest
    const src = sourceFor(track, audio, { at });
    if (typeof src === 'string') begin(src);
    else {
      trouble.current.pending = true;
      src.then(begin);
    }
  }, [track?.id, again, report, startSpotify, stopFading]); // eslint-disable-line react-hooks/exhaustive-deps
}
