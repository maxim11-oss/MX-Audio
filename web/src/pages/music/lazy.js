// Selten gebrauchte Seiten, erst bei Bedarf geladen
import { lazy, memo } from 'react';

// Selten geöffnete Seiten laden erst bei Bedarf und kurz nach dem Start im Leerlauf, damit der erste Klick sofort reagiert
const loadStats = () => import('../Stats.jsx');
const loadSettings = () => import('../Settings.jsx');
const loadSocial = () => import('../Social.jsx');
export const Settings = lazy(loadSettings);
export const Social = lazy(loadSocial);
export const StatsPane = memo(lazy(loadStats));
// Ebenso selten gebrauchte Teile (je eigene Datei statt im Hauptchunk): Spotify-Ansichten, Anfragen, Last.fm-Vorschläge,
// Freunde, Import. Der große Player lädt in PlayerBar.jsx, die Fenster in App.jsx.
const loadSpotify = () => import('../Spotify.jsx');
const loadRequests = () => import('../Requests.jsx');
const loadLastfm = () => import('../Lastfm.jsx');
export const loadImport = () => import('../Import.jsx');
const named = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })));
export const SpotifyAlbum = named(loadSpotify, 'SpotifyAlbum');
export const SpotifyHome = named(loadSpotify, 'SpotifyHome');
export const SpotifyLiked = named(loadSpotify, 'SpotifyLiked');
export const SpotifyPlaylist = named(loadSpotify, 'SpotifyPlaylist');
export const SpotifySearch = named(loadSpotify, 'SpotifySearch');
export const Requests = lazy(loadRequests);
export const MissingAlbums = named(loadRequests, 'MissingAlbums');
export const Recommendations = named(loadLastfm, 'Recommendations');
export const ImportHost = lazy(loadImport);
export const IMPORT_EVENTS = ['app:import-open'];
// Wie in Import.jsx: Das Fenster hört auf dieses Ereignis (Deferred reicht es nach dem Laden noch einmal weiter)
export const openImport = () => window.dispatchEvent(new Event('app:import-open'));
export const loadLibrary = (fresh) => loadImport().then((module) => module.loadLibrary(fresh));

// Nach dem Start einzeln nacheinander im Leerlauf, damit der Start nicht blockiert und der erste Klick sofort reagiert
export function preloadPages() {
  const timers = [];
  [loadStats, loadSettings, loadSocial, loadSpotify, loadRequests, loadImport].forEach((load, i) => {
    const run = () => load().catch(() => {});
    timers.push(setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 3000 }) : run()), 2500 + i * 400));
  });
  return () => timers.forEach(clearTimeout);
}
