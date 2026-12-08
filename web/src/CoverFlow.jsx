import { useEffect, useRef, useState } from 'react';
import { calm } from './util.js';

// Großer Player am PC: Der Hintergrund ist das Cover selbst, stark verwischt, in drei Flecken, die langsam
// umeinander treiben (wie eine Plattenhülle unter Licht). So stehen alle Farben des Covers im Raum, nicht nur eine.
// Neuer Titel: Das neue Bild blendet über das alte, erst danach verschwindet das alte. Pausiert: Die Flecken bleiben
// stehen. Der Bass hellt den Raum kurz auf (--beat von usePulse, live.jsx, an innerRef).
//
// Nur PC mit Maus: Im Android-WebView (Handy, Tablet) ließen bewegte große Ebenen andere Ebenen aufblitzen
// (Status-Notiz, 24.11.). Dort bleibt das Farbfeld aus live.jsx. Styles: player-wide.css und player-pc.css (treibender Hintergrund, .np-flow)

export function CoverFlow({ src, playing, innerRef }) {
  // Jede Ebene ist ein Bild; die letzte ist die aktuelle, davor höchstens die, über die sie gerade blendet
  const [layers, setLayers] = useState(() => (src ? [{ src, id: 0, ready: false }] : []));
  const next = useRef(1);

  useEffect(() => {
    if (!src) return;
    setLayers((list) => (list.at(-1)?.src === src ? list : [...list.filter((layer) => layer.ready).slice(-1), { src, id: next.current++, ready: false }]));
  }, [src]);

  // Bild geladen: einblenden. Ohne Bewegung (Systemeinstellung) gibt es kein Überblenden, also gleich aufräumen.
  const loaded = (id) => {
    setLayers((list) => {
      const shown = list.map((layer) => (layer.id === id ? { ...layer, ready: true } : layer));
      return calm() ? shown.filter((layer) => layer.id >= id) : shown;
    });
  };
  // Eingeblendet: Die Ebenen darunter werden nicht mehr gebraucht
  const settled = (id) => setLayers((list) => list.filter((layer) => layer.id >= id));
  // Kaputtes Bild: Die Ebene fällt weg, das vorige Cover bleibt stehen
  const failed = (id) => setLayers((list) => list.filter((layer) => layer.id !== id));

  return (
    <div ref={innerRef} className={playing ? 'np-flow playing' : 'np-flow'} aria-hidden="true">
      {layers.map((layer) => (
        <div
          key={layer.id}
          className={layer.ready ? 'np-flow-layer ready' : 'np-flow-layer'}
          onTransitionEnd={(event) => event.target === event.currentTarget && layer.ready && settled(layer.id)}
        >
          <img className="np-flow-base" src={layer.src} alt="" draggable="false" />
          {['a', 'b', 'c'].map((spot) => (
            <span key={spot} className={`np-flow-spot ${spot}`}>
              <img
                src={layer.src}
                alt=""
                draggable="false"
                onLoad={spot === 'a' ? () => loaded(layer.id) : undefined}
                onError={spot === 'a' ? () => failed(layer.id) : undefined}
              />
            </span>
          ))}
        </div>
      ))}
      <div className="np-flow-shade" />
    </div>
  );
}
