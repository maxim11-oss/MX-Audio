// Medientasten, Sperrbildschirm und die Benachrichtigung der Android-App
import { useCallback, useEffect } from 'react';
import { cover, isNative } from '../api.js';

// In der Android-App: Zurück-Taste, Benachrichtigung mit Knöpfen, Sperrbildschirm
const android = isNative ? import('../native/android.js').catch(() => null) : null;

export function useMediaSession(R, p) {
  const { audioRef, vid, positionRef, remote, trouble } = R;
  const { shown, track, toggle, previous, next, seek, playing, duration, playTracks } = p;
  // Android Auto spielt Listen und Suchtreffer über den Player ab (native/auto.js)
  useEffect(() => {
    android?.then((native) => native?.setAutoPlayer(playTracks));
  }, [playTracks]);
  // Titel und Cover für Medientasten, Sperrbildschirm und Benachrichtigung: nur bei einem neuen Titel. Jedes Mal, wenn sie
  // gesetzt werden, schickt Android den Text und danach das Cover noch einmal
  useEffect(() => {
    android?.then((native) => native?.setTrack(shown, shown?.imageId ? cover(shown.imageId, 512) : null));
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = shown
      ? new MediaMetadata({
          title: shown.name,
          artist: shown.mainArtist || shown.artist,
          album: shown.album,
          artwork: shown.imageId ? [{ src: cover(shown.imageId, 512), sizes: '512x512' }] : [],
        })
      : null;
  }, [shown]);
  // Die Tasten: bei jeder neuen Fassung der Funktionen (Wiederholen ändert next)
  useEffect(() => {
    android?.then((native) =>
      native?.setActions({
        play: () => !remote.current.playing && toggle(),
        pause: () => remote.current.playing && toggle(),
        previoustrack: previous,
        nexttrack: () => next(),
        seekto: (details) => Number.isFinite(details?.seekTime) && seek(details.seekTime),
      })
    );
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    // Beide Tasten getrennt: Ein „Pause“ des Systems, wenn schon Pause ist, darf nichts anspielen (und umgekehrt)
    session.setActionHandler('play', () => !remote.current.playing && toggle());
    session.setActionHandler('pause', () => remote.current.playing && toggle());
    session.setActionHandler('previoustrack', previous);
    session.setActionHandler('nexttrack', () => next());
    session.setActionHandler('seekbackward', () => seek(positionRef.current - 10));
    session.setActionHandler('seekforward', () => seek(positionRef.current + 10));
  }, [toggle, previous, next, seek]); // eslint-disable-line react-hooks/exhaustive-deps

  // Während einer Störung steht das Element, der Knopf aber auf Pause: Ohne diese Angabe schickte die Taste am Gerät
  // „Play“, und die Versuche ließen sich damit nicht anhalten
  useEffect(() => {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = !shown ? 'none' : playing ? 'playing' : 'paused';
  }, [shown, playing]);

  // Die Benachrichtigung der Android-App zeigt Stand und Fortschritt; gespult wird dort selbst weiter
  const reportNative = useCallback(() => {
    const audio = audioRef.current;
    const v = vid.current;
    if (v.owns) {
      android?.then((native) => native?.setState({ track, playing: !v.paused, position: v.at, duration: v.length }));
      return;
    }
    // In einem Funkloch steht das Deck, die Wiedergabe soll aber weitergehen: Meldete die App „angehalten“, ließe Android
    // Prozessor und WLAN nach drei Minuten schlafen, und die Musik käme bei gesperrtem Bildschirm nicht zurück
    const waiting = Boolean(track && playing && trouble.current.wants);
    android?.then((native) => native?.setState({ track, playing: !audio.paused || waiting, position: audio.currentTime || positionRef.current, duration: Number.isFinite(audio.duration) ? audio.duration : (track?.durationMs || 0) / 1000 }));
  }, [track, playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(reportNative, [reportNative, playing, duration]);
  return reportNative;
}
