import { useEffect, useState } from 'react';
import { cover } from './api.js';
import { Icon } from './icons.jsx';
import { IMAGE_CHANGED, imageReady, localImage } from './offline.js';

// eager: sofort laden statt erst beim Scrollen in den Sichtbereich (für das, was gleich im Blick steht)
// Heruntergeladene Cover kommen aus dem Speicher des Handys (offline.js), sonst von Jellyfin
// sync: Bild sofort dekodieren. Das große Cover im Player liegt auf einer bewegten Ebene; mit decoding="async"
// zeigt der Browser dort beim Neuzeichnen kurz den dunklen Grund (das sah wie Blinken aus).
export function Cover({ id, size = 300, className = '', eager = false, sync = false }) {
  const [local, setLocal] = useState(() => localImage(id, size));
  // Kommt eine schärfere Fassung dieses Covers an, wird es neu geholt
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    const onImage = (e) => e.detail === id && setFresh((n) => n + 1);
    window.addEventListener(IMAGE_CHANGED, onImage);
    return () => window.removeEventListener(IMAGE_CHANGED, onImage);
  }, [id]);
  useEffect(() => {
    const now = localImage(id, size);
    setLocal(now);
    if (now) return undefined;
    const job = imageReady(id, size);
    if (!job) return undefined;
    let alive = true;
    job.then((url) => alive && url && setLocal(url));
    return () => {
      alive = false;
    };
  }, [id, size, fresh]);
  const src = local || cover(id, size);
  return src ? (
    <img className={`cover ${className}`} src={src} alt="" loading={eager || local ? 'eager' : 'lazy'} decoding={sync ? 'sync' : 'async'} />
  ) : (
    <span className={`cover cover-empty ${className}`}>
      <Icon name="musik" />
    </span>
  );
}
