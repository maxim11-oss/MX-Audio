import test from 'node:test';
import assert from 'node:assert/strict';
import { markOpened } from '../web/src/topDialog.js';

// Kleine DOM-Attrappen: append verschiebt den Hinweis, die Uhr läuft nur im Test.
async function setup(t, name) {
  const toast = await import(`../web/src/toast.js?${name}`);
  function host(modal = false) {
    const box = {
      dataset: {},
      matches: () => modal,
      contains: (node) => node.parentNode === box,
      append: (node) => { node.parentNode = box; },
    };
    return box;
  }
  const body = host();
  const lower = host(true);
  const upper = host(true);
  const nonmodal = host();
  const classes = new Set();
  const element = {
    classList: { add: (value) => classes.add(value), remove: (value) => classes.delete(value), contains: (value) => classes.has(value) },
    setAttribute() {},
    addEventListener() {},
    querySelector: () => null,
    contains: () => false,
  };
  const oldDocument = globalThis.document;
  const document = {
    body,
    activeElement: body,
    querySelectorAll: () => [upper, lower, nonmodal],
    createElement: () => element,
  };
  globalThis.document = document;
  t.after(() => { globalThis.document = oldDocument; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  markOpened(lower);
  markOpened(upper);
  return { toast, document, body, lower, upper, element };
}

test('Hinweis folgt der Öffnungsreihenfolge und dem Dialog mit Fokus', async (t) => {
  const { toast, document, lower, upper, element } = await setup(t, 'host');
  toast.notice('Gespeichert');
  assert.equal(element.parentNode, upper);

  document.activeElement = { closest: () => lower };
  toast.notice('Aktualisiert');
  assert.equal(element.parentNode, lower);
});

test('Hinweis zieht beim Schließen um und behält seine Restzeit', async (t) => {
  const { toast, document, body, lower, upper, element } = await setup(t, 'rescue');
  document.querySelectorAll = () => [lower, upper];
  toast.notice('Gespeichert', 1000);
  assert.equal(element.parentNode, upper);
  t.mock.timers.tick(600);

  toast.rescueNotice?.(upper);
  assert.equal(element.parentNode, lower);
  document.querySelectorAll = () => [lower];
  toast.rescueNotice?.(lower);
  assert.equal(element.parentNode, body);
  assert.equal(element.textContent, 'Gespeichert');
  t.mock.timers.tick(399);
  assert.ok(element.classList.contains('show'));
  t.mock.timers.tick(1);
  assert.ok(!element.classList.contains('show'));
});
