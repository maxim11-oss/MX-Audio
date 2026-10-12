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
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await request(path, method, body);
  } catch {
    throw new ApiError('Die App antwortet nicht.', 0);
  }
  const { status, data } = res;
  if (status < 200 || status > 299) {
    if (status === 401) window.dispatchEvent(new Event(path.startsWith('/music') ? 'app:jellyfin-rejected' : 'app:signed-out'));
    throw new ApiError(data?.error || `Fehler ${status}`, status);
  }
  return data;
}

// Jellyfin-Abfragen laufen über den eingebauten Server; userId=me setzt der Server ein
export const jf = (path, params = {}) => api(`/music/jf/${path}?${new URLSearchParams({ userId: 'me', ...params })}`);

export const cover = (id, size = 300) => {
  if (!id) return null;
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
