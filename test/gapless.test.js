// Aufruf: node --test test/gapless.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAPLESS_LEAD, LEAD_MAX, LEAD_MIN, nextLead, deckReady } from '../web/src/gapless.js';

test('der Vorlauf nähert sich der gemessenen Verzögerung', () => {
  let lead = GAPLESS_LEAD;
  for (let i = 0; i < 30; i++) lead = nextLead(lead, 0.12);
  assert.ok(Math.abs(lead - 0.12) < 0.005);
});

test('ein einzelner Ausreißer zieht ihn nur ein Stück', () => {
  const lead = nextLead(0.05, 2);
  assert.ok(lead > 0.05 && lead <= 0.05 + (LEAD_MAX - 0.05) * 0.3 + 1e-9);
});

test('begrenzt nach oben und unten, ungültige Messungen zählen nicht', () => {
  let lead = 0.1;
  for (let i = 0; i < 50; i++) lead = nextLead(lead, 10);
  assert.ok(lead <= LEAD_MAX);
  for (let i = 0; i < 50; i++) lead = nextLead(lead, 0);
  assert.ok(lead >= LEAD_MIN);
  assert.equal(nextLead(0.1, NaN), 0.1);
  assert.equal(nextLead(0.1, -1), 0.1);
});

test('das nächste Deck ist ab genug Daten für die Wiedergabe bereit', () => {
  assert.equal(deckReady({ readyState: 2 }), false);
  assert.equal(deckReady({ readyState: 3 }), true);
  assert.equal(deckReady({ readyState: 4 }), true);
});
