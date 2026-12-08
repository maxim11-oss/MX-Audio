import test from 'node:test';
import assert from 'node:assert/strict';
import { isNavKey, ownsNavKey } from '../web/src/player/keyGuard.js';

// Kleines Ersatzziel: closest() liefert true, wenn der Selektor die Rolle oder das Element nennt
const target = (...tokens) => ({ closest: (selector) => (tokens.some((t) => selector.includes(t)) ? {} : null) });

test('Navigationstasten werden erkannt', () => {
  for (const k of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']) assert.ok(isNavKey(k), k);
  for (const k of ['n', ' ', 'Enter', 'm']) assert.ok(!isNavKey(k), k);
});

test('Regler, Reiter, Gruppen, Menüs, Griff und Listen behalten ihre Pfeile', () => {
  for (const t of ['input[type="range"]', '[role="slider"]', '[role="tab"]', '[role="radio"]', '[role="separator"]', '[role="listbox"]', '[role="option"]', '[role="menu"]', '[role="menuitem"]', 'select', 'textarea', '[role="tablist"]', '[role="radiogroup"]']) {
    assert.ok(ownsNavKey(target(t), 'ArrowRight'), t);
  }
});

test('andere Ziele und Tasten bleiben beim globalen Handler', () => {
  assert.ok(!ownsNavKey(target(), 'ArrowRight'));
  assert.ok(!ownsNavKey(target('input[type="range"]'), 'n'));
  assert.ok(!ownsNavKey(null, 'ArrowLeft'));
});
