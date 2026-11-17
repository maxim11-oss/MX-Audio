import { useEffect, useState } from 'react';
import { isNative } from './api.js';

// Tablet: Android-App auf einem Gerät, dessen kürzere Bildschirmseite mindestens 600 CSS-px misst (Xiaomi Pad:
// 950 px), oder im Browser ein Touch-Bildschirm (grober Zeiger) mit PC-Breite. Das Tablet bekommt das PC-Layout
// (ab 761 px), aber mit Fingerbedienung; Handy-Breite (bis 760 px) bleibt davon unberührt.
const BROWSER = '(pointer: coarse) and (min-width: 761px)';

export function isTablet() {
  if (isNative) return Math.min(window.screen.width, window.screen.height) >= 600;
  return window.matchMedia(BROWSER).matches;
}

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
