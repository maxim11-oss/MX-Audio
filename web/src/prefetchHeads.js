// Köpfe der Lieder vorladen: Der Server legt die ersten 512 KiB eines Liedes auf die Platte (server/headCache.js), damit
// beim Abspielen der Ton nicht auf Jellyfins erstes Byte wartet. Nur am PC (am Handy gibt es keinen Server dafür).
// Ids werden gesammelt, entprellt und je Sitzung nur einmal geschickt; Fehler bleiben still.
import { api, isNative } from './api.js';
import { afterFirstScreen } from './startGate.js';

const DEBOUNCE_MS = 300;
const BATCH = 60;
const ID = /^[0-9a-f]{32}$/;
const sent = new Set();
let pending = new Set();
let timer = null;

function flush() {
  timer = null;
  const ids = [...pending];
  pending = new Set();
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    afterFirstScreen()
      .then(() => api('/music/prefetch', { method: 'POST', body: { ids: batch } }))
      .catch(() => {});
  }
}

// ids: Item-Ids; lokale Titel (local:) und Spotify-Einträge haben keine 32-stellige Jellyfin-Id und fallen heraus
export function prefetchHeads(ids) {
  if (isNative || !ids) return;
  for (const id of ids) {
    if (typeof id !== 'string' || !ID.test(id) || sent.has(id)) continue;
    sent.add(id);
    pending.add(id);
  }
  if (pending.size && !timer) timer = setTimeout(flush, DEBOUNCE_MS);
}
