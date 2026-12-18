// Android-Zurück: oberster Dialog (Audit Punkt 8). Entwurf Qwen3-Coder, von Claude korrigiert.
// Aufruf: node --test test/topDialog.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topDialog, markOpened } from '../web/src/topDialog.js';

test('topDialog: leere Liste -> null', () => {
  const result = topDialog([], null);
  assert.strictEqual(result, null);
});

test('topDialog: ohne Nummern und ohne Fokus -> letzter der Liste', () => {
  const dialog1 = { name: 'dialog1', dataset: {} };
  const dialog2 = { name: 'dialog2', dataset: {} };
  const active = null;
  const result = topDialog([dialog1, dialog2], active);
  assert.strictEqual(result, dialog2);
});

test('topDialog: markOpened(b) nach markOpened(a), Liste [b, a] -> b', () => {
  const dialogA = { name: 'dialogA', dataset: {} };
  const dialogB = { name: 'dialogB', dataset: {} };
  markOpened(dialogA);
  markOpened(dialogB);
  const active = null;
  const result = topDialog([dialogB, dialogA], active);
  assert.strictEqual(result, dialogB);
});

test('topDialog: Fokus steckt in a -> a', () => {
  const dialogA = { name: 'dialogA', dataset: {} };
  const dialogB = { name: 'dialogB', dataset: {} };
  markOpened(dialogA);
  markOpened(dialogB);
  const active = { closest: () => dialogA };
  const result = topDialog([dialogB, dialogA], active);
  assert.strictEqual(result, dialogA);
});

test('topDialog: active.closest liefert Dialog nicht in Liste -> Nummern entscheiden', () => {
  const dialogA = { name: 'dialogA', dataset: {} };
  const dialogB = { name: 'dialogB', dataset: {} };
  markOpened(dialogA);
  markOpened(dialogB);
  const active = { closest: () => ({ name: 'otherDialog' }) };
  const result = topDialog([dialogB, dialogA], active);
  assert.strictEqual(result, dialogB);
});
