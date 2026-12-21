import { useEffect, useState } from 'react';
import { coverColorsOn } from '../theme.js';

// Einstellung „Farben aus dem Cover“ (Einstellungen → Darstellung), folgt dem Schalter sofort
export function useCoverColorsOn() {
  const [on, setOn] = useState(coverColorsOn);
  useEffect(() => {
    const changed = (event) => setOn(event.detail);
    window.addEventListener('app:cover-colors', changed);
    return () => window.removeEventListener('app:cover-colors', changed);
  }, []);
  return on;
}
