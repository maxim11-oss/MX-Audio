import { useState } from 'react';
import { Cover } from './Cover.jsx';
import { Avatar } from './ShareSheet.jsx';
import { useTint } from './tint.js';

// Kleine Teile, die mehrere Stellen rund um Freunde und Statistik brauchen

// Zahl der ungelesenen Nachrichten; ohne welche steht nichts da
export const UnreadBadge = ({ n }) =>
  n > 0 && (
    <b className="soc-count" aria-label={`${n} ungelesen`}>
      {n > 99 ? '99+' : n}
    </b>
  );

// Profilbild, mit grünem Ring, solange Musik läuft (live). item: der Titel, dessen Cover klein daran sitzt; ohne item keins
export const LiveFace = ({ id, name, live, item }) => (
  <span className={live ? 'soc-face live' : 'soc-face'}>
    <Avatar id={id} name={name} />
    {item && <Cover key={item.id} id={item.hasImage ? item.albumId : null} size={96} className="soc-face-cover" />}
  </span>
);

// Wie useTint, aber die alte Farbe bleibt stehen, bis die des neuen Covers gemessen ist (sonst blitzte der Kopf kurz
// schwarz auf). Ohne Bild gibt es keine Farbe.
export function useSteadyTint(imageId) {
  const measured = useTint(imageId);
  const [tint, setTint] = useState(measured);
  if ((measured || !imageId) && tint !== measured) setTint(measured);
  return tint;
}
