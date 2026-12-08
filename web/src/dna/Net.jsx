import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HELIX_WAVE, NET_LABEL, NET_LABEL_HUB, curve, edge, helix, isWired, layoutNet, pulseOf, revealDelay } from '../dnaLayout.js';
import { Face, GROUP_NAMES } from './parts.jsx';

// SongDNA, das Netz der Mitwirkenden (Plätze, Linien, Helix: dnaLayout.js; Bewegung: dna.css)

// (Plätze, Linien, Helix: dnaLayout.js)
// Mit der Maus: Mausrad (senkrecht) schiebt waagerecht, solange noch Platz ist; Ziehen wischt. Ein Zug löst keinen Klick aus.
function useNetScroll() {
  const ref = useRef(null);
  const drag = useRef(null);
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
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1) || max <= 0) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('touchstart', mark);
    };
  }, []);
  return {
    ref,
    touched,
    onPointerDown: (e) => {
      touched.current = true;
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false, id: e.pointerId };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      if (!d.moved && Math.abs(e.clientX - d.x) > 5) {
        d.moved = true;
        ref.current.setPointerCapture(e.pointerId);
        ref.current.classList.add('dragging');
      }
      if (d.moved) ref.current.scrollLeft = d.left - (e.clientX - d.x);
    },
    onPointerUp: () => {
      ref.current?.classList.remove('dragging');
      // moved bleibt bis zum folgenden Klick stehen, der dann verworfen wird
      if (drag.current && !drag.current.moved) drag.current = null;
    },
    onClickCapture: (e) => {
      if (drag.current?.moved) {
        e.stopPropagation();
        e.preventDefault();
      }
      drag.current = null;
    },
  };
}

// Läuft nur, solange das Netz zu sehen ist: Endlos-Animationen kosten am Handy sonst Akku im Hintergrund
function useInView(ref) {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return seen;
}

// So viele Kreise (mit der Mitte) stehen im ersten Bild, danach kommen je Bild so viele dazu
const FIRST_NODES = 9;
const NODES_PER_FRAME = 8;

// nodes: { key, name, imageId, size, group (1 bis 3), lines: [Text], still } – der erste ist die Mitte. onPick(node, Element) macht
// die Kreise zu Knöpfen; ohne onPick (oder mit node.still) bleibt ein Kreis reine Anzeige. Unter dem
// Netz die Legende der vorkommenden Gruppen.
export function Net({ nodes, onPick, label }) {
  const { spots, width, height } = layoutNet(nodes);
  const hub = spots[0];
  const { touched, ...scroll } = useNetScroll();
  const live = useInView(scroll.ref);
  // Ist das Netz breiter als die Fläche (Handy, Tablet), steht die Mitte beim Öffnen in der Bildmitte statt rechts
  // davon. Kommen Mitwirkende nach (MusicBrainz), rückt sie mit, bis man selbst wischt.
  useLayoutEffect(() => {
    const el = scroll.ref.current;
    if (!el) return undefined;
    const centre = () => {
      const max = el.scrollWidth - el.clientWidth;
      if (touched.current || max <= 0) return;
      const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
      el.scrollLeft = Math.min(max, Math.max(0, pad + hub.x - el.clientWidth / 2));
    };
    centre();
    // Drehen des Geräts ändert die Breite: auch dann die Mitte wieder in die Mitte
    window.addEventListener('resize', centre);
    return () => window.removeEventListener('resize', centre);
  }, [hub.x, width, scroll.ref, touched]);
  // Kreis unter Maus oder Fokus: seine Linie leuchtet, die anderen treten zurück
  const [hot, setHot] = useState(null);
  // Die Helix hat Hunderte Teilstücke: nur neu rechnen, wenn sich die Breite ändert (nicht bei jedem Zeigen auf einen Kreis)
  const dna = useMemo(() => helix(width), [width]);
  const groups = [...new Set(nodes.map((n) => n.group))].sort();
  const uid = useId().replace(/:/g, '');
  const delays = spots.map((spot, i) => Math.max(0, Math.round(revealDelay(spot, hub, i)) || 0));
  const halo = hub.node.size + 22;
  // Erst die Kreise rund um die Mitte, der Rest folgt in den nächsten Bildern: 30 Kreise mit Bild und Text auf einmal
  // waren am Handy eine einzige lange Aufgabe (rund 110 ms bei 4-facher Drosselung), das Öffnen hakte
  const [limit, setLimit] = useState(FIRST_NODES);
  useEffect(() => {
    if (limit >= spots.length) return undefined;
    const frame = requestAnimationFrame(() => setLimit((n) => n + NODES_PER_FRAME));
    return () => cancelAnimationFrame(frame);
  }, [limit, spots.length]);
  const shown = Math.min(limit, spots.length);
  // Linien nur zu den Kreisen, die isWired auswählt; die Kurve wird einmal gerechnet und für Linie und Lichtpunkt genutzt
  const wires = spots.flatMap((spot, i) => (i > 0 && i < shown && isWired(spot, hub, i, spots.length - 1) ? [{ spot, i, e: edge(hub, spot) }] : []));
  // Umlaufbahnen als eigene kleine Fläche um die Mitte (dreht sich als Ganzes, siehe dna.css „Bewegung“)
  const orbit = hub.node.size / 2 + 104;
  const orbitBox = Math.ceil(orbit * 2 + 4);
  return (
    <>
      <div className={`dna-net${live ? ' live' : ''}${hot ? ' focus' : ''}`} role="group" aria-label={label} {...scroll}>
        <div className="dna-net-in" style={{ width, height }}>
          {/* Bewegte Teile liegen je auf einer eigenen Ebene (eigenes svg), damit das Handy sie nur verschiebt oder dreht,
              statt in jedem Bild das ganze Netz neu zu zeichnen. Reihenfolge = Tiefe: Helix, Bahnen, Linien, Lichtpunkte. */}
          {spots.length > 1 && (
            // Feste Hülle mit weichen Enden links und rechts; darin gleitet die Helix
            <div className="dna-helix-box" style={{ width, height }} aria-hidden="true">
              <svg className="dna-helix" width={width + HELIX_WAVE} height={height} style={{ '--wave': `${HELIX_WAVE}px` }}>
                <path className="back" d={dna.back} />
                {dna.rungs.map((d, g) => (
                  <path key={g} className={`rung g${g + 1}`} d={d} />
                ))}
                <path className="front" d={dna.front} />
              </svg>
            </div>
          )}
          {spots.length > 1 && (
            <svg className="dna-orbits" width={orbitBox} height={orbitBox} aria-hidden="true" style={{ left: hub.x - orbitBox / 2, top: hub.y - orbitBox / 2 }}>
              <circle cx={orbitBox / 2} cy={orbitBox / 2} r={hub.node.size / 2 + 46} />
              <circle cx={orbitBox / 2} cy={orbitBox / 2} r={orbit} />
            </svg>
          )}
          <svg className="dna-wires" width={width} height={height} aria-hidden="true">
            <defs>
              {wires.map(({ spot, i, e }) => (
                <linearGradient key={spot.node.key} id={`dl-${uid}-${i}`} gradientUnits="userSpaceOnUse" x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2}>
                  <stop offset="0" className="dna-stop" stopOpacity="0.85" />
                  <stop offset="1" className={`dna-stop g${spot.node.group}`} stopOpacity="0.35" />
                </linearGradient>
              ))}
            </defs>
            {wires.map(({ spot, i, e }) => (
              <g key={spot.node.key} className={`dna-wire g${spot.node.group}${hot === spot.node.key ? ' hot' : ''}`} style={{ '--delay': `${delays[i]}ms` }}>
                <path
                  className="dna-link"
                  d={curve(e)}
                  pathLength="100"
                  stroke={`url(#dl-${uid}-${i})`}
                  strokeWidth={(1.2 + 1.8 * Math.min(1, Math.max(0, (spot.node.size - 80) / 40))).toFixed(2)}
                />
              </g>
            ))}
          </svg>
          {/* Lichtpunkte: das Einzige, was in jedem Bild neu gezeichnet werden muss, darum allein auf ihrer Ebene */}
          <svg className="dna-pulses" width={width} height={height} aria-hidden="true">
            {wires.map(({ spot, i, e }) => {
              const pulse = pulseOf(spot.node.key);
              return (
                <path
                  key={spot.node.key}
                  className={`dna-pulse g${spot.node.group}`}
                  d={curve(e)}
                  pathLength="100"
                  style={{ '--delay': `${delays[i]}ms`, '--pulse': `${pulse.duration}s`, '--pulse-delay': `${pulse.delay}s` }}
                />
              );
            })}
          </svg>
          {spots.length > 1 && (
            <span className="dna-halo" aria-hidden="true" style={{ left: hub.x - halo / 2, top: hub.y - halo / 2, width: halo, height: halo }} />
          )}
          {spots.slice(0, shown).map(({ node, x, y }, i) => {
            const Tag = onPick && !node.still ? 'button' : 'div';
            const mark = i === 0 ? undefined : () => setHot(node.key);
            const unmark = () => setHot((k) => (k === node.key ? null : k));
            return (
              <Tag
                key={node.key}
                className={`dna-node g${node.group}${i === 0 ? ' hub' : ''}${hot === node.key ? ' hot' : ''}`}
                style={{ left: x - (i === 0 ? NET_LABEL_HUB : NET_LABEL) / 2, top: y - node.size / 2, width: i === 0 ? NET_LABEL_HUB : NET_LABEL, '--size': `${node.size}px`, '--delay': `${delays[i]}ms` }}
                onClick={Tag === 'button' ? (e) => onPick(node, e.currentTarget) : undefined}
                onPointerEnter={(e) => e.pointerType === 'mouse' && mark?.()}
                onPointerLeave={unmark}
                onFocus={mark}
                onBlur={unmark}
              >
                <Face imageId={node.imageId} name={node.name} />
                <span className="dna-label">
                  <strong title={node.name}>{node.name}</strong>
                  {node.lines.map((line) => (
                    <small key={line}>{line}</small>
                  ))}
                </span>
              </Tag>
            );
          })}
        </div>
      </div>
      {groups.length > 1 && (
        <ul className="dna-legend">
          {groups.map((g) => (
            <li key={g} className={`g${g}`}>
              <i aria-hidden="true" />
              {GROUP_NAMES[g]}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
