import { useState } from 'react';
import { cover } from './api.js';

// Die Bilder der fertigen Mischungen: ein echtes Cover aus dem Mix in dessen Farbton, darüber das Zeichen aus elf
// Klangbalken, wie das M im App-Symbol. Ohne Cover (erster Start, kein Netz) steht das Zeichen auf seinem Grund.
// Jeder Balken ist [oben, unten] auf einer Fläche von 220 × 220.
const COUNT = 11;
const STEP = 16;
const WIDTH = 9;
const LEFT = (220 - ((COUNT - 1) * STEP + WIDTH)) / 2;
const spread = (i) => (i - (COUNT - 1) / 2) / ((COUNT - 1) / 2);

// Aufgehende Sonne: ein Halbkreis über dem Horizont, darunter blass sein Spiegelbild
const sun = Array.from({ length: COUNT }, (_, i) => Math.max(12, Math.round(96 * Math.sqrt(1 - spread(i) ** 2))));

const ART = {
  // Herz
  favorites: {
    ground: '#2a1614',
    ink: '#ff7a66',
    bars: [[59, 100], [42, 126], [36, 141], [36, 153], [39, 162], [50, 174], [39, 162], [36, 153], [36, 141], [42, 126], [59, 100]],
  },
  // Flamme
  top: {
    ground: '#2a1e10',
    ink: '#f2a33a',
    bars: [[126, 150], [112, 166], [102, 175], [90, 180], [70, 183], [32, 184], [60, 183], [86, 180], [100, 175], [112, 166], [126, 150]],
  },
  // Noch ungespielt: eine Klangwelle, von der erst der Umriss da ist
  unplayed: {
    ground: '#131c26',
    ink: '#7fc4ff',
    outline: true,
    bars: [18, 34, 52, 40, 62, 74, 50, 66, 38, 28, 16].map((half) => [110 - half, 110 + half]),
  },
  new: {
    ground: '#1a2412',
    ink: '#b9e06a',
    bars: sun.map((height) => [136 - height, 136]),
    echo: sun.map((height) => [148, 148 + Math.round(height * 0.4)]),
  },
  // Durcheinander: jeder Balken woanders
  random: {
    ground: '#201d19',
    ink: '#e9dcc6',
    bars: [[70, 150], [40, 96], [118, 182], [58, 170], [92, 128], [34, 120], [104, 186], [60, 112], [84, 176], [46, 140], [110, 160]],
  },
};

const rects = (bars, props) => bars.map(([top, bottom], i) => <rect key={i} x={LEFT + i * STEP} y={top} width={WIDTH} height={bottom - top} rx={WIDTH / 2} {...props} />);

// Größe des Covers: Am PC und im breiten Regal am Handy wird die Kachel bis rund 230 px breit
const SIZE = 360;

export function MixArt({ id, coverId }) {
  const [loaded, setLoaded] = useState({}); // { id, state }: gilt nur für dieses Cover, ein neues wartet wieder
  const art = ART[id];
  if (!art) return null;
  const src = coverId && cover(coverId, SIZE);
  const state = !src ? 'broken' : loaded.id === coverId ? loaded.state : 'wait';
  const settle = (next) => () => setLoaded({ id: coverId, state: next });
  // Der Stand steht als Klasse an der Kachel und nicht als :has(… [data-wait]) im CSS: data-wait tragen alle Cover der
  // App, und der Browser rechnete dann bei jedem geladenen Bild die Stile neu (Bibliothek am Handy: 19 statt 30 Bilder/s)
  return (
    <span className={state === 'broken' ? 'mix-face' : `mix-face cover-${state}`} style={{ '--mix-ground': art.ground, '--mix-ink': art.ink }}>
      {state !== 'broken' && <img key={coverId} className="mix-cover" src={src} alt="" loading="lazy" decoding="async" onLoad={settle('ready')} onError={settle('broken')} />}
      <svg className="mix-emblem" viewBox="0 0 220 220" aria-hidden="true">
        {art.outline ? rects(art.bars, { fill: 'none', stroke: art.ink, strokeWidth: 2.5 }) : rects(art.bars, { fill: art.ink })}
        {art.echo && rects(art.echo, { fill: art.ink, opacity: 0.35 })}
      </svg>
    </span>
  );
}
