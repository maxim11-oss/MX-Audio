// Zugang zum Vergleichsdienst (Ordner social/), der neben Jellyfin läuft. Die App sucht ihn selbst: unter
// der Jellyfin-Adresse mit dem Pfad /musikapp-social (Reverse Proxy) oder am selben Rechner auf Port 4320.
// Dorthin geht der eigene Jellyfin-Zugang, also nur an den Rechner, bei dem man ohnehin angemeldet ist. Der Weg über
// den Pfad hat Vorrang, wenn beide antworten. Port 4320 (immer derselbe Host wie die Jellyfin-Adresse, unverschlüsselt)
// gilt nur bei einer http-Jellyfin-Adresse. Eine https-Adresse fällt nie auf Klartext zurück, auch nicht bei Namen
// im Heimnetz (.local, ohne Punkt): Die löst in einem fremden WLAN jeder auf, und dorthin ginge der Jellyfin-Zugang.
// Weiterleitungen werden nie befolgt.
//
// Der Dienst meldet in /health seine Version. Ab Version 6 mit social:true kennt er Freunde, Chat und Profile
// (/v1/*); available() sagt, ob das der Fall ist. Ältere Dienste laufen für Vergleich und Geräte unverändert weiter.
// Adresse im Heimnetz: private IPv4-Bereiche, Loopback, lokales IPv6, Namen ohne Punkt oder auf .local/.lan/.home.arpa/.internal
export function isLanHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (host.includes(':')) return host === '::1' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host);
  return !host.includes('.') || /\.(local|lan|home\.arpa|internal)$/.test(host);
}

export function createSocial(store, base, { directPort = 4320 } = {}) {
  let found = null; // { base, url, social, until }
  let lastGood = null; // Jellyfin-Adresse, unter der es den Dienst schon gab
  let searching = null; // { base, job }: gleichzeitige Anfragen suchen gemeinsam

  async function probe(url) {
    try {
      const res = await fetch(`${url}/health`, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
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
    if (searching?.base !== server) {
      const entry = { base: server, job: search(server).finally(() => searching === entry && (searching = null)) };
      searching = entry;
    }
    return searching.job;
  }

  async function search(server) {
    const { protocol, hostname } = new URL(server);
    // Direkt (Port 4320, derselbe Host) nur bei http: bei https wäre es ein Rückfall auf Klartext
    const candidates = [`${server}/musikapp-social`];
    if (protocol === 'http:') candidates.push(`http://${hostname}:${directPort}`);
    const hits = await Promise.all(candidates.map(probe));
    // Der Proxy-Weg hat Vorrang, wenn er antwortet; sonst der direkte
    const hit = hits.find(Boolean) || null;
    if (hit) lastGood = server;
    // Ohne Fund bald wieder nachsehen: Der Dienst kann gerade erst eingerichtet worden sein. Gab es ihn hier schon, war
    // es nur ein Aussetzer (Funkloch, Neustart): dann fallen Freunde, Statistik und Connect nicht eine Minute aus.
    const result = { base: server, url: hit?.url || null, social: Boolean(hit?.social), until: Date.now() + (hit ? 10 * 60 * 1000 : lastGood === server ? 5 * 1000 : 60 * 1000) };
    if (base() === server) found = result;
    return result;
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
        redirect: 'manual',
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
        redirect: 'manual',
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
        redirect: 'manual',
        signal: AbortSignal.timeout(15 * 60 * 1000),
      });
    } catch {
      found = null;
      throw new Error('Der Upload ist abgebrochen.');
    }
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  // Adresse und Zugang für einen Befehl, den die Android-App im Hintergrund selbst schickt (Lautstärketasten bei
  // MX Connect, VolumeKeysPlugin.java). null ohne Dienst oder Anmeldung.
  async function direct(pathname) {
    const url = (await locate())?.url;
    const token = store.data.jellyfin?.token;
    return url && token ? { url: url + pathname, token } : null;
  }

  return { call, available, forward, upload, direct };
}
