import { useEffect, useState } from 'react';
import { cover, isNative } from './api.js';
import { ambientFrom } from './player.jsx';

// Die Farbe eines Covers für den Farbverlauf oben auf Album- und Playlistseiten (wie bei Spotify). Dieselbe
// Rechnung wie für den laufenden Titel (ambientFrom in player.jsx); jedes Cover wird nur einmal ausgewertet.
const known = new Map();

export function useTint(imageId) {
  const [tint, setTint] = useState(() => (imageId ? known.get(imageId) || null : null));
  useEffect(() => {
    if (!imageId) return setTint(null);
    if (known.has(imageId)) return setTint(known.get(imageId));
    setTint(null);
    let alive = true;
    const image = new Image();
    // Ohne CORS bliebe die Leinwand gesperrt (in der App kommt das Bild direkt von Jellyfin)
    if (isNative || imageId.startsWith('https://')) image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const color = ambientFrom(image).color;
        known.set(imageId, color);
        if (alive) setTint(color);
      } catch {
        // Ohne Farbe bleibt der Kopf schwarz
      }
    };
    image.src = cover(imageId, 64);
    return () => {
      alive = false;
    };
  }, [imageId]);
  return tint;
}
