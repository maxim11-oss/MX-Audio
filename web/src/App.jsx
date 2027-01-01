import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { PlayerProvider, usePlayerValue } from './player.jsx';
import PlayerSlot from './PlayerSlot.jsx';
import UpdateNotice from './UpdateNotice.jsx';
import VideoLayer from './VideoLayer.jsx';
import Devices from './Devices.jsx';
import { checkServer, startOffline, useOffline } from './offline.js';
import { isNative } from './api.js';
import { startPinSync } from './pins.js';
import { startTaste } from './taste.js';
import { afterFirstScreen } from './startGate.js';
import Music from './pages/Music.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { touchWide } from './tablet.js';
import Deferred from './Deferred.jsx';
import { WindowButtons } from './TitleBar.jsx';

// Selten gebrauchte Fenster laden erst bei Bedarf und kurz nach dem Start gestaffelt im Leerlauf (Hauptdatei bleibt klein)
const loadPalette = () => import('./Palette.jsx');
const loadPlaylistEditor = () => import('./PlaylistEditor.jsx');
const loadAddSongs = () => import('./AddSongs.jsx');
const Palette = lazy(loadPalette);
const PlaylistEditor = lazy(loadPlaylistEditor);
const AddSongs = lazy(loadAddSongs);
const PLAYLIST_EDIT_EVENTS = ['app:playlist-edit'];
const ADD_SONGS_EVENTS = ['app:playlist-add-songs'];

// Zusatzfenster und Hilfsteile: Fällt eines aus, soll es nur selbst fehlen und nicht die ganze App mitreißen
const Safe = ({ name, children }) => (
  <ErrorBoundary name={name} variant="silent">
    {children}
  </ErrorBoundary>
);

// Im Fenstertitel steht der laufende Titel
function WindowTitle() {
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  useEffect(() => {
    document.title = track && playing ? `${track.name} · ${track.artist}` : 'MX Audio';
  }, [track, playing]);
  return null;
}

// Am Handy klappt die Leiste unten beim Scrollen ein (23.12.2026). Am Tablet bleibt die Leiste oben seit
// 1.12. stehen; HIDE_TABLET_BAR schaltet sie dort wieder dazu.
const HIDE_TABLET_BAR = false;
// Am Handy wie bei Spotify und Apple Music: beim Herunterscrollen rutscht die Leiste unten weg und der
// Mini-Player nach unten, beim Hochscrollen oder oben angekommen kommt sie zurück. Am Tablet (Touch, ab 761 px)
// gilt dieselbe Regel für die Leiste oben (tablet.css). Kleine Bewegungen zählen nicht, damit nichts flackert. Die Klasse wird direkt am Rahmen gesetzt, nicht über den Zustand der App:
// Sonst zeichnete React mitten im Scrollen die ganze Oberfläche neu, nur um eine Klasse zu ändern.
function useHidingNav() {
  const wrap = useRef(null);
  useEffect(() => {
    const element = wrap.current;
    const shell = element?.closest('.shell');
    if (!element || !shell) return undefined;
    const phoneWidth = window.matchMedia('(max-width: 760px)');
    const hides = () => phoneWidth.matches || (HIDE_TABLET_BAR && touchWide());
    let last = element.scrollTop;
    let moved = 0;
    let hidden = false;
    const set = (next) => {
      if (next === hidden) return;
      hidden = next;
      shell.classList.toggle('nav-hidden', next);
    };
    const onScroll = () => {
      const now = element.scrollTop;
      const delta = now - last;
      last = now;
      if (!hides()) return set(false);
      // Ganz oben, oder ein Sprung (Seitenwechsel, Zurück an die alte Stelle, Buchstabenleiste): Die Leiste ist da
      if (now < 40 || Math.abs(delta) > element.clientHeight) {
        moved = 0;
        return set(false);
      }
      // Erst nach ein paar Pixeln in dieselbe Richtung umschalten
      moved = Math.sign(delta) === Math.sign(moved) ? moved + delta : delta;
      if (moved > 24) set(true);
      else if (moved < -24) set(false);
      return undefined;
    };
    // Wer dreht oder die Fenstergröße ändert, bekommt die Leiste zurück, wo sie nicht mehr weichen soll
    const onResize = () => hides() || set(false);
    element.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      element.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return wrap;
}

// Schmale Leiste oben, solange Jellyfin nicht erreichbar ist (unterwegs ohne Heimnetz)
function OfflineBar() {
  const { reachable } = useOffline();
  if (reachable !== false) return null;
  return (
    <div className="offline-bar" role="status">
      {isNative ? 'Offline · Heruntergeladenes spielt weiter' : 'Jellyfin ist nicht erreichbar'}
      <button className="link" onClick={() => checkServer()}>
        Erneut prüfen
      </button>
    </div>
  );
}

export default function App() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => startOffline(), []);
  // Angeheftetes am Jellyfin-Konto: auf jedem Gerät mit demselben Konto gleich
  useEffect(() => startPinSync(), []);
  useEffect(() => startTaste(), []);
  // Nach dem Start einzeln nacheinander im Leerlauf: Schnellsuche (Strg+K soll sofort aufgehen), Playlist-Fenster
  useEffect(() => {
    const timers = [];
    [loadPalette, loadPlaylistEditor, loadAddSongs].forEach((load, i) => {
      // Nie vor dem ersten Bildschirm (startGate.js)
      const run = () => afterFirstScreen().then(() => load().catch(() => {}));
      timers.push(setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 3000 }) : run()), 2000 + i * 500));
    });
    return () => timers.forEach(clearTimeout);
  }, []);

  // Strg+K öffnet die Schnellsuche, ebenso der Eintrag im Menü
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    const onOpen = () => setPaletteOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('app:palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('app:palette', onOpen);
    };
  }, []);

  // Jeder Knopf, der nur ein Symbol zeigt, erklärt sich beim Überfahren: Der Hinweis kommt aus seiner Beschriftung
  useEffect(() => {
    const onOver = (e) => {
      const element = e.target.closest?.('button, a');
      const label = element?.getAttribute('aria-label');
      if (label && !element.title) element.title = label;
    };
    document.addEventListener('mouseover', onOver, { passive: true });
    return () => document.removeEventListener('mouseover', onOver);
  }, []);

  const pageWrap = useHidingNav();

  return (
    <PlayerProvider>
      <Safe name="Fenstertitel">
        <WindowTitle />
      </Safe>
      <Safe name="Offline-Leiste">
        <OfflineBar />
      </Safe>
      <div className="shell">
        {/* Leiste über allem am PC (Pfeile, Start, Suche, Menü); auch sie füllt der Musikbereich */}
        <div className="topbar" id="topbar" />
        {/* Die Seitenleiste füllt der Musikbereich, sobald Jellyfin verbunden ist */}
        <div className="side" id="side" />
        <main className="stage">
          <div className="page-wrap" ref={pageWrap}>
            <ErrorBoundary name="Seite">
              <Music />
            </ErrorBoundary>
          </div>
        </main>
        <ErrorBoundary name="Player" variant="bar">
          <PlayerSlot />
        </ErrorBoundary>
        <Safe name="Video">
          <VideoLayer />
        </Safe>
        {/* Andere Geräte des Kontos sehen und steuern */}
        <Safe name="Geräte">
          <Devices />
        </Safe>
        <Safe name="Update-Hinweis">
          <UpdateNotice />
        </Safe>
        <Safe name="Playlist-Bearbeitung">
          <Deferred load={loadPlaylistEditor} events={PLAYLIST_EDIT_EVENTS}>
            <PlaylistEditor />
          </Deferred>
        </Safe>
        <Safe name="Titel hinzufügen">
          <Deferred load={loadAddSongs} events={ADD_SONGS_EVENTS}>
            <AddSongs />
          </Deferred>
        </Safe>
        {paletteOpen && (
          <Safe name="Schnellsuche">
            <Suspense fallback={null}>
              <Palette onClose={() => setPaletteOpen(false)} />
            </Suspense>
          </Safe>
        )}
      </div>
      {/* Desktop-App: Minimieren, Maximieren, Schließen fest oben rechts (TitleBar.jsx). Muss im Dokument nach der
          Leiste stehen: Electron wertet Zieh- und Klickflächen (-webkit-app-region) in Dokumentreihenfolge aus, und
          die Ziehfläche der Leiste reicht mit ihrem rechten Innenabstand unter die Knöpfe. Stünden sie davor, schluckte sie jeden Klick. */}
      <WindowButtons />
    </PlayerProvider>
  );
}
