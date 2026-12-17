// Aufruf: node --test test/gapless.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAPLESS_LEAD, LEAD_MAX, LEAD_MIN, nextLead, deckReady, handoverStep } from '../web/src/gapless.js';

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

// Übergang mit abgelehntem play(): Grundfall ist ein abgebrochenes Anspielen (AbortError) beim ersten Mal, Quelle da
const failed = (change) => handoverStep({ error: { name: 'AbortError' }, current: true, wants: true, paused: true, mediaError: false, hasSrc: true, tries: 0, ...change });

test('abgelehntes Anspielen beim Übergang: einmal neu anstoßen, dann ehrlich anhalten', () => {
  assert.equal(failed({}), 'retry');
  assert.equal(failed({ tries: 1 }), 'halt');
});

test('verlangt der Browser eine Berührung, gibt es den Hinweis, auch ohne Quelle', () => {
  assert.equal(failed({ error: { name: 'NotAllowedError' } }), 'blocked');
  assert.equal(failed({ error: { name: 'NotAllowedError' }, hasSrc: false }), 'blocked');
});

test('nichts tun, wenn der Übergang nicht mehr gilt oder sich etwas anderes kümmert', () => {
  assert.equal(failed({ current: false }), 'nothing'); // anderer Titel oder Video
  assert.equal(failed({ wants: false }), 'nothing'); // inzwischen pausiert
  assert.equal(failed({ paused: false }), 'nothing'); // ein späterer Anlauf läuft schon
  assert.equal(failed({ mediaError: true }), 'nothing'); // onError übernimmt
  assert.equal(failed({ hasSrc: false }), 'nothing'); // die Quelle kommt noch und startet selbst
});
