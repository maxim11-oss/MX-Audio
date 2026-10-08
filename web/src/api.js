export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Die App antwortet nicht.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event(path.startsWith('/music') ? 'hub:jellyfin-rejected' : 'hub:signed-out'));
    throw new ApiError(data?.error || `Fehler ${res.status}`, res.status);
  }
  return data;
}

// Jellyfin-Abfragen laufen über den eingebauten Server; userId=me setzt der Server ein
export const jf = (path, params = {}) => api(`/music/jf/${path}?${new URLSearchParams({ userId: 'me', ...params })}`);

export const cover = (id, size = 300) =>
  id ? `/api/music/jf/Items/${id}/Images/Primary?fillWidth=${size}&fillHeight=${size}&quality=90` : null;

export const streamUrl = (id) => `/api/music/jf/Audio/${id}/stream?static=true`;
