import { useCallback, useEffect, useState } from 'react';
import { PlayerProvider, usePlayer } from './player.jsx';
import PlayerBar from './PlayerBar.jsx';
import Palette from './Palette.jsx';
import Rest from './Rest.jsx';
import UpdateNotice from './UpdateNotice.jsx';
import VideoLayer from './VideoLayer.jsx';
import { checkServer, startOffline, useOffline } from './offline.js';
import Music from './pages/Music.jsx';

// Im Fenstertitel steht der laufende Titel
function WindowTitle() {
  const { track, playing } = usePlayer();
  useEffect(() => {
    document.title = track && playing ? `${track.name} · ${track.artist}` : 'MX Audio';
  }, [track, playing]);
  return null;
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

  // Ruhemodus nach zehn Minuten ohne Eingabe
  useEffect(() => {
    if (resting) return undefined;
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
    const start = () => setResting(true);
    window.addEventListener('app:rest', start);
    return () => window.removeEventListener('app:rest', start);
  }, []);

  return (
    <PlayerProvider>
      <WindowTitle />
      <OfflineBar />
      <div className="shell">
        {/* Die Seitenleiste füllt der Musikbereich, sobald Jellyfin verbunden ist */}
        <div className="side" id="side" />
        <main className="stage">
          <div className="page-wrap">
            <Music />
          </div>
        </main>
        <PlayerBar />
        <VideoLayer />
        <UpdateNotice />
        {paletteOpen && <Palette onClose={() => setPaletteOpen(false)} />}
        {resting && <Rest onWake={wake} />}
      </div>
    </PlayerProvider>
  );
}
