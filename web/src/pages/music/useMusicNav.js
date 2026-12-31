// Gewählter Reiter und Regal der Musikseite (vom letzten Mal gemerkt) sowie die Plätze der Seitenleiste und der
// Leiste oben am PC. Die Reihenfolge der Effekte ist dieselbe wie vorher in Music().
import { useEffect, useLayoutEffect, useState } from 'react';
import { isNative } from '../../api.js';
import { storeText } from '../../player/storage.js';
import { handheld, touchWide } from '../../tablet.js';
import { useWindowFrame } from '../../TitleBar.jsx';
import { SHELVES, SIDEBAR, TABS } from './nav.js';
import { remembered } from './shared.jsx';

export function useMusicNav(narrow, ownLibrary) {
  // Reiter und Regal vom letzten Mal
  const [tab, setTab] = useState(() => remembered('musikapp.tab', isNative ? [...TABS, ['search']] : [...TABS, ['spotify'], ['search']], 'discover'));
  // Auf Handy und Tablet beginnt die Bibliothek wie bei Spotify ohne gewählten Chip ("all"); am PC beim letzten Regal
  const [shelf, setShelf] = useState(() => (handheld() ? 'all' : remembered('musikapp.shelf', SHELVES, 'albums')));
  useEffect(() => storeText('musikapp.tab', tab), [tab]);
  // Den Bereich Suche gibt es nur auf dem Handy; am PC steht das Suchfeld immer oben
  useEffect(() => {
    if (!narrow && tab === 'search') setTab('discover');
  }, [narrow, tab]);
  useEffect(() => {
    if (shelf !== 'all') storeText('musikapp.shelf', shelf);
  }, [shelf]);
  // Die gemischte Ansicht gibt es nur auf Handy und Tablet
  useEffect(() => {
    if (!ownLibrary && shelf === 'all') setShelf(remembered('musikapp.shelf', SHELVES, 'albums'));
  }, [ownLibrary, shelf]);
  return { tab, setTab, shelf, setShelf };
}

export function useSidebar(narrow) {
  const [sidebar, setSidebar] = useState(() => remembered('musikapp.sidebar', SIDEBAR, 'shown'));
  useEffect(() => storeText('musikapp.sidebar', sidebar), [sidebar]);
  const [side, setSide] = useState(null);
  useEffect(() => setSide(document.getElementById('side')), []);
  // Tablet (Touch, ab 761 px): Die Bibliothek steht dauerhaft ausgeklappt als feste Spalte; einklappen gibt es dort nicht
  // (SideGrip.jsx ändert nur die Breite). Der gemerkte Zustand (sidebar) gilt nur am PC.
  const locked = !narrow && touchWide();
  // Platz für die Leiste über allem am PC (App.jsx)
  const [topbar, setTopbar] = useState(null);
  // Vor dem ersten Zeichnen: Sonst steht die Leiste ein Bild lang leer da und schiebt danach alles 57 px nach unten
  useLayoutEffect(() => setTopbar(document.getElementById('topbar')), []);
  // Windows-App: Leiste und Fensterknöpfe in einer Zeile (TitleBar.jsx)
  useWindowFrame();
  return { sidebar, setSidebar, side, locked, topbar };
}
