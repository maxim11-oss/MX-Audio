import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSteered } from '../devices.js';
import { usePulse } from '../live.jsx';
import { useNarrow } from '../narrow.js';
import { usePlayerValue } from '../player/contexts.jsx';
import Farbfeld from './Farbfeld.jsx';
import { useCoverColorsOn } from './useCoverColorsOn.js';

// Licht hinter der App (D-plus, Etappe 2): Das Cover des laufenden Titels liegt als weiches Farbfeld hinter allen Seiten,
// oben am stärksten, nach unten lang auslaufend. Es blendet beim Titelwechsel über, wird bei Pause gedimmt und geht am
// PC kaum merklich mit dem Bass mit. Aussehen und Stärke stehen in licht.css; hier steht nur, was CSS nicht wissen kann.

// Liegt der große Player darüber (html.np-open, PlayerBar.jsx), sieht niemand das Licht: Der Bass ruht so lange
function usePlayerOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setOpen(root.classList.contains('np-open'));
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => watch.disconnect();
  }, []);
  return open;
}

const PULSE_MS = 120;

export default function Licht() {
  const colors = useCoverColorsOn();
  const own = usePlayerValue((p) => p.track?.imageId || null);
  const ownPlaying = usePlayerValue((p) => p.playing);
  const analyser = usePlayerValue((p) => p.analyser);
  // Zeigt die Leiste ein anderes Gerät (MX Connect), gilt dessen Cover, wie in useCoverColors.js
  const steeredImage = useSteered((device) => (device.track ? device.track.imageId || '' : undefined));
  const steeredPlaying = useSteered((device) => (device.track ? Boolean(device.playing) : undefined));
  const imageId = colors ? (steeredImage !== undefined ? steeredImage : own) || null : null;
  const playing = steeredPlaying !== undefined ? steeredPlaying : ownPlaying;
  const narrow = useNarrow();
  const covered = usePlayerOpen();
  const light = useRef(null);
  // Am Handy ruhig: Dort läge die bewegte Fläche unter der ganzen scrollenden Seite. Am PC genügen acht Werte pro Sekunde,
  // dazwischen blendet licht.css über
  usePulse(analyser, Boolean(imageId) && ownPlaying && !narrow && !covered, [light], PULSE_MS);
  return createPortal(
    <div ref={light} className={['licht', imageId && 'farbig', playing && 'spielt'].filter(Boolean).join(' ')}>
      <Farbfeld imageId={imageId} />
    </div>,
    document.body
  );
}
