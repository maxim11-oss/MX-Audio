// Selten gebrauchte Seiten, erst bei Bedarf geladen
import { createElement, lazy, memo, useEffect, useState } from 'react';
import { storedText } from '../../player/storage.js';
import { afterFirstScreen } from '../../startGate.js';

// Selten geöffnete Seiten laden erst bei Bedarf und kurz nach dem Start im Leerlauf, damit der erste Klick sofort reagiert
const loadStats = () => import('../Stats.jsx');
const loadSettings = () => import('../Settings.jsx');
const loadSocial = () => import('../Social.jsx');
export const Settings = lazy(loadSettings);
export const Social = lazy(loadSocial);
export const StatsTop = lazy(() => import('../stats/TopPage.jsx'));
// Die Statistik ohne Suspense: React zeigt aufgelöste Suspense-Inhalte frühestens 300 ms nach dem Platzhalter, und die
// Statistik als Startreiter stand deshalb erst dann da (das Laden selbst dauert wenige Millisekunden). Ein gewöhnliches
// Aktualisieren der Ansicht kennt diese Wartezeit nicht. Wer in der Statistik startet, holt den Teil schon beim Laden der App.
let statsView = null;
let statsLoad = null;
const loadStatsView = () => (statsLoad ??= loadStats().then((module) => (statsView = module.default)).catch((err) => {
  statsLoad = null;
  throw err;
}));
if (storedText('musikapp.tab') === 'stats') loadStatsView().catch(() => {});
export const StatsPane = memo(function StatsPane(props) {
  const [View, setView] = useState(() => statsView);
  const [failure, setFailure] = useState(null);
  useEffect(() => {
    if (View) return undefined;
    let alive = true;
    loadStatsView().then((loaded) => alive && setView(() => loaded), (err) => alive && setFailure(err));
    return () => {
      alive = false;
    };
  }, [View]);
  // Fällt die Ansicht aus, fängt sie die Fehlergrenze der Musikseite auf (wie bei lazy)
  if (failure) throw failure;
  return View ? createElement(View, props) : null;
});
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
export const DiscoverShelves = lazy(() => import('../../requests/DiscoverShelves.jsx'));
export const ImportHost = lazy(loadImport);
export const IMPORT_EVENTS = ['app:import-open'];
// Wie in Import.jsx: Das Fenster hört auf dieses Ereignis (Deferred reicht es nach dem Laden noch einmal weiter)
export const openImport = () => window.dispatchEvent(new Event('app:import-open'));
export const loadLibrary = (fresh) => loadImport().then((module) => module.loadLibrary(fresh));

// Nach dem Start einzeln nacheinander im Leerlauf, damit der Start nicht blockiert und der erste Klick sofort reagiert
export function preloadPages() {
  const timers = [];
  [loadStats, () => import('../stats/TopPage.jsx'), loadSettings, loadSocial, loadSpotify, loadRequests, loadImport].forEach((load, i) => {
    const run = () => afterFirstScreen().then(() => load().catch(() => {}));
    timers.push(setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 3000 }) : run()), 2500 + i * 400));
  });
  return () => timers.forEach(clearTimeout);
}
