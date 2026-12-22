// Bottom-Sheet am Handy (Video vom 14.12.2026): Das Blatt muss von unten hereingleiten und beim Schließen mit seiner
// Abdunkelung zusammen ausblenden. Fehler damals: showModal() fokussierte einen Knopf im noch verschobenen Blatt, der
// Dialog (overflow: hidden) scrollte dorthin, und das Blatt stand sofort oben (im Android-WebView kurz zu hoch).
// Teststand wie checklist.test.mjs. Aufruf: node --test test/ui/sheet.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startAll, UI } from './helpers.mjs';

let stack;
let browser;
let stopAll;
let phone;

before(async () => {
  if (UI.skip) return;
  ({ stack, browser, stop: stopAll } = await startAll());
  phone = await browser.newPage({ width: 412, height: 915, mobile: true });
  await phone.goto(stack.web);
  await phone.waitFor('!!document.querySelector("[data-sheet]")', 'Startseite mit Menüknopf', 30000);
});
after(async () => {
  await stopAll?.();
});

// Im Browser: Blatt öffnen und 400 ms lang in jedem Bild messen
const OPEN = `(async () => {
  document.querySelector('[data-sheet]').click();
  const frames = [];
  const t0 = performance.now();
  while (performance.now() - t0 < 400) {
    const d = document.querySelector('dialog.sheet-host');
    const s = d?.querySelector('.sheet');
    if (s) frames.push({ scroll: d.scrollTop, top: Math.round(s.getBoundingClientRect().top) });
    await new Promise((r) => requestAnimationFrame(r));
  }
  return frames;
})()`;

test('Sheet gleitet von unten herein, der Dialog scrollt nicht', UI, async () => {
  const frames = await phone.eval(OPEN);
  assert.ok(frames.length > 3, `zu wenige Bilder: ${frames.length}`);
  assert.equal(Math.max(...frames.map((f) => f.scroll)), 0, 'Dialog gescrollt');
  const first = frames[0].top;
  const last = frames.at(-1).top;
  assert.ok(first - last >= 100, `kein Hereingleiten: erstes Bild ${first} px, letztes ${last} px`);
});

test('Tippen auf die Abdunkelung: Sheet und Abdunkelung blenden zusammen aus', UI, async () => {
  const mid = await phone.eval(`(async () => {
    const d = document.querySelector('dialog.sheet-host');
    // Nur Herunterdrücken schließt nicht (sonst bekäme der Knopf darunter den Rest der Berührung), erst das ganze Tippen
    d.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    if (d.classList.contains('closing')) return { early: true };
    d.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // Jedes Bild ansehen, bis das Blatt weg ist: ein einzelner Blick nach fester Zeit träfe unter Last daneben
    const seen = [];
    const t0 = performance.now();
    while (d.isConnected && performance.now() - t0 < 3000) {
      seen.push([Math.round(performance.now() - t0), Number(getComputedStyle(d, '::backdrop').opacity)]);
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { seen };
  })()`);
  assert.ok(!mid.early, 'schloss schon beim Herunterdrücken');
  assert.ok(mid.seen.length, 'Dialog schon weg');
  // Bis das Blatt weg ist, muss die Abdunkelung sichtbar abnehmen, nicht auf einen Schlag oder gar nicht …
  const list = mid.seen.map(([ms, o]) => `${ms} ms: ${o}`).join(', ');
  assert.ok(mid.seen.some(([, o]) => o > 0.05 && o < 0.95), `Abdunkelung blendet nicht mit aus: ${list}`);
  // … und in den ersten 100 ms darf sie noch nicht weg sein, sonst eilte sie dem Blatt voraus
  assert.ok(mid.seen.every(([ms, o]) => ms > 100 || o > 0.05), `Abdunkelung vor dem Blatt weg: ${list}`);
  await phone.waitFor('!document.querySelector("dialog.sheet-host")', 'Sheet geschlossen', 5000);
});

test('Warteschlange lässt sich während des Einrastens ohne Sprung greifen', UI, async () => {
  const { start, before, after } = await phone.eval(`(async () => {
    const { queueSheet } = await import('/src/queueGestures.js');
    const sheet = document.createElement('div');
    sheet.className = 'queue queue-sheet';
    sheet.style.height = '600px';
    document.body.append(sheet);
    const ctl = queueSheet(sheet, { animateIn: false, head: '.queue-sheet' });
    const top = () => sheet.getBoundingClientRect().top;
    const touch = (type, y) => {
      const point = new Touch({ identifier: 1, target: sheet, clientX: 100, clientY: y });
      sheet.dispatchEvent(new TouchEvent(type, { touches: [point], cancelable: true }));
    };
    try {
      const start = top();
      ctl.toggle();
      touch('touchstart', 240);
      // Zeit gezielt vorsetzen, damit die Messung unabhängig von der Bildrate ist.
      const move = sheet.getAnimations().find((a) => a.transitionProperty === 'transform');
      move.pause();
      move.currentTime = move.effect.getTiming().duration / 3;
      const before = top();
      touch('touchmove', 220);
      return { start, before, after: top() };
    } finally {
      ctl.destroy();
      sheet.remove();
    }
  })()`);
  assert.ok(start - before > 20, 'Blatt hat sich noch nicht bewegt');
  assert.ok(Math.abs(after - before) < 2, `Sprung beim Greifen von ${before} auf ${after} px`);
});
