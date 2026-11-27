// Zugang zum Vergleichsdienst (Ordner social/), der neben Jellyfin läuft. Die App sucht ihn selbst: unter
// der Jellyfin-Adresse mit dem Pfad /musikapp-social (Reverse Proxy) oder am selben Rechner auf Port 4320.
// Dorthin geht der eigene Jellyfin-Zugang, also nur an den Rechner, bei dem man ohnehin angemeldet ist.
//
// Der Dienst meldet in /health seine Version. Ab Version 6 mit social:true kennt er Freunde, Chat und Profile
// (/v1/*); available() sagt, ob das der Fall ist. Ältere Dienste laufen für Vergleich und Geräte unverändert weiter.
export function createSocial(store, base) {
  let found = null; // { base, url, social, until }

  async function probe(url) {
    try {
      const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const health = await res.json();
      if (health.service !== 'musikapp-social') return null;
      return { url, social: Number(health.version) >= 6 && health.social === true };
    } catch {
      return null;
    }
  }

  async function locate() {
    const server = base();
    if (!server || !URL.canParse(server)) return null;
    if (found && found.base === server && Date.now() < found.until) return found;
    const { protocol, hostname } = new URL(server);
    const hits = (await Promise.all([probe(`${server}/musikapp-social`), probe(`${protocol}//${hostname}:4320`)])).filter(Boolean);
    // Ein Dienst mit Freunde-Funktion hat Vorrang vor einem älteren
    const hit = hits.find((candidate) => candidate.social) || hits[0] || null;
    // Ohne Fund bald wieder nachsehen: Der Dienst kann gerade erst eingerichtet worden sein
    found = { base: server, url: hit?.url || null, social: Boolean(hit?.social), until: Date.now() + (hit ? 10 * 60 * 1000 : 60 * 1000) };
    return found;
  }

  // Liefert null, wenn es den Dienst nicht gibt
  async function call(pathname, { method = 'GET', body, timeout = 30000 } = {}) {
    const url = (await locate())?.url;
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

  // Ob der Dienst Freunde, Chat und Profile kann (Version 6 oder neuer mit social:true)
  async function available() {
    return Boolean((await locate())?.social && store.data.jellyfin?.token);
  }

  // Reicht eine Anfrage an /v1/* unverändert durch und liefert Status, JSON und Retry-After (Sekunden) zurück,
  // auch bei Fehlerstatus. null: Dienst fehlt, ist zu alt oder es gibt keine Anmeldung. Wirft nur, wenn der
  // Dienst nicht antwortet.
  async function forward(pathname, { method = 'GET', body, timeout = 30000 } = {}) {
    if (!(await available())) return null;
    const url = (await locate()).url;
    let res;
    try {
      res = await fetch(url + pathname, {
        method,
        headers: { Authorization: `Bearer ${store.data.jellyfin.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      found = null;
      throw new Error('Der Vergleichsdienst antwortet nicht.');
    }
    const data = await res.json().catch(() => null);
    return { status: res.status, data, retryAfter: res.headers.get('retry-after') };
  }

  // Eine Datei roh an den Dienst weiterreichen (stream: die laufende Anfrage der Oberfläche). Liefert Status und
  // JSON, null ohne Dienst oder Anmeldung. Große Dateien dürfen eine Viertelstunde brauchen.
  async function upload(name, stream, length) {
    const url = (await locate())?.url;
    const token = store.data.jellyfin?.token;
    if (!url || !token) return null;
    let res;
    try {
      // review=1: Der Dienst behält die Datei, bis Künstler, Album und Titel bestätigt sind. Ein älterer Dienst
      // überliest das und legt sie gleich ab.
      res = await fetch(`${url}/upload?name=${encodeURIComponent(name)}&review=1`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'Content-Length': String(length) },
        body: stream,
        duplex: 'half',
        signal: AbortSignal.timeout(15 * 60 * 1000),
      });
    } catch {
      found = null;
      throw new Error('Der Upload ist abgebrochen.');
    }
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  return { call, available, forward, upload };
}
