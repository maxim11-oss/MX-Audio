// Maus-Zurück in der Desktop-App: ein Druck, ein Schritt (Maxim 18.12.: „geht 2 Tabs zurück“).
// Fälle aus einem Entwurf von Qwen3-Coder, von Claude neu aufgesetzt. Aufruf: node --test test/mouseNav.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMouseNav, mouseDirection } from '../web/src/mouseNav.js';
import { mouseCommand } from '../server/windowActions.js';

function setup() {
  const s = { position: 3, now: 0 };
  s.go = createMouseNav({ back: () => s.position--, forward: () => s.position++, clock: () => s.now });
  return s;
}

test('zweimal Zurück im Abstand von 20 ms: ein Schritt', () => {
  const s = setup();
  assert.equal(s.go('back'), true);
  s.now += 20;
  assert.equal(s.go('back'), false);
  assert.equal(s.position, 2);
});

test('Fensterbefehl und Maustaste für denselben Druck: ein Schritt', () => {
  const s = setup();
  s.go(mouseCommand('browser-backward'));
  s.now += 5;
  s.go(mouseDirection(3));
  assert.equal(s.position, 2);
});

test('Richtungswechsel zählt sofort, gewollte Drücke mit Abstand zählen einzeln', () => {
  const s = setup();
  s.go('back');
  s.now += 10;
  assert.equal(s.go('forward'), true);
  assert.equal(s.position, 3);
  s.now += 400;
  s.go('back');
  s.now += 400;
  s.go('back');
  assert.equal(s.position, 1);
});

test('andere Tasten und Befehle tun nichts', () => {
  const s = setup();
  assert.equal(mouseDirection(0), null);
  assert.equal(mouseDirection(1), null);
  assert.equal(mouseDirection(4), 'forward');
  assert.equal(mouseCommand('anderes'), null);
  assert.equal(mouseCommand('browser-forward'), 'forward');
  assert.equal(s.go(null), false);
  assert.equal(s.position, 3);
});
