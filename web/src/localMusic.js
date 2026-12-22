import { useEffect, useState } from 'react';
import { api, isNative } from './api.js';

// ── Lokale Musik (nur am PC) ─────────────────────────────────
// Musik aus Ordnern auf diesem Rechner (server/localMusic.js). Die Titel spielen über den eingebauten Server
// (streamUrl und cover in api.js erkennen die Kennung "local:…"); Jellyfin weiß nichts von ihnen. Deshalb gibt es
// für sie keine Favoriten, kein Radio, keine Playlists und kein Umziehen auf ein anderes Gerät.

export const localAvailable = !isNative;
const CHANGED = 'app:local-music';
const EMPTY = { folders: [], tracks: [], scanning: false, scannedAt: null };

let state = null;
let loading = null;
function publish(next) {
  state = next;
  window.dispatchEvent(new CustomEvent(CHANGED));
  return next;
}

export function loadLocal() {
  if (!localAvailable) return Promise.resolve(EMPTY);
  loading ??= api('/local')
    .then(publish)
    .finally(() => {
      loading = null;
    });
  return loading;
}

// Solange eingelesen wird: nur fragen, ob es fertig ist. Die Titel wechseln erst am Ende; die ganze Liste alle zwei
// Sekunden zu holen, wären bei großen Ordnern jedes Mal mehrere MB.
async function pollLocal() {
  const { scanning } = await api('/local/status');
  if (!scanning) await loadLocal();
}

// Stand für Ansichten; lädt beim ersten Mal und, sobald ein Einlesen fertig ist, neu
export function useLocalMusic() {
  const [, tick] = useState(0);
  const [error, setError] = useState(null);
  useEffect(() => {
    const update = () => tick((n) => n + 1);
    window.addEventListener(CHANGED, update);
    if (localAvailable && !state) loadLocal().catch((err) => setError(err.message));
    return () => window.removeEventListener(CHANGED, update);
  }, []);
  const scanning = Boolean(state?.scanning);
  useEffect(() => {
    if (!scanning) return undefined;
    const timer = setInterval(() => pollLocal().catch(() => {}), 2000);
    return () => clearInterval(timer);
  }, [scanning]);
  return { local: state, error };
}

const send = (path, body) => api(path, { method: 'POST', body }).then(publish);
export const addLocalFolder = (path) => send('/local/folders', { path });
export const removeLocalFolder = (path) => send('/local/folders/remove', { path });
export const rescanLocal = () => send('/local/rescan', {});
// Neu einlesen, wenn das letzte Mal länger als eine Minute her ist (beim Öffnen von „Lokale Musik“)
export function refreshLocal() {
  if (!localAvailable || !state?.folders?.length || state.scanning) return;
  if (state.scannedAt && Date.now() - state.scannedAt < 60 * 1000) return;
  rescanLocal().catch(() => {});
}
// Im Programmfenster der Ordner-Dialog des Systems; im Browser (Entwicklung) gibt es den nicht
export const canPickFolder = () => typeof window.mxWindow?.pickFolder === 'function';
export const pickFolder = () => window.mxWindow.pickFolder();

// Die Liste zeichnet Jellyfin-Einträge (TrackList in Music.jsx); toTrack macht daraus Titel mit local: true
export function localItems(tracks) {
  return tracks
    .filter((t) => t.playable !== false)
    .map((t) => ({
      Id: `local:${t.id}`,
      Name: t.title,
      Artists: t.artists || [],
      AlbumArtist: t.albumArtist || '',
      Album: t.album || '',
      IndexNumber: t.track ?? undefined,
      ParentIndexNumber: t.disc ?? undefined,
      ...(t.picture ? { ImageTags: { Primary: 'lokal' } } : {}),
      RunTimeTicks: (t.durationMs || 0) * 10000,
      UserData: {},
      local: true,
    }))
    .sort(
      (a, b) =>
        a.AlbumArtist.localeCompare(b.AlbumArtist, 'de', { sensitivity: 'base' }) ||
        a.Album.localeCompare(b.Album, 'de', { sensitivity: 'base' }) ||
        (a.ParentIndexNumber ?? 1) - (b.ParentIndexNumber ?? 1) ||
        (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0) ||
        a.Name.localeCompare(b.Name, 'de')
    );
}
