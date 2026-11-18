import { useEffect, useState } from 'react';
import { cover, isNative } from './api.js';
import { ambientFrom } from './player.jsx';

// Die Farbe eines Covers für den Farbverlauf oben auf Album- und Playlistseiten (wie bei Spotify). Dieselbe
// Rechnung wie für den laufenden Titel (ambientFrom in player.jsx); jedes Cover wird nur einmal ausgewertet.
const known = new Map();
// Laufende Auswertungen: Wer dasselbe Cover gleichzeitig will (Vorladen beim Antippen und die Seite selbst),
// teilt sich eine Anfrage
const pending = new Map();

function measure(imageId) {
  if (known.has(imageId)) return Promise.resolve(known.get(imageId));
  if (!pending.has(imageId)) {
    pending.set(
      imageId,
      new Promise((resolve) => {
        const image = new Image();
        // Ohne CORS bliebe die Leinwand gesperrt (in der App kommt das Bild direkt von Jellyfin)
        if (isNative || imageId.startsWith('https://')) image.crossOrigin = 'anonymous';
        image.onload = () => {
          try {
            const color = ambientFrom(image).color;
            known.set(imageId, color);
            resolve(color);
          } catch {
            // Ohne Farbe bleibt der Kopf schwarz
            resolve(null);
          }
        };
        image.onerror = () => resolve(null);
        image.src = cover(imageId, 64);
      }).finally(() => pending.delete(imageId))
    );
  }
  return pending.get(imageId);
}

// Farbe schon beim Antippen einer Karte holen (Music.jsx): Bis die Seite offen ist, steht sie bereit, und der Kopf
// springt nicht von Grau auf Farbe
export function warmTint(imageId) {
  if (imageId) measure(imageId);
}

export function useTint(imageId) {
  const [tint, setTint] = useState(() => (imageId ? known.get(imageId) || null : null));
  useEffect(() => {
    if (!imageId) return setTint(null);
    if (known.has(imageId)) return setTint(known.get(imageId));
    setTint(null);
    let alive = true;
    measure(imageId).then((color) => alive && color && setTint(color));
    return () => {
      alive = false;
    };
  }, [imageId]);
  return tint;
}
