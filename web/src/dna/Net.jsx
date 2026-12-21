import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { helix, labelWidth, layoutNet, NET_MID, revealDelay, stemLength, strandPath } from '../dnaLayout.js';
import { calm } from '../util.js';
import { Face } from './parts.jsx';

// SongDNA, das Netz: Hauptperson in der Mitte der Helix, alle anderen hängen mit einem Ast am Strang (Plätze und
// Linien: dnaLayout.js, Aussehen und Bewegung: net.css). Nach dem Aufbau steht alles still.

// Mit der Maus: Mausrad (senkrecht) schiebt waagerecht, solange noch Platz ist; Ziehen wischt und läuft nach dem
// Loslassen weich aus. Ein Zug löst keinen Klick aus.
const GLIDE = 0.94; // Anteil der Geschwindigkeit, der je 16 ms bleibt
function useNetScroll() {
  const ref = useRef(null);
  const drag = useRef(null);
  const glide = useRef(0);
  // touched: Die Fläche wurde selbst bewegt (Finger, Maus, Rad); dann rückt das Netz die Mitte nicht mehr zurecht
  const touched = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const mark = () => {
      touched.current = true;
    };
    el.addEventListener('touchstart', mark, { passive: true });
    const wheel = (e) => {
      touched.current = true;
      cancelAnimationFrame(glide.current);
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1) || max <= 0) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(glide.current);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('touchstart', mark);
    };
  }, []);
  const release = () => {
    const d = drag.current;
    const el = ref.current;
    el?.classList.remove('dragging');
    // moved bleibt bis zum folgenden Klick stehen, der dann verworfen wird
    if (!d?.moved) {
      drag.current = null;
      return;
    }
    if (!el || calm() || performance.now() - d.at > 60) return;
    let speed = d.speed;
    let last = performance.now();
    let place = el.scrollLeft;
    const step = (now) => {
      const dt = Math.min(40, now - last);
      last = now;
      place += speed * dt;
      speed *= GLIDE ** (dt / 16);
      el.scrollLeft = place;
      if (Math.abs(speed) > 0.02 && place > 0 && place < el.scrollWidth - el.clientWidth) glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  };
  return {
    ref,
    touched,
    onPointerDown: (e) => {
      touched.current = true;
      cancelAnimationFrame(glide.current);
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false, id: e.pointerId, lastX: e.clientX, at: performance.now(), speed: 0 };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || !(e.buttons & 1)) return;
      if (!d.moved && Math.abs(e.clientX - d.x) > 5) {
        d.moved = true;
        ref.current.setPointerCapture(e.pointerId);
        ref.current.classList.add('dragging');
      }
      if (!d.moved) return;
      const now = performance.now();
      if (now > d.at) d.speed = d.speed * 0.4 + ((d.lastX - e.clientX) / (now - d.at)) * 0.6;
      d.at = now;
      d.lastX = e.clientX;
      ref.current.scrollLeft = d.left - (e.clientX - d.x);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onClickCapture: (e) => {
      if (drag.current?.moved) {
        e.stopPropagation();
        e.preventDefault();
      }
      drag.current = null;
    },
  };
}

// So viele Kreise (mit der Mitte) stehen im ersten Bild, danach kommen je Bild so viele dazu: 30 Kreise mit Bild und
// Text auf einmal waren am Handy eine einzige lange Aufgabe (rund 110 ms bei 4-facher Drosselung), das Öffnen hakte
const FIRST_NODES = 9;
const NODES_PER_FRAME = 8;
const FADE = 72; // so weit läuft die Helix an ihren Enden aus (px)

// Die Äste der vier Arten (net.css): Künstler ein kräftiger Strang, Text und Komposition gepunktet, Produktion eine
// Doppellinie, Samples eine Welle. Gezeichnet von unten (Strang) nach oben (Kreis); unter der Helix wird gespiegelt.
const wave = (h) => {
  let d = `M8,${h}`;
  for (let y = 0; y < h; y += 2) d += `L${(8 + 3.2 * Math.sin((y / 11) * 2 * Math.PI) * Math.min(1, y / 6, (h - y) / 6)).toFixed(1)},${(h - y).toFixed(1)}`;
  return `${d}L8,0`;
};
function Stem({ group, length }) {
  const h = Math.round(length);
  const d = group === 4 ? wave(h) : group === 3 ? `M6,${h}V0M10,${h}V0` : `M8,${h}V0`;
  return (
    <svg className={`dna-stem g${group}`} width="16" height={h} viewBox={`0 0 16 ${h}`} aria-hidden="true">
      <path d={d} />
      <circle cx="8" cy={h} r="3.5" />
    </svg>
  );
}

// Eine Hälfte der Helix, von der Mitte nach außen aufgedeckt: Hülle und Inhalt schieben sich gegenläufig, so wandert nur
// die Kante (net.css). from/to: Ausschnitt der Zeichnung
function Strand({ side, from, to, height, children }) {
  return (
    <div className={`dna-reveal ${side}`} style={{ left: from, width: to - from, height }}>
      <svg width={to - from} height={height} viewBox={`${from} 0 ${to - from} ${height}`}>
        {children}
      </svg>
    </div>
  );
}

// nodes: { key, name, imageId, size, group (1 bis 4), square, lines: [Text], still, fly, ghost }, der erste ist die Mitte.
// onPick(node, Element) macht die Kreise zu Knöpfen; ohne onPick (oder mit node.still) bleibt ein Kreis reine Anzeige.
// picked: Schlüssel des angetippten Kreises, sein Weg zur Mitte leuchtet. ghost: Platzhalter, solange Daten laden
// (pulse) oder fehlen.
export function Net({ nodes, onPick, picked = null, label, pulse = false }) {
  const { touched, ...scroll } = useNetScroll();
  const [view, setView] = useState(0);
  const { spots, width, height, pitch } = useMemo(() => layoutNet(nodes, view), [nodes, view]);
  const hub = spots[0];
  useLayoutEffect(() => {
    const el = scroll.ref.current;
    const measure = () => setView(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [scroll.ref]);
  // Ist das Netz breiter als die Fläche, steht die Mitte beim Öffnen in der Bildmitte. Kommen Mitwirkende nach
  // (MusicBrainz), rückt sie mit; wer schon gewischt hat, behält seine Stelle.
  const before = useRef(hub.x);
  useLayoutEffect(() => {
    const el = scroll.ref.current;
    if (touched.current) el.scrollLeft += hub.x - before.current;
    else el.scrollLeft = hub.x - el.clientWidth / 2;
    before.current = hub.x;
  }, [hub.x, width, view, scroll.ref, touched]);
  // Kreis unter Maus oder Tastaturfokus; der angetippte (picked) geht vor
  const [hot, setHot] = useState(null);
  const dna = useMemo(() => (spots.length > 1 ? helix(width, hub.x, pitch) : null), [width, hub.x, pitch, spots.length]);
  const [limit, setLimit] = useState(FIRST_NODES);
  useEffect(() => {
    if (limit >= spots.length) return undefined;
    const frame = requestAnimationFrame(() => setLimit((n) => n + NODES_PER_FRAME));
    return () => cancelAnimationFrame(frame);
  }, [limit, spots.length]);
  const active = spots.slice(1).find((spot) => spot.node.key === (picked || hot) && !spot.node.ghost);
  const path = active && strandPath(hub, active, pitch);
  // Die Helix läuft an beiden Enden weich aus: als Verlauf in der Linienfarbe, denn eine Maske über der ganzen Breite
  // kostete am Handy beim Wischen Bilder
  const uid = useId().replace(/:/g, '');
  const fade = Math.min(0.5, FADE / width);
  const strands = (side) =>
    ['back', 'rung', 'front'].map((part) => (
      <g key={part} className={part}>
        <linearGradient id={`${uid}${side}${part}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="0">
          <stop offset="0" stopOpacity="0" />
          <stop offset={fade} />
          <stop offset={1 - fade} />
          <stop offset="1" stopOpacity="0" />
        </linearGradient>
        <path d={part === 'rung' ? dna.rungs : dna[part]} style={{ stroke: `url(#${uid}${side}${part})` }} />
      </g>
    ));
  const wide = labelWidth(pitch);
  return (
    <div className={`dna-net${active ? ' focus' : ''}${spots.length === 1 ? ' alone' : ''}${pulse ? ' pulse' : ''}`} role="group" aria-label={label} {...scroll}>
      <div className="dna-net-in" style={{ width, height }}>
        {dna && (
          <div className="dna-helix" style={{ width, height }} aria-hidden="true">
            <Strand side="left" from={0} to={hub.x} height={height}>
              {strands('l')}
            </Strand>
            <Strand side="right" from={hub.x} to={width} height={height}>
              {strands('r')}
            </Strand>
          </div>
        )}
        {path && (
          <div key={active.node.key} className={`dna-way dna-reveal ${active.side > 0 ? 'right' : 'left'}`} style={{ left: path.left, width: path.width, height }} aria-hidden="true">
            <svg width={path.width} height={height}>
              <path d={path.d} />
            </svg>
          </div>
        )}
        {spots.slice(0, Math.min(limit, spots.length)).map((spot, i) => {
          const { node, x, y, lane } = spot;
          const Tag = onPick && !node.still && !node.ghost ? 'button' : 'div';
          const mark = i === 0 || node.ghost ? undefined : () => setHot(node.key);
          const unmark = () => setHot((k) => (k === node.key ? null : k));
          const stem = i ? stemLength(spot, hub, pitch) : 0;
          return (
            <Tag
              key={node.key}
              className={`dna-node${i ? (lane < 0 ? ' up' : ' down') : ' hub'}${node.ghost ? ' ghost' : ''}${active === spot ? ' hot' : ''}`}
              style={{ left: x - node.size / 2, top: y - node.size / 2, width: node.size, height: node.size, '--wide': `${i ? wide : pitch * 2 - 116}px`, '--stem': `${Math.round(stem)}px`, '--root': `${Math.round(NET_MID - y + node.size / 2)}px`, '--delay': `${revealDelay(spot, hub, i)}ms` }}
              onClick={Tag === 'button' ? (e) => onPick(node, e.currentTarget) : undefined}
              onPointerEnter={(e) => e.pointerType === 'mouse' && mark?.()}
              onPointerLeave={unmark}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && mark?.()}
              onBlur={unmark}
            >
              {i > 0 && <Stem group={node.group} length={stem} />}
              {node.ghost ? <span className={node.square ? 'dna-face square' : 'dna-face'} /> : <Face imageId={node.imageId} name={node.name} round={!node.square} fly={node.fly} />}
              {!node.ghost && !node.bare && (
                <span className="dna-label">
                  <strong title={node.name}>{node.name}</strong>
                  {node.lines.map((text) => (
                    <small key={text}>{text}</small>
                  ))}
                </span>
              )}
            </Tag>
          );
        })}
      </div>
    </div>
  );
}

// Platzhalter, solange Mitwirkende laden: leere Kreise an den Plätzen, an denen gleich Menschen stehen
export const ghostNet = (hub) => [hub || { key: 'g0', ghost: true, size: 132 }, ...[96, 84, 76, 88, 72, 80, 68, 76].map((size, i) => ({ key: `g${i + 1}`, ghost: true, size, group: 1 }))];
