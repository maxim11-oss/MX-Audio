// Medientasten, Sperrbildschirm und die Benachrichtigung der Android-App
import { useCallback, useEffect } from 'react';
import { cover, isNative } from '../api.js';

// In der Android-App: Zurück-Taste, Benachrichtigung mit Knöpfen, Sperrbildschirm
const android = isNative ? import('../native/android.js').catch(() => null) : null;

export function useMediaSession(R, p) {
  const { audioRef, vid, positionRef, remote } = R;
  const { shown, track, toggle, previous, next, seek, playing, duration, playTracks } = p;
  // Android Auto spielt Listen und Suchtreffer über den Player ab (native/auto.js)
  useEffect(() => {
    android?.then((native) => native?.setAutoPlayer(playTracks));
  }, [playTracks]);
  // Medientasten und Sperrbildschirm
  useEffect(() => {
    android?.then((native) => {
      if (!native) return;
      native.setTrack(shown, shown?.imageId ? cover(shown.imageId, 512) : null);
      native.setActions({
        play: () => !remote.current.playing && toggle(),
        pause: () => remote.current.playing && toggle(),
        previoustrack: previous,
        nexttrack: () => next(),
        seekto: (details) => Number.isFinite(details?.seekTime) && seek(details.seekTime),
      });
    });
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = shown
      ? new MediaMetadata({
          title: shown.name,
          artist: shown.mainArtist || shown.artist,
          album: shown.album,
          artwork: shown.imageId ? [{ src: cover(shown.imageId, 512), sizes: '512x512' }] : [],
        })
      : null;
    // Beide Tasten getrennt: Ein „Pause“ des Systems, wenn schon Pause ist, darf nichts anspielen (und umgekehrt)
    session.setActionHandler('play', () => !remote.current.playing && toggle());
    session.setActionHandler('pause', () => remote.current.playing && toggle());
    session.setActionHandler('previoustrack', previous);
    session.setActionHandler('nexttrack', () => next());
    session.setActionHandler('seekbackward', () => seek(positionRef.current - 10));
    session.setActionHandler('seekforward', () => seek(positionRef.current + 10));
  }, [shown, toggle, previous, next, seek]); // eslint-disable-line react-hooks/exhaustive-deps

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
    android?.then((native) => native?.setState({ track, playing: !audio.paused, position: audio.currentTime, duration: Number.isFinite(audio.duration) ? audio.duration : (track?.durationMs || 0) / 1000 }));
  }, [track]);
  useEffect(reportNative, [reportNative, playing, duration]);
  return reportNative;
}
