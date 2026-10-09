// Zugang zum Vergleichsdienst (Ordner social/), der neben Jellyfin läuft. Die App sucht ihn selbst: unter
// der Jellyfin-Adresse mit dem Pfad /musikapp-social (Reverse Proxy) oder am selben Rechner auf Port 4320.
// Dorthin geht der eigene Jellyfin-Zugang, also nur an den Rechner, bei dem man ohnehin angemeldet ist.
export function createSocial(store, base) {
  let found = null; // { base, url, until }

  async function probe(url) {
    try {
      const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(3000) });
      return res.ok && (await res.json()).service === 'musikapp-social' ? url : null;
    } catch {
      return null;
    }
  }

  async function locate() {
    const server = base();
    if (!server || !URL.canParse(server)) return null;
    if (found && found.base === server && Date.now() < found.until) return found.url;
    const { protocol, hostname } = new URL(server);
    const hits = await Promise.all([probe(`${server}/musikapp-social`), probe(`${protocol}//${hostname}:4320`)]);
    const url = hits.find(Boolean) || null;
    // Ohne Fund bald wieder nachsehen: Der Dienst kann gerade erst eingerichtet worden sein
    found = { base: server, url, until: Date.now() + (url ? 10 * 60 * 1000 : 60 * 1000) };
    return url;
  }

  // Liefert null, wenn es den Dienst nicht gibt
  async function call(pathname, { method = 'GET', body, timeout = 30000 } = {}) {
    const url = await locate();
    const token = store.data.jellyfin?.token;
    if (!url || !token) return null;
    let res;
    try {
      res = await fetch(url + pathname, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      found = null;
      throw new Error('Der Vergleichsdienst antwortet nicht.');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error(data?.error || `Der Vergleichsdienst meldet Fehler ${res.status}.`), { status: res.status });
    return data;
  }

  return { call };
}
