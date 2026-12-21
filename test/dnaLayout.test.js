import test from 'node:test';
import assert from 'node:assert/strict';
import { HELIX_AMP, HUB_SIZE, NET_HEIGHT, NET_MID, NET_PITCH, NET_PITCH_MAX, hashOf, helix, labelWidth, layoutNet, revealDelay, sizeOf, stemLength, strandAt, strandPath } from '../web/src/dnaLayout.js';

// Netz wie in dna/panes.jsx: Mitte zuerst, dann Gäste (104), alle anderen 68 bis 96
const nodes = (count, prefix = 'person') =>
  Array.from({ length: count }, (_, i) => ({ key: `${prefix}${i}`, size: i === 0 ? HUB_SIZE : i < 4 ? 104 : sizeOf(i * 3) }));
const COUNTS = [2, 3, 5, 6, 12, 31, 60];
const VIEWS = [0, 320, 360, 390, 640, 900, 1800];
const each = (run) => {
  for (const count of COUNTS) for (const view of VIEWS) for (const prefix of ['person', 'Maximilian', 'x', 'Ünïcode']) run(layoutNet(nodes(count, prefix), view), `${prefix}, ${count} Knoten, ${view} px`, count, view);
};

test('hashOf bleibt ohne Vorzeichen (vorher schoben negative Werte Kreise über den Rand der Fläche)', () => {
  for (let i = 0; i < 5000; i++) {
    const h = hashOf(`name-${i}-${(i * 7919).toString(36)}`);
    assert.ok(h >= 0 && h <= 0xffffffff);
  }
});

test('layoutNet: Die Mitte steht genau in der Mitte, kein Kreis ragt aus der Fläche', () => {
  each(({ spots, width, height }, name, count, view) => {
    assert.equal(spots.length, count, name);
    assert.equal(spots[0].node.key.endsWith('0'), true, name);
    assert.equal(spots[0].x, width / 2, name);
    assert.ok(width >= view, name);
    assert.equal(height, NET_HEIGHT, name);
    for (const { node, x, y } of spots) {
      assert.ok(y - node.size / 2 >= 0 && y + node.size / 2 <= height, `${name}: ${node.key} oben oder unten abgeschnitten`);
      assert.ok(x - node.size / 2 >= 0 && x + node.size / 2 <= width, `${name}: ${node.key} seitlich abgeschnitten`);
    }
  });
});

test('layoutNet: Kreise und Namensfelder überlappen sich nicht, auch nicht mit 60 Mitwirkenden', () => {
  each(({ spots, pitch }, name) => {
    assert.ok(pitch >= NET_PITCH && pitch <= NET_PITCH_MAX, name);
    for (const lane of [-1, 1]) {
      const row = spots.filter((spot) => spot.lane === lane).sort((a, b) => a.x - b.x);
      // Namen stehen in derselben Bahn nebeneinander, je labelWidth breit und mittig zum Kreis
      for (let i = 1; i < row.length; i++) {
        const gap = row[i].x - row[i - 1].x;
        assert.ok(gap >= labelWidth(pitch), `${name}: Namen von ${row[i - 1].node.key} und ${row[i].node.key} überlappen (${gap})`);
        assert.ok(gap >= (row[i].node.size + row[i - 1].node.size) / 2, `${name}: Kreise überlappen`);
      }
    }
    const [hub] = spots;
    for (const spot of spots.slice(1)) {
      assert.ok(Math.hypot(spot.x - hub.x, spot.y - hub.y) > (spot.node.size + hub.node.size) / 2 + 12, `${name}: ${spot.node.key} berührt die Mitte`);
      // Kein Kreis liegt auf der Helix
      assert.ok(Math.abs(spot.y - NET_MID) - spot.node.size / 2 > HELIX_AMP, `${name}: ${spot.node.key} liegt auf dem Strang`);
    }
  });
});

test('layoutNet: Wer nachkommt, hängt sich an, die anderen bleiben an ihrem Platz neben der Mitte', () => {
  const place = ({ spots }) => spots.map(({ x, y }) => [x - spots[0].x, y]);
  assert.deepEqual(place(layoutNet(nodes(20), 390)).slice(0, 9), place(layoutNet(nodes(9), 390)));
});

test('layoutNet: Ein einzelner Kreis bekommt ein flaches Netz, mittig in der Fläche', () => {
  const one = layoutNet(nodes(1), 900);
  assert.equal(one.spots.length, 1);
  assert.equal(one.spots[0].x, 450);
  assert.ok(one.height < NET_HEIGHT);
});

test('Jeder Kreis hängt am Strang: Ast und Weg zur Mitte treffen sich an derselben Stelle', () => {
  each(({ spots, pitch }, name) => {
    const [hub] = spots;
    for (const spot of spots.slice(1)) {
      assert.ok(stemLength(spot, hub, pitch) >= 8, `${name}: Ast von ${spot.node.key} zu kurz`);
      const { d, left, width } = strandPath(hub, spot, pitch);
      const points = d.split(/[ML]/).filter(Boolean).map((p) => p.split(',').map(Number));
      const [x, y] = spot.side > 0 ? points.at(-1) : points[0];
      assert.ok(Math.abs(left + x - spot.x) < 0.2 && width > 0, name);
      assert.ok(Math.abs(y - (NET_MID + strandAt(spot.x - hub.x, pitch, spot.lane))) < 0.2, `${name}: Weg endet neben dem Ast von ${spot.node.key}`);
    }
  });
});

test('helix: beide Stränge und die Streben bleiben in ihrer Höhe, auch bei krummen Breiten', () => {
  for (const [width, pitch] of [[300, 120], [391, 120.5], [2400, 172]]) {
    const { front, back, rungs } = helix(width, width / 2, pitch);
    assert.ok(!`${front}${back}${rungs}`.includes('NaN'));
    for (const [, x, y] of `${front}${back}`.matchAll(/[ML]([-\d.]+),([-\d.]+)/g)) {
      assert.ok(x >= 0 && x <= width + 0.1);
      assert.ok(Math.abs(y - NET_MID) <= HELIX_AMP + 0.1);
    }
  }
});

test('sizeOf: Mehr Titel, größerer Kreis, zwischen 68 und 96 px; ohne Zahl der kleinste', () => {
  const sizes = [1, 2, 5, 12, 40, 64, 500].map((n) => sizeOf(n));
  assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b));
  assert.equal(sizes[0], 68);
  assert.equal(sizes.at(-1), 96);
  for (const nothing of [0, undefined, null, NaN]) assert.equal(sizeOf(nothing), 68);
});

test('revealDelay: die Mitte sofort, weit entfernte Kreise nach spätestens einer Sekunde', () => {
  const { spots } = layoutNet(nodes(40));
  assert.equal(revealDelay(spots[0], spots[0], 0), 0);
  for (let i = 1; i < spots.length; i++) assert.ok(revealDelay(spots[i], spots[0], i) <= 1000);
});
