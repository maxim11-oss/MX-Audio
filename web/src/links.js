import { createStore } from './createStore.js';
import { socialAct } from './social.js';

// Öffentliche Links zu Songs, Alben und Playlists (social/links.js). Ein älterer Dienst kennt die Route nicht (404):
// Dann bleibt supported false, und die Einstiege erscheinen nicht.
const EMPTY = { supported: null, links: [] };
const store = createStore(EMPTY);

export const useLinks = () => store.use();
export const linksSupported = () => store.get().supported === true;
export const resetLinks = () => store.set(EMPTY);

export async function loadLinks() {
  try {
    const data = await socialAct('/links');
    store.set({ supported: Array.isArray(data?.links), links: data?.links || [] });
  } catch (err) {
    if (err.status === 404) store.set({ supported: false, links: [] });
  }
}

// target: { type: 'track' | 'album' | 'playlist', id }. Liefert { id, url, title, … }
export async function createLink({ type, id }) {
  const { link } = await socialAct('/links', { method: 'POST', body: { type, id }, timeout: 40000 });
  store.set({ supported: true, links: [link, ...store.get().links.filter((one) => one.id !== link.id)] });
  return link;
}

export async function removeLink(id) {
  try {
    await socialAct(`/links/${id}`, { method: 'DELETE' });
  } catch (err) {
    // Schon auf einem anderen Gerät zurückgezogen
    if (err.status !== 404) throw err;
  }
  store.set({ ...store.get(), links: store.get().links.filter((one) => one.id !== id) });
}
