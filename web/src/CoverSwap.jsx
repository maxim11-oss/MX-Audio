import { useEffect, useRef, useState } from 'react';
import { cover } from './api.js';
import { Icon } from './icons.jsx';
import { IMAGE_CHANGED, imageReady, localImage } from './offline.js';
import './cover-swap.css';

// Cover für Stellen, an denen beim Titelwechsel ein anderes Bild erscheint (Player-Leiste, „Läuft gerade“).
// Vorher entstand dort mit jedem Titel ein neues <img>: leer, bis das Bild geladen und dekodiert war, dann
// sprang es hinein. Jetzt bleibt das alte Bild stehen, das neue wird im Hintergrund geladen und dekodiert und
// blendet erst dann darüber. Erst nach dem Überblenden verschwindet das alte.

// Bilder, die schon einmal fertig dekodiert wurden: die zeigt der Browser sofort, ohne zu warten
const ready = new Set();

// Fertig laden und dekodieren, ohne etwas anzuzeigen. Gibt nach spätestens 1,5 s trotzdem frei,
// damit ein langsamer Server das alte Cover nicht ewig stehen lässt.
function prepare(src) {
  if (ready.has(src)) return Promise.resolve();
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.src = src;
    const done = () => {
      ready.add(src);
      resolve();
    };
    const timer = setTimeout(resolve, 1500);
    const finish = () => {
      clearTimeout(timer);
      done();
    };
    if (image.decode) image.decode().then(finish, finish);
    else {
      image.onload = finish;
      image.onerror = finish;
    }
  });
}

// Vorab wärmen (z. B. das Cover des nächsten Titels), damit der Wechsel ohne Wartezeit läuft
export function warmCover(id, size) {
  const src = id && (localImage(id, size) || cover(id, size));
  if (src) prepare(src);
}

function useCoverSrc(id, size) {
  const [local, setLocal] = useState(() => localImage(id, size));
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
  return local || cover(id, size);
}

export function CoverSwap({ id, size = 300, className = '' }) {
  const src = useCoverSrc(id, size);
  // Ebenen: die letzte ist die oberste. Meist eine, beim Überblenden zwei.
  const [layers, setLayers] = useState(() => (src ? [{ src, n: 0 }] : []));
  const count = useRef(0);
  const wanted = useRef(src);

  useEffect(() => {
    wanted.current = src;
    if (!src) {
      setLayers([]);
      return;
    }
    let alive = true;
    prepare(src).then(() => {
      // Schnell hintereinander gewechselt: nur das zuletzt gewünschte Bild zeigen
      if (!alive || wanted.current !== src) return;
      setLayers((now) => {
        if (now.at(-1)?.src === src) return now;
        count.current += 1;
        // Ohne vorheriges Bild nichts überblenden, sonst das bisher oberste als Unterlage behalten
        const below = now.at(-1);
        return below ? [below, { src, n: count.current, fade: true }] : [{ src, n: count.current }];
      });
    });
    return () => {
      alive = false;
    };
  }, [src]);

  // Nach dem Überblenden die Unterlage entfernen
  const settle = (n) => setLayers((now) => (now.length > 1 && now.at(-1).n === n ? [now.at(-1)] : now));

  if (!layers.length) {
    return (
      <span className={`cover cover-empty ${className}`}>
        <Icon name="musik" />
      </span>
    );
  }
  return (
    <span className={`cover cover-swap ${className}`}>
      {layers.map((layer) => (
        <img
          key={layer.n}
          className={layer.fade ? 'cover-layer fade' : 'cover-layer'}
          src={layer.src}
          alt=""
          decoding="sync"
          onAnimationEnd={layer.fade ? () => settle(layer.n) : undefined}
        />
      ))}
    </span>
  );
}
