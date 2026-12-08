import test from 'node:test';
import assert from 'node:assert/strict';
import { NET_HEIGHT, NET_LANES, NET_TEXT, hashOf, isWired, layoutNet, plainSize, revealDelay } from '../web/src/dnaLayout.js';

// Netz wie in dna.jsx: Mitte zuerst, Größen wie Song-Seite (Hauptkünstler 128, Gäste 108, sonst 80 bis 92)
const nodes = (count, prefix = 'person') =>
  Array.from({ length: count }, (_, i) => {
    const key = `${prefix}${i}`;
    return { key, size: i === 0 ? 128 : i % 4 === 1 ? 108 : plainSize(key) };
  });

test('hashOf bleibt ohne Vorzeichen: die Verschiebung eines Kreises liegt immer um höchstens 12 px neben seiner Bahn', () => {
  // Vorher: (h >> 5) % 25 war bei Werten ab 2^31 negativ und schob Kreise bis 36 px nach oben, über den Rand der Fläche
  for (let i = 0; i < 5000; i++) {
    const key = `name-${i}-${(i * 7919).toString(36)}`;
    const h = hashOf(key);
    assert.ok(h >= 0 && h <= 0xffffffff);
    const y = ((h >>> 5) % 25) - 12;
    assert.ok(y >= -12 && y <= 12, `${key}: ${y}`);
  }
});

test('layoutNet: kein Kreis ragt über den oberen oder unteren Rand, auch nicht mit 31 Mitwirkenden', () => {
  for (const count of [2, 3, 5, 6, 12, 31, 60]) {
    for (const prefix of ['person', 'Maximilian', 'x', 'Ünïcode']) {
      const { spots, height } = layoutNet(nodes(count, prefix));
      assert.equal(spots.length, count);
      for (const { node, y } of spots) {
        assert.ok(y - node.size / 2 >= 0, `${prefix}${count} ${node.key}: Kreis oben abgeschnitten (${y - node.size / 2})`);
        // Unter dem Kreis: 8 px Abstand und Platz für Name und drei Zeilen; der Rest läuft in den Innenabstand (dna.css, 36 px)
        assert.ok(y + node.size / 2 + 8 + NET_TEXT <= height + 36, `${prefix}${count} ${node.key}: Text unten abgeschnitten`);
      }
    }
  }
});

test('layoutNet: die Mitte ist der erste Eintrag, alle Kreise liegen in der Breite, ein einzelner Kreis bekommt ein flaches Netz', () => {
  const { spots, width } = layoutNet(nodes(20));
  assert.equal(spots[0].node.key, 'person0');
  for (const { x, node } of spots) assert.ok(x - 60 >= 0 && x + 60 <= width, `${node.key} ragt seitlich heraus`);
  const one = layoutNet(nodes(1));
  assert.equal(one.spots.length, 1);
  assert.ok(one.height < NET_HEIGHT);
});

test('layoutNet: gleiche Eingabe, gleicher Platz (nichts springt, wenn Mitwirkende nachkommen)', () => {
  const a = layoutNet(nodes(10));
  const b = layoutNet(nodes(10));
  assert.deepEqual(a.spots.map(({ x, y }) => [x, y]), b.spots.map(({ x, y }) => [x, y]));
  // Die Bahnen liegen fest: oben, Mitte, unten
  assert.ok(NET_LANES.top < NET_LANES.mid && NET_LANES.mid < NET_LANES.bottom && NET_LANES.bottom < NET_HEIGHT);
});

test('isWired: wenige Mitwirkende behalten alle Linien, bei vielen nur die Kreise nahe der Mitte', () => {
  const { spots } = layoutNet(nodes(30));
  const hub = spots[0];
  const wired = spots.slice(1).filter((spot, i) => isWired(spot, hub, i + 1, 29));
  assert.ok(wired.length > 0 && wired.length < 29);
  for (const spot of wired) assert.ok(Math.hypot(spot.x - hub.x, spot.y - hub.y) <= 300);
  const few = layoutNet(nodes(5));
  assert.ok(few.spots.slice(1).every((spot, i) => isWired(spot, few.spots[0], i + 1, 4)));
});

test('revealDelay: die Mitte sofort, weit entfernte Kreise spätestens nach gut einer Sekunde', () => {
  const { spots } = layoutNet(nodes(40));
  assert.equal(revealDelay(spots[0], spots[0], 0), 0);
  for (let i = 1; i < spots.length; i++) assert.ok(revealDelay(spots[i], spots[0], i) <= 1100);
});
