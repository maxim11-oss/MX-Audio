import './cover-zoom.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { EASE, MS } from './motion.js';

// Cover groß ansehen, wie bei Spotify: Klick aufs Cover im Kopf einer Album- oder Playlistseite zeigt es groß
// auf abgedunkeltem Grund, darunter „Schließen“. Schließen auch mit Esc, mit Zurück am Handy und mit einem Klick
// neben das Bild. Das Cover bleibt dabei direkt im Kopf stehen (die Regeln in app.css zielen auf `> .cover`).
export function ZoomableCover({ id, size, label = 'Cover groß anzeigen' }) {
  // Das angeklickte Bild im Kopf: Von dort gleitet das große Cover heraus und beim Schließen wieder hinein
  const [origin, setOrigin] = useState(null);
  return (
    <>
      <Cover id={id} size={size} onOpen={id ? (e) => setOrigin(e.currentTarget) : undefined} openLabel={label} />
      {origin && <CoverZoom id={id} small={size} origin={origin} onClose={() => setOrigin(null)} />}
    </>
  );
}

// Öffnen etwas langsamer als Schließen; Zeiten und Kurven aus motion.js
const OPEN_MS = MS.slow;
const CLOSE_MS = MS.base;
const EASE_OUT = EASE.out;
const EASE_IN = EASE.inOut;
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Verschiebung und Maßstab, mit denen das große Cover genau über dem im Kopf liegt (Ursprung oben links). Die Ecken
// des Kopf-Covers werden durch den Maßstab geteilt, damit sie nach dem Verkleinern wieder genauso rund sind.
function fromHead(frame, origin) {
  const to = frame.getBoundingClientRect();
  const from = origin.getBoundingClientRect();
  if (!to.width || !from.width) return null;
  const scale = from.width / to.width;
  const radius = parseFloat(getComputedStyle(origin).borderTopLeftRadius) || 0;
  return { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${scale})`, borderRadius: `${radius / scale}px` };
}

// Unter dem großen Bild liegt das Cover aus dem Kopf (schon geladen, kommt sofort): Solange das große lädt, steht
// so schon das Bild da und wird nur schärfer, statt durchsichtig über der Seite einzublenden.
// Bewegung: Das Cover gleitet aus dem Kopf in die Mitte, der Grund dunkelt ab, „Schließen“ blendet ein. Beim Schließen
// alles rückwärts. Während es offen ist, ist der Platz im Kopf leer (das Cover ist ja „herausgekommen“). Wer im
// System weniger Bewegung eingestellt hat, sieht es sofort stehen.
function CoverZoom({ id, small, origin, onClose }) {
  const dialog = useRef(null);
  const frame = useRef(null);
  const label = useRef(null);
  const closing = useRef(false);

  useLayoutEffect(() => {
    const element = frame.current;
    origin.style.visibility = 'hidden';
    const start = !still() && fromHead(element, origin);
    if (start) {
      element.animate([start, { transform: 'none', borderRadius: '0px' }], { duration: OPEN_MS, easing: EASE_OUT });
      dialog.current?.animate({ opacity: [0, 1] }, { duration: OPEN_MS, easing: EASE_OUT, pseudoElement: '::backdrop' });
      label.current?.animate({ opacity: [0, 1] }, { duration: MS.base, delay: OPEN_MS * 0.6, easing: EASE_OUT, fill: 'backwards' });
    }
    return () => {
      // Läuft der Effekt gleich noch einmal (Entwicklungsfassung, StrictMode), muss er am ruhenden Bild messen: Sonst
      // fand er es schon über dem Kopf vor, und die Großansicht sprang auf, statt herauszugleiten
      element.getAnimations().forEach((animation) => animation.cancel());
      origin.style.visibility = '';
    };
  }, [origin]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    // Schließen, während es noch aufgeht: Es kehrt von dort um, wo es gerade steht. Der Platz im Kopf wird ohne die
    // laufende Bewegung gemessen, sonst käme das Cover daneben an.
    const { transform, borderRadius } = getComputedStyle(frame.current);
    frame.current.getAnimations().forEach((animation) => animation.cancel());
    const end = !still() && origin.isConnected && fromHead(frame.current, origin);
    if (!end) return onClose();
    label.current?.animate({ opacity: [1, 0] }, { duration: MS.fast, fill: 'forwards' });
    dialog.current?.animate({ opacity: [1, 0] }, { duration: CLOSE_MS, easing: EASE.in, fill: 'forwards', pseudoElement: '::backdrop' });
    const move = frame.current.animate([{ transform, borderRadius }, end], { duration: CLOSE_MS, easing: EASE_IN, fill: 'forwards' });
    // Zu ist es, wenn die Bewegung fertig ist, spätestens aber kurz danach: Zeichnet der Browser gerade nicht (Fenster
    // im Hintergrund), bliebe die Großansicht sonst stehen
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onClose();
    };
    move.finished.then(finish, finish);
    setTimeout(finish, CLOSE_MS + 200);
  };

  return (
    <Dialog className="cover-zoom" label="Cover" onClose={close} closeOnBackdrop focusSelf>
      <div ref={(node) => (dialog.current = node?.closest('dialog') || null)} className="cover-zoom-body" onClick={(e) => e.target === e.currentTarget && close()}>
        <div ref={frame} className="cover-zoom-frame">
          <Cover id={id} size={small} eager sync />
          <Cover id={id} size={1280} eager />
        </div>
        <button ref={label} className="cover-zoom-close" onClick={close}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}
