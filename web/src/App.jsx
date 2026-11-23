import { useCallback, useEffect, useRef, useState } from 'react';
import { PlayerProvider, usePlayer } from './player.jsx';
import PlayerBar from './PlayerBar.jsx';
import Palette from './Palette.jsx';
import Rest from './Rest.jsx';
import UpdateNotice from './UpdateNotice.jsx';
import PlaylistEditor from './PlaylistEditor.jsx';
import AddSongs from './AddSongs.jsx';
import VideoLayer from './VideoLayer.jsx';
import Devices from './Devices.jsx';
import { checkServer, startOffline, useOffline } from './offline.js';
import Music from './pages/Music.jsx';
import { isNative } from './api.js';
import ErrorBoundary from './ErrorBoundary.jsx';
import { touchWide } from './tablet.js';

// Zusatzfenster und Hilfsteile: Fällt eines aus, soll es nur selbst fehlen und nicht die ganze App mitreißen
const Safe = ({ name, children }) => (
  <ErrorBoundary name={name} variant="silent">
    {children}
  </ErrorBoundary>
);

// Handy: Android-App oder schmales Fenster (gleiche Grenze wie narrow.js). Das Tablet (Android-App, PC-Layout)
// zählt bewusst dazu: Es hat wie das Handy keinen Ruhemodus (Maxims Wunsch).
const phone = () => isNative || window.matchMedia('(max-width: 760px)').matches;

// Im Fenstertitel steht der laufende Titel
function WindowTitle() {
  const { track, playing } = usePlayer();
  useEffect(() => {
    document.title = track && playing ? `${track.name} · ${track.artist}` : 'MX Audio';
  }, [track, playing]);
  return null;
}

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
    const hides = () => phoneWidth.matches || touchWide();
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
      if (now < 40) {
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
      Offline · Heruntergeladenes spielt weiter
      <button className="link" onClick={() => checkServer()}>
        Erneut prüfen
      </button>
    </div>
  );
}

export default function App() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [resting, setResting] = useState(false);
  const wake = useCallback(() => setResting(false), []);
  useEffect(() => startOffline(), []);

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

  // Ruhemodus nach zehn Minuten ohne Eingabe; nur am PC, am Handy gibt es ihn nicht (Maxims Wunsch)
  useEffect(() => {
    if (resting || phone()) return undefined;
    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        let enabled = true;
        try {
          enabled = localStorage.getItem('musikapp.rest') !== 'off';
        } catch {
          // Ohne Speicher gilt die Voreinstellung
        }
        if (enabled && !document.hidden && !document.querySelector('dialog[open]')) setResting(true);
      }, 10 * 60 * 1000);
    };
    arm();
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((name) => window.addEventListener(name, arm, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, arm));
    };
  }, [resting]);
  useEffect(() => {
    const start = () => {
      if (!phone()) setResting(true);
    };
    window.addEventListener('app:rest', start);
    return () => window.removeEventListener('app:rest', start);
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
          <PlayerBar />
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
          <PlaylistEditor />
        </Safe>
        <Safe name="Songs hinzufügen">
          <AddSongs />
        </Safe>
        {paletteOpen && (
          <Safe name="Schnellsuche">
            <Palette onClose={() => setPaletteOpen(false)} />
          </Safe>
        )}
        {resting && <Rest onWake={wake} />}
      </div>
    </PlayerProvider>
  );
}
