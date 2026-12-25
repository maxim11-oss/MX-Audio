import { useState } from 'react';
import '../../backdrop.css';

// Verlauf hinter dem Kopf in der Farbe eines Covers. Wechselt die Farbe (anderer Zeitraum, Ich/Freunde), blendet die
// neue über die alte: Beide liegen kurz übereinander, bewegt wird nur die Deckkraft.
export function Backdrop({ color }) {
  const [pair, setPair] = useState([null, color]);
  if (color !== pair[1]) setPair([pair[1], color]);
  const [old, now] = pair;
  return (
    <>
      {old && <i key={old} className="sx-backdrop out" style={{ '--sx-tint': old }} aria-hidden="true" />}
      {now && <i key={now} className="sx-backdrop" style={{ '--sx-tint': now }} aria-hidden="true" />}
    </>
  );
}
