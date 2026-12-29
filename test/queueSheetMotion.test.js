// Ziehen am Warteschlangen-Blatt (queueSheet in web/src/queueGestures.js): Bewegungen werden bis zum nächsten Bild
// gebündelt, dabei wird nicht neu gemessen, und ein abgebrochenes Ziehen bleibt an der Ausgangslage.
// Aufruf: node --test test/queueSheetMotion.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

const frames = new Map();
let frameId = 0;
globalThis.window = { innerHeight: 600, matchMedia: () => ({ matches: false }) };
globalThis.requestAnimationFrame = (fn) => (frames.set(++frameId, fn), frameId);
globalThis.cancelAnimationFrame = (id) => frames.delete(id);
globalThis.getComputedStyle = () => ({ transform: '' });
// Beim Aufsetzen ruht das Blatt auf halber Höhe: 600 / 3
globalThis.DOMMatrixReadOnly = class {
  m42 = 200;
};

const { queueSheet } = await loadWith('queueGestures.js', {
  'haptics.js': 'export const tap = () => {};',
  'react-dom': 'export const flushSync = (fn) => fn();',
});

function fakeSheet() {
  const listeners = {};
  const writes = [];
  let transform = '';
  const sheet = {
    measured: 0,
    writes,
    dataset: {},
    isConnected: false,
    get offsetHeight() {
      this.measured++;
      return 600;
    },
    style: {
      get transform() {
        return transform;
      },
      set transform(value) {
        transform = value;
        writes.push(value);
      },
      setProperty() {},
      removeProperty() {},
    },
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener() {},
    touch(type, y) {
      listeners[type]({
        type,
        touches: [{ clientX: 100, clientY: y }],
        target: { closest: (selector) => (selector === '.head' ? sheet : null) },
        timeStamp: 0,
        cancelable: true,
        preventDefault() {},
      });
    },
  };
  return sheet;
}

const runFrames = () => {
  const due = [...frames.values()];
  frames.clear();
  due.forEach((fn) => fn());
};

test('Warteschlange ziehen: ein Bild für viele Bewegungen, Abbruch führt zurück', () => {
  const sheet = fakeSheet();
  const ctl = queueSheet(sheet, { animateIn: false, head: '.head' });
  try {
    sheet.touch('touchstart', 300);
    sheet.touch('touchmove', 320);
    const measured = sheet.measured;
    sheet.writes.length = 0;
    for (let y = 325; y <= 420; y += 5) sheet.touch('touchmove', y);
    assert.equal(sheet.measured, measured, 'beim Bewegen erneut gemessen');
    assert.equal(frames.size, 1);
    assert.deepEqual(sheet.writes, [], 'vor dem Bild schon verschoben');
    runFrames();
    // 200 px Ausgangslage + 100 px Weg seit der Richtungsentscheidung
    assert.deepEqual(sheet.writes, ['translate3d(0, 300px, 0)']);

    // Noch eine Bewegung, deren Bild beim Abbruch aussteht
    sheet.touch('touchmove', 460);
    assert.equal(frames.size, 1);
    sheet.touch('touchcancel', 460);
    assert.equal(sheet.style.transform, 'translate3d(0, 200px, 0)');
    runFrames();
    assert.equal(sheet.style.transform, 'translate3d(0, 200px, 0)');
  } finally {
    ctl.destroy();
  }
});
