import { useEffect, useState } from 'react';
import { jf } from './api.js';
import { resolveArtist, tidyArtists } from './artistNames.js';
import { afterFirstScreenDelay } from './startGate.js';
import { plainText } from './util.js';

// Erster Einzelkünstler eines Namens: "Kanye West, Ty Dolla $ign" → "Kanye West" (Zerlegen wie in artistNames.js)
const firstOf = (name) => (name ? tidyArtists([{ id: null, name }])[0]?.name || null : null);
const isGroup = (name) => tidyArtists([{ id: null, name }]).length > 1;

// Kurzinfo zum Künstler aus Jellyfin: Name, Biografie als reiner Text, ob ein Bild da ist.
// Ohne Id (aus einem Sammeleintrag wie "Kanye West, Ty Dolla $ign" gelöster Künstler) wird über den Namen gesucht.
// Gehört die Id selbst zu einem Sammeleintrag (Titel von einer älteren App-Version auf einem anderen Gerät), gilt
// ebenfalls der erste Einzelkünstler. Passt kein Künstler eindeutig, bleibt es bei null.
export function useArtist(id, name) {
  const [artist, setArtist] = useState(null);
  useEffect(() => {
    let alive = true;
    setArtist(null);
    const single = firstOf(name);
    if (!id && !single) return undefined;
    const byName = async () => {
      if (!single || !alive) return null;
      const target = await resolveArtist({ name: single }, jf);
      return target?.type === 'artist' && alive ? { found: target.id, item: await jf(`Items/${target.id}`) } : null;
    };
    afterFirstScreenDelay(150)
      .then(async () => {
        if (!alive) return null;
        if (!id) return byName();
        const item = await jf(`Items/${id}`);
        return item && isGroup(item.Name) && single ? (await byName()) || { found: id, item } : { found: id, item };
      })
      .then((hit) => hit?.item && alive && setArtist({ id: hit.found, name: hit.item.Name, about: plainText(hit.item.Overview), hasImage: Boolean(hit.item.ImageTags?.Primary) }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, name]);
  return artist;
}
