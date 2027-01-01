// Die eigenen Anfragen bei Lidarr, ein Stand für alle Ansichten. Geholt wird beim Öffnen einer Ansicht, nach jeder Anfrage
// und im Hintergrund (jetztDaStart.js).
import { useEffect } from 'react';
import { api } from '../api.js';
import { createStore } from '../createStore.js';

const LIVE_MS = 15 * 1000;
const FRESH_MS = 10 * 1000;
export const myRequests = createStore([]);

let loading = null;
let loadedAt = 0;
// Scheitert still: Dann bleibt der letzte Stand stehen. Liefert, ob es geklappt hat
export function loadRequests() {
  loading ??= api('/requests/mine')
    .then(
      (data) => {
        loadedAt = Date.now();
        myRequests.set(data?.requests || []);
        return true;
      },
      () => false
    )
    .finally(() => (loading = null));
  return loading;
}
// Nach einer neuen Anfrage: Ein Abruf, der schon läuft, kennt sie noch nicht
export const reloadRequests = () => Promise.resolve(loading).then(loadRequests);

// live: alle 15 s neu, solange etwas offen und die Seite zu sehen ist
export function useMyRequests(live = false) {
  useEffect(() => {
    if (Date.now() - loadedAt > FRESH_MS) loadRequests();
    if (!live) return undefined;
    const timer = setInterval(() => !document.hidden && myRequests.get().some((entry) => entry.state !== 'here') && loadRequests(), LIVE_MS);
    return () => clearInterval(timer);
  }, [live]);
  return myRequests.use();
}

export const markSeen = (ids) => api('/requests/mine/seen', { method: 'POST', body: { ids } });
export async function dropRequest(id) {
  await api(`/requests/mine/${id}`, { method: 'DELETE' });
  myRequests.set(myRequests.get().filter((entry) => entry.id !== id));
}
