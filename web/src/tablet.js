import { useEffect, useState } from 'react';
import { isNative } from './api.js';
import { isNarrow } from './narrow.js';

// Tablet: Android-App auf einem Gerät, dessen kürzere Bildschirmseite mindestens 600 CSS-px misst (Xiaomi Pad:
// 950 px), oder im Browser ein Touch-Bildschirm (grober Zeiger) mit PC-Breite. Das Tablet bekommt das PC-Layout
// (ab 761 px), aber mit Fingerbedienung; Handy-Breite (bis 760 px) bleibt davon unberührt.
const BROWSER = '(pointer: coarse) and (min-width: 761px)';

// Nur in der Entwicklungsfassung: localStorage['musikapp.forceTablet'] = '1' lässt die Vorschau im Desktop-Browser
// wie ein Tablet arbeiten (dort fehlt pointer: coarse). In der gebauten App gibt es das nicht.
function forced() {
  if (!import.meta.env.DEV) return false;
  try {
    return localStorage.getItem('musikapp.forceTablet') === '1';
  } catch {
    return false;
  }
}

export function isTablet() {
  if (forced()) return true;
  if (isNative) return Math.min(window.screen.width, window.screen.height) >= 600;
  return window.matchMedia(BROWSER).matches;
}

// Touch-Tablet im PC-Layout: html.touch (main.jsx) UND ab 761 px Breite. Das Handy (bis 760 px) und der PC mit
// Maus (ohne html.touch) fallen heraus. Die Klasse html.touch lässt sich in der Vorschau per Konsole setzen:
// document.documentElement.classList.add('touch')
export function touchWide() {
  return document.documentElement.classList.contains('touch') && window.matchMedia('(min-width: 761px)').matches;
}

// Bedienung mit dem Finger: Handy-Breite oder Touch-Gerät. Nur der PC mit Maus fällt heraus.
export const handheld = () => isNarrow() || document.documentElement.classList.contains('touch');

// Hochformat am Touch-Tablet (html.touch, 761 bis 1180 px): Die rechte Spalte („Läuft gerade“, Songtext, Warteschlange)
// liegt dort als Fläche über dem Inhalt (tablet.css) und nimmt der Bibliothek links keinen Platz weg.
export const overlayPanel = () => touchWide() && window.matchMedia('(max-width: 1180px)').matches;

// Wie isTablet(), aber die Oberfläche zeichnet sich neu, wenn sich die Breite ändert (Browser, Drehen)
export function useTablet() {
  const [tablet, setTablet] = useState(isTablet);
  useEffect(() => {
    const list = window.matchMedia(BROWSER);
    const update = () => setTablet(isTablet());
    list.addEventListener('change', update);
    window.addEventListener('orientationchange', update);
    return () => {
      list.removeEventListener('change', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return tablet;
}
