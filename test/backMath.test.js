// Zurück-Bewegung am Handy: Lage der Seite unter dem Finger. Entwurf Qwen3-Coder, von Claude korrigiert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dragged, homeOf, pageAt } from '../web/src/backMath.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} statt ${b}`);

test('dragged begrenzt auf 0 bis 1 und bewegt am Anfang mehr als am Ende', () => {
  assert.deepEqual([-1, 0, 0.5, 1, 2, undefined].map(dragged), [0, 0, 0.75, 1, 1, 0]);
});

test('Ohne Fingerweg liegt die Seite an ihrem Platz', () => {
  for (const edge of ['left', 'right']) assert.deepEqual(pageAt(0, edge, 400, 800), { x: 0, y: 0, scale: 1 });
});

test('Ganzer Weg: 90 Prozent groß, mittig, 8 px Rand auf der Seite, zu der sie rückt', () => {
  const left = pageAt(1, 'left', 400, 800);
  near(left.scale, 0.9);
  near(left.y, 40);
  near(400 - (left.x + 400 * left.scale), 8);
  near(pageAt(1, 'right', 400, 800).x, 8);
});

test('homeOf legt das Cover der Seite genau auf die Karte', () => {
  const now = pageAt(0.6, 'left', 400, 800);
  // Cover in der Seite bei 70/76, 260 groß
  const from = { left: now.x + 70 * now.scale, top: now.y + 76 * now.scale, width: 260 * now.scale };
  const to = { left: 20, top: 300, width: 64 };
  const end = homeOf(now, from, to);
  near(end.x + 70 * end.scale, to.left);
  near(end.y + 76 * end.scale, to.top);
  near(260 * end.scale, to.width);
});
