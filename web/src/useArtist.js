import { useEffect, useState } from 'react';
import { jf } from './api.js';
import { afterFirstScreenDelay } from './startGate.js';
import { plainText } from './util.js';

// Kurzinfo zum Künstler aus Jellyfin: Name, Biografie als reiner Text, ob ein Bild da ist
export function useArtist(id) {
  const [artist, setArtist] = useState(null);
  useEffect(() => {
    let alive = true;
    setArtist(null);
    if (!id) return undefined;
    afterFirstScreenDelay(150)
      .then(() => alive && jf(`Items/${id}`))
      .then((item) => item && alive && setArtist({ id, name: item.Name, about: plainText(item.Overview), hasImage: Boolean(item.ImageTags?.Primary) }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id]);
  return artist;
}
