// Spotify-Titel: Start über Spotifys eigenen Player und was dessen Player zurückmeldet
import { useCallback, useEffect } from 'react';
import * as spotify from '../spotify.js';

export function useSpotifyStart(R, p) {
  const { sp } = R;
  const { setError, setPlaying } = p;
  const startSpotify = useCallback((item, ms = 0) => {
    const state = sp.current;
    // Was vom vorigen Titel noch nachkommt, zählt nicht als Stand des neuen
    Object.assign(state, { stale: state.uri === item.id ? null : state.first, uri: item.id, loaded: true, started: false, first: null, paused: true, wantPause: false, at: ms, stamp: performance.now() });
    setError(null);
    spotify.play(item.id, ms).catch((err) => {
      if (sp.current.uri !== item.id) return;
      sp.current.loaded = false;
      setPlaying(false);
      setError(err.message);
    });
  }, []);
  return startSpotify;
}

export function useSpotifyEvents(R, p) {
  const { sp, positionRef, trackRef, endedRef } = R;
  const { playing, track, setPlaying, setError, setPosition, setDuration } = p;
  // Was Spotifys Player meldet: Stelle, Pause, Ende des Titels, Fehler
  useEffect(
    () =>
      spotify.onState(({ state, error: problem }) => {
        const now = sp.current;
        if (!now.uri) return;
        if (problem) {
          now.loaded = false;
          setPlaying(false);
          setError(problem);
          return;
        }
        // Ohne Stand spielt ein anderes Gerät weiter; der nächste Druck auf Wiedergabe holt die Musik zurück
        if (!state) {
          Object.assign(now, { loaded: false, started: false, paused: true });
          setPlaying(false);
          return;
        }
        const uri = state.track_window?.current_track?.uri || null;
        if (!now.started) {
          if (state.paused || state.loading || (uri && uri === now.stale)) return;
          now.started = true;
          now.first = uri;
        } else if (uri && uri !== now.first) {
          // Spotify ist von sich aus zum nächsten Titel gegangen: Die Reihenfolge bestimmt MX Audio
          now.started = false;
          endedRef.current();
          return;
        }
        // Wo der Titel nach der letzten Meldung inzwischen sein müsste
        const reached = now.paused ? now.at : now.at + performance.now() - now.stamp;
        const length = state.duration || trackRef.current?.durationMs || 0;
        Object.assign(now, { paused: state.paused, at: state.position, stamp: performance.now() });
        positionRef.current = state.position / 1000;
        setPosition(positionRef.current);
        if (state.duration) setDuration(state.duration / 1000);
        setPlaying(!state.paused);
        // Am Ende eines Titels hält Spotify an und springt auf den Anfang zurück. Dasselbe mitten im Titel
        // ist nur ein Stocken der Verbindung.
        if (state.paused && state.position === 0 && !now.wantPause && reached >= length - 5000) {
          now.started = false;
          now.loaded = false;
          endedRef.current();
        }
      }),
    []
  );

  // Spotify meldet die Stelle nur bei Änderungen; dazwischen zählt die Anzeige selbst weiter
  useEffect(() => {
    if (!playing || !track?.spotify) return undefined;
    const timer = setInterval(() => {
      const now = sp.current;
      if (now.paused || !now.started) return;
      positionRef.current = Math.min((now.at + performance.now() - now.stamp) / 1000, track.durationMs / 1000 || Infinity);
      setPosition(positionRef.current);
    }, 500);
    return () => clearInterval(timer);
  }, [playing, track]);
}
