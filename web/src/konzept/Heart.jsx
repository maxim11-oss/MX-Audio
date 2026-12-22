import { useEffect, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';
import { justLiked } from './liked.js';

// Herz der Favoriten-Knöpfe (D-plus, 21.12.2026). Wird ein Titel gerade eben zum Favoriten, springt das Herz kurz
// an und ein feiner Ring läuft aus (plus.css, .heart-pop). Schon gelikte Titel erscheinen ruhig, auch nach einem
// Titelwechsel und wenn die Favoritenliste erst später lädt (liked.js). id: der Titel, zu dem das Herz gehört.
export function Heart({ on, id, size }) {
  const was = useRef(on);
  const [pop, setPop] = useState(0);
  useEffect(() => {
    if (on && !was.current && justLiked(id)) setPop((n) => n + 1);
    was.current = on;
  }, [on, id]);
  // Der Schlüssel startet die Animation bei jedem neuen Like von vorn
  return (
    <span className={pop ? 'heart-icon heart-pop' : 'heart-icon'} key={pop}>
      <Icon name={on ? 'heart-full' : 'heart'} size={size} />
    </span>
  );
}
