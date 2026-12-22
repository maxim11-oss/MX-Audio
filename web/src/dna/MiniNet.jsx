import { helix } from '../dnaLayout.js';
import { Face } from './parts.jsx';

// Kleine Fassungen der Helix: das Netz als Vorschau in der Karte im Player und die Verbindung zwischen zwei Personen.
// Beide stehen still.

// Karte: Hauptperson in der Mitte, die nächsten sechs am Strang (gleiche Reihenfolge wie im großen Netz)
const WIDTH = 520; // breiter als jede Karte, steht mittig und läuft an den Rändern aus (net.css)
const HEIGHT = 168;
const PITCH = 78;
const AMP = 16;
const PLACES = [
  [1, -1],
  [-1, 1],
  [-1, -1],
  [1, 1],
  [2, -1],
  [-2, 1],
];
const card = helix(WIDTH, WIDTH / 2, PITCH, HEIGHT / 2, AMP);
export function MiniNet({ main, others, pulse }) {
  const shown = pulse ? PLACES.map((_, i) => ({ key: `g${i}`, ghost: true })) : others.slice(0, PLACES.length);
  return (
    <div className={pulse ? 'dna-mini-net pulse' : 'dna-mini-net'} aria-hidden="true">
      <div style={{ width: WIDTH, height: HEIGHT }}>
        <svg width={WIDTH} height={HEIGHT}>
          <path className="back" d={card.back} />
          <path className="rung" d={card.rungs} />
          <path className="front" d={card.front} />
          {shown.map((node, i) => {
            const [col, lane] = PLACES[i];
            return <path key={node.key} className="stem" d={`M${WIDTH / 2 + col * PITCH},${HEIGHT / 2 + lane * AMP}v${lane * 14}`} />;
          })}
        </svg>
        {shown.map((node, i) => {
          const [col, lane] = PLACES[i];
          const size = Math.abs(col) > 1 ? 40 : 50;
          return (
            <span key={node.key} className={node.ghost ? 'spot ghost' : 'spot'} style={{ width: size, left: WIDTH / 2 + col * PITCH - size / 2, top: HEIGHT / 2 + lane * (AMP + 14) + (lane < 0 ? -size : 0) }}>
              {node.ghost ? <span className="dna-face" /> : <Face imageId={node.imageId} name={node.name} round={!node.square} size={120} fly={node.fly} />}
            </span>
          );
        })}
        <span className="spot hub" style={{ width: 92, left: WIDTH / 2 - 46, top: HEIGHT / 2 - 46 }}>
          <Face imageId={main.imageId} name={main.name} size={200} fly={main.key === 'main' ? undefined : `p:${main.key}`} />
        </span>
      </div>
    </div>
  );
}

// Paar-Kopf: ein Stück Helix von einem Bild zum anderen
const link = helix(120, 60, 40, 20, 12);
export function StrandLink() {
  return (
    <svg className="dna-duo-link" viewBox="0 0 120 40" aria-hidden="true">
      <path className="back" d={link.back} />
      <path className="rung" d={link.rungs} />
      <path className="front" d={link.front} />
    </svg>
  );
}
