// Discord-Status (nur im Programm am PC)
import { useEffect } from 'react';
import { api, cover, isNative } from '../api.js';
import { isPrivate, usePrivateSession } from '../privateSession.js';

export function usePresence(R, p) {
  const { positionRef } = R;
  const { shown, track, playing, jumps, duration } = p;
  // Private Sitzung: Discord zeigt nichts
  const privateUntil = usePrivateSession();
  // Discord-Status (nur im Programm am PC): Titel, Künstler und Restzeit. Das Cover geht nur bei Spotify-Titeln
  // mit, denn Bilder aus Jellyfin sind außerhalb des Heimnetzes nicht zu sehen.
  useEffect(() => {
    if (isNative) return undefined;
    const timer = setTimeout(() => {
      const now = Date.now();
      const length = duration || (track?.durationMs || 0) / 1000;
      const body =
        track && playing && !isPrivate()
          ? {
              title: track.name,
              artist: track.artist,
              album: track.album,
              image: shown.imageId?.startsWith('https://') ? cover(shown.imageId, 300) : null,
              start: now - positionRef.current * 1000,
              end: length ? now + (length - positionRef.current) * 1000 : null,
            }
          : null;
      api('/desktop/presence', { method: 'PUT', body: { track: body } }).catch(() => {});
    }, 700);
    return () => clearTimeout(timer);
  }, [shown, playing, jumps, duration, privateUntil]); // eslint-disable-line react-hooks/exhaustive-deps
}
