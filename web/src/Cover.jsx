import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cover } from './api.js';
import { Icon } from './icons.jsx';
import { IMAGE_CHANGED, imageReady, localImage } from './offline.js';
import { IMAGE_TAG_CHANGED } from './imageTags.js';

// Wer auf eine neue Fassung seines Bildes wartet, je Kennung. Ein Lauscher am Fenster für alle: Je zwei pro Cover waren in
// einer großen Bibliothek Tausende, und jedes fertige Bild beim Herunterladen rief sie alle auf.
const waiting = new Map();
const imageNews = (e) => waiting.get(e.detail)?.forEach((run) => run());
window.addEventListener(IMAGE_CHANGED, imageNews);
window.addEventListener(IMAGE_TAG_CHANGED, imageNews);
function onImageNews(id, run) {
  if (!waiting.has(id)) waiting.set(id, new Set());
  waiting.get(id).add(run);
  return () => {
    const runs = waiting.get(id);
    runs?.delete(run);
    if (runs && !runs.size) waiting.delete(id);
  };
}

// eager: sofort laden statt erst beim Scrollen in den Sichtbereich (für das, was gleich im Blick steht)
// Heruntergeladene Cover kommen aus dem Speicher des Handys (offline.js), sonst von Jellyfin
// sync: Bild sofort dekodieren. Das große Cover im Player liegt auf einer bewegten Ebene; mit decoding="async"
// zeigt der Browser dort beim Neuzeichnen kurz den dunklen Grund (das sah wie Blinken aus).
// onOpen(event): Das Cover lässt sich anklicken (Großansicht, CoverZoom.jsx); event.currentTarget ist das Bild.
// openLabel ist dann sein Name für Screenreader
export function Cover({ id, size = 300, className = '', eager = false, sync = false, onOpen, openLabel }) {
  const [local, setLocal] = useState(() => localImage(id, size));
  // Kommt eine schärfere Fassung dieses Covers an, wird es neu geholt
  const [fresh, setFresh] = useState(0);
  useEffect(() => (id ? onImageNews(id, () => setFresh((n) => n + 1)) : undefined), [id]);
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
  // Ein Bild, das nicht lädt, soll kein kaputtes Symbol zeigen: erst die lokale Kopie verwerfen und die von Jellyfin
  // versuchen, dann zweimal nach kurzer Pause neu anfragen (Handy-Netz, Server beschäftigt), danach der Platzhalter
  const [localBad, setLocalBad] = useState(null);
  const [retries, setRetries] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLocalBad(null);
    setRetries(0);
    setFailed(false);
  }, [id, size]);
  useEffect(() => {
    if (!failed || retries >= 2) return undefined;
    const timer = setTimeout(() => {
      setRetries((n) => n + 1);
      setFailed(false);
    }, 1500 * (retries + 1));
    return () => clearTimeout(timer);
  }, [failed, retries]);
  const remote = cover(id, size);
  const useLocal = local && local !== localBad;
  const src = useLocal ? local : remote && retries ? `${remote}${remote.includes('?') ? '&' : '?'}retry=${retries}` : remote;
  const onError = () => {
    if (useLocal) setLocalBad(local);
    else setFailed(true);
  };
  // Weich einblenden statt aufploppen: ein Bild, das erst aus dem Netz kommt, steht bis zum Laden unsichtbar über
  // seinem dunklen Grund. Liegt es schon im Speicher (zurück auf eine Seite, Neuzeichnen), ist es sofort da.
  // Das große Cover (sync) blendet nie, dort sähe es wie Blinken aus.
  // Kommt dasselbe Cover nur in anderer Größe (Albumseite, sobald die Daten da sind), bleibt das alte Bild stehen, bis das
  // neue geladen ist; das macht der Browser von selbst. Gemerkt wird deshalb die Kennung, nicht die Adresse.
  const img = useRef(null);
  const [shown, setShown] = useState(null);
  useLayoutEffect(() => {
    if (img.current?.complete && img.current.naturalWidth) setShown(id);
  }, [src, id]);
  // Geht das Cover aus dem Dokument, bevor es geladen ist (schnell vorbeigewischt), wird die Anfrage abgebrochen: Sonst
  // warten die Bilder an der neuen Stelle hinter Hunderten, die niemand mehr sieht
  useEffect(() => {
    const node = img.current;
    return () => queueMicrotask(() => node && !node.isConnected && !node.complete && node.removeAttribute('src'));
  }, [src]);
  const pending = !sync && shown !== id;
  // Anklickbar: auch mit Tastatur (Enter, Leertaste) wie ein Knopf
  const openable = onOpen
    ? {
        role: 'button',
        tabIndex: 0,
        'aria-label': openLabel,
        'data-open': '',
        onClick: onOpen,
        onKeyDown: (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onOpen(e);
        },
      }
    : {};
  return src && !failed ? (
    <img
      ref={img}
      className={`cover ${className}`}
      src={src}
      alt=""
      loading={eager || useLocal ? 'eager' : 'lazy'}
      decoding={sync ? 'sync' : 'async'}
      data-wait={pending ? '' : undefined}
      onLoad={() => setShown(id)}
      onError={onError}
      {...openable}
    />
  ) : (
    <span className={`cover cover-empty ${className}`}>
      <Icon name="musik" />
    </span>
  );
}
