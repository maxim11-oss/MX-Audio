import { jellyfinSession } from './native/files.js';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// In der Android-App (Capacitor) gibt es keinen eingebauten Server: Der Server-Teil läuft dort in der
// Oberfläche mit, und Bilder und Musik kommen direkt von Jellyfin
export const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
let nativeServer = null;
const localServer = () => (nativeServer ??= import('./native/server.js'));

async function request(path, method, body) {
  if (isNative) {
    const { handle } = await localServer();
    return handle(method, path, body);
  }
  // Ohne Zeitgrenze bliebe eine Ansicht bei einem hängenden Server für immer auf "Lädt …" stehen
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const TIMEOUT = 45000;
// Was los ist und was hilft, wenn der Server selbst keinen Text mitliefert
function describe(status) {
  if (status === 404) return 'Das gibt es auf dem Server nicht (mehr).';
  if (status === 429) return 'Zu viele Anfragen auf einmal. Warte kurz und versuch es erneut.';
  if (status === 502 || status === 503 || status === 504) return 'Jellyfin ist gerade nicht erreichbar. Läuft der Server?';
  if (status >= 500) return `Der Server meldet einen Fehler (${status}). Versuch es gleich noch einmal.`;
  return `Das hat nicht geklappt (Fehler ${status}).`;
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await request(path, method, body);
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new ApiError('Der Server braucht zu lange für eine Antwort.', 0);
    throw new ApiError(navigator.onLine === false ? 'Keine Verbindung zum Netzwerk.' : 'Die App antwortet nicht.', 0);
  }
  const { status, data } = res;
  if (status < 200 || status > 299) {
    if (status === 401) window.dispatchEvent(new Event(path.startsWith('/music') ? 'app:jellyfin-rejected' : 'app:signed-out'));
    throw new ApiError(data?.error || describe(status), status);
  }
  return data;
}

// Jellyfin-Abfragen laufen über den eingebauten Server; userId=me setzt der Server ein
export const jf = (path, params = {}) => api(`/music/jf/${path}?${new URLSearchParams({ userId: 'me', ...params })}`);

// Spotify liefert Albumcover in drei Größen (64, 300 und 640 Pixel); die Kennung in der Adresse wählt sie aus
const spotifyCover = (url, size) => url.replace(/(\/image\/ab67616d0000)(?:b273|1e02|4851)/, (all, head) => head + (size <= 64 ? '4851' : size <= 300 ? '1e02' : 'b273'));

export const cover = (id, size = 300) => {
  if (!id) return null;
  // Bei Spotify-Titeln ist die Kennung des Bildes schon seine Adresse
  if (id.startsWith('https://')) return spotifyCover(id, size);
  const query = `fillWidth=${size}&fillHeight=${size}&quality=90`;
  if (!isNative) return `/api/music/jf/Items/${id}/Images/Primary?${query}`;
  const session = jellyfinSession();
  return session ? `${session.server}/Items/${id}/Images/Primary?${query}` : null;
};

export const streamUrl = (id) => {
  if (!isNative) return `/api/music/jf/Audio/${id}/stream?static=true`;
  const session = jellyfinSession();
  return session ? `${session.server}/Audio/${id}/stream?static=true&api_key=${encodeURIComponent(session.token)}` : '';
};
