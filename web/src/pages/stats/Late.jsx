import { useEffect, useState } from 'react';
import Waiting from '../../Waiting.jsx';

// Erst nach einem Moment wahr: Kommen die neuen Zahlen schnell, ändert sich bis dahin nichts am Bild
export function useLate(on, ms = 250) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const timer = setTimeout(() => setLate(true), ms);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [on, ms]);
  return on && late;
}

// Steht bei den alten Zahlen, solange der gewählte Zeitraum noch rechnet; nach langem Warten mit „Erneut versuchen“
export function LateNote({ period, retry }) {
  return (
    <div className="sx-late">
      <Waiting retry={retry}>Musik {period} wird berechnet …</Waiting>
    </div>
  );
}
