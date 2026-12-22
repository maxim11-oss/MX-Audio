// Bedienung der Menüs: Blatt am Handy (Hinweis, Abdunkelung, Doppeltipp, Ziehen, Fokus) und Aufklappmenü am PC (Tab,
// Fenstergröße, Vorlesen). Teststand wie checklist.test.mjs. Aufruf: node --test test/ui/menuSheet.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let stack;
let browser;
let phone;
let pc;

const MORE = '.view-playlist .tracks [data-sheet]';
const GONE = '!document.querySelector("dialog.sheet-host")';
const ITEM = (text) => `[...document.querySelectorAll('.sheet-list button')].find((b) => b.textContent.includes(${JSON.stringify(text)}))`;
const touch = (type, point) => phone.cdp('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
const tapAt = async (point) => {
  await touch('touchStart', point);
  await touch('touchEnd');
};
const openPlaylist = async () => {
  if (await phone.eval(`!!document.querySelector('${MORE}')`)) return;
  await phone.tap(`js:[...document.querySelectorAll('.quick-tile')].find((t) => t.textContent.trim() === 'RAP')`);
  await phone.waitFor(`!!document.querySelector('${MORE}')`, 'Playlist mit Titeln', 30000);
  await sleep(600);
};
const openSheet = async () => {
  await openPlaylist();
  await phone.waitFor(GONE, 'kein Blatt offen');
  await sleep(450); // sonst gälte der Tipp als Doppeltipp des vorigen Tests
  await phone.tap(MORE);
  await phone.waitFor(`document.querySelector('.sheet')?.getAnimations().length === 0`, 'Blatt steht');
};
const back = () => phone.eval(`document.querySelector('dialog[open]').dispatchEvent(new Event('cancel', { cancelable: true }))`);
// Zeichnet Lage und Abdunkelung in jedem Bild auf
const record = () => phone.eval(`(() => {
  window.__frames = [];
  const on = () => {
    const d = document.querySelector('dialog.sheet-host');
    if (d) window.__frames.push({ top: Math.round(d.querySelector('.sheet').getBoundingClientRect().top), dim: Number(getComputedStyle(d, '::backdrop').opacity), closing: d.classList.contains('closing') });
    window.__raf = requestAnimationFrame(on);
  };
  on();
})()`);
const frames = () => phone.eval('(cancelAnimationFrame(window.__raf), window.__frames)');

before(async () => {
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
  phone = await browser.newPage({ width: 390, height: 844, mobile: true });
  await phone.goto(stack.web);
  await phone.waitFor(`!!document.querySelector('.card-menu[data-sheet]') && !!document.querySelector('.quick-tile')`, 'Startseite', 40000);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

test('Hinweis eines Menüeintrags bleibt stehen, wenn das Blatt schon weg ist', { skip }, async () => {
  await phone.eval(`document.querySelector('.card-menu[data-sheet]').click()`);
  await phone.waitFor(`!!${ITEM('Bibliothek')}`, 'Eintrag Bibliothek');
  await sleep(400);
  await phone.eval(`${ITEM('Bibliothek')}.click()`);
  await phone.waitFor(GONE, 'Blatt zu');
  await sleep(300);
  const toast = await phone.eval(`(() => { const t = document.querySelector('.notice-toast.show'); return t && { text: t.textContent, opacity: Number(getComputedStyle(t).opacity) }; })()`);
  assert.ok(toast?.text, 'Hinweis verschwand mit dem Blatt');
  assert.equal(toast.opacity, 1);
  await phone.waitFor(`!document.querySelector('.notice-toast.show')`, 'Hinweis geht nach seiner Zeit', 4000);
});

test('Schließen während des Öffnens: Abdunkelung springt nicht auf volle Stärke', { skip }, async () => {
  await openPlaylist();
  await record();
  // Zeit der Einfahrt gezielt setzen, damit die Prüfung nicht von der Bildrate abhängt
  await phone.eval(`(async () => {
    document.querySelector('${MORE}').click();
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    while (!document.querySelector('dialog.sheet-host')) await frame();
    const d = document.querySelector('dialog.sheet-host');
    for (const a of d.getAnimations({ subtree: true })) if (/^sheet-/.test(a.animationName)) { a.pause(); a.currentTime = 60; }
    await frame();
    await frame();
    d.dispatchEvent(new Event('cancel', { cancelable: true }));
  })()`);
  await phone.waitFor(GONE, 'Blatt zu');
  const closing = (await frames()).filter((f) => f.closing);
  assert.ok(closing.length > 3, `zu wenige Bilder: ${closing.length}`);
  assert.ok(Math.max(...closing.map((f) => f.dim)) < 0.5, `Abdunkelung blitzt auf: ${closing.map((f) => f.dim)}`);
});

test('Doppeltipp auf ⋮ lässt das Blatt offen und löst nichts aus', { skip }, async () => {
  await openPlaylist();
  await sleep(450);
  const point = await phone.center(MORE);
  await tapAt(point);
  await sleep(110);
  await tapAt(point);
  await sleep(500);
  assert.equal(await phone.eval(GONE), false, 'zweiter Tipp schloss das Blatt');
  await sleep(100);
  await tapAt({ x: 195, y: 40 });
  await phone.waitFor(GONE, 'Tippen daneben schließt weiterhin');
});

test('Schneller Wisch: Blatt und Abdunkelung sind ganz draußen, bevor das Fenster geht', { skip }, async () => {
  await openSheet();
  await record();
  // In der Seite ausgelöst: Über DevTools kämen die Bewegungen zu langsam für einen echten Wisch
  await phone.eval(`(async () => {
    const grip = document.querySelector('.sheet-grip');
    const y = grip.getBoundingClientRect().top;
    const send = (type, dy) => grip.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [new Touch({ identifier: 1, target: grip, clientX: 195, clientY: y + dy })] }));
    send('touchstart', 0);
    for (let k = 1; k <= 5; k++) {
      await new Promise((r) => setTimeout(r, 16));
      send('touchmove', k * 50);
    }
    send('touchend');
  })()`);
  await phone.waitFor(GONE, 'Blatt zu');
  const last = (await frames()).at(-1);
  assert.ok(last.dim < 0.12, `Abdunkelung verschwand bei ${last.dim}`);
  assert.ok(last.top >= 800, `Blatt verschwand bei ${last.top} von 844 px`);
});

test('Am Kopf herunterziehen schließt auch bei gescrollter Liste, in der Liste nicht', { skip }, async () => {
  await phone.resize(390, 420, true);
  await openSheet();
  const drag = async (selector) => {
    const y = await phone.eval(`(document.querySelector('.sheet-list').scrollTop = 150, document.querySelector('${selector}').getBoundingClientRect().top + 20)`);
    await touch('touchStart', { x: 195, y });
    for (let k = 1; k <= 6; k++) {
      await touch('touchMove', { x: 195, y: y + k * 20 });
      await sleep(12);
    }
    await touch('touchEnd');
    await sleep(500);
  };
  await drag('.sheet-list');
  assert.equal(await phone.eval(GONE), false, 'Scrollen in der Liste schloss das Blatt');
  await drag('.sheet-head');
  assert.equal(await phone.eval(GONE), true, 'Ziehen am Kopf schloss nicht');
  await phone.resize(390, 844, true);
});

test('Fokus kehrt auf ⋮ zurück, auch über ein zweites Fenster', { skip }, async () => {
  await openPlaylist();
  const label = await phone.eval(`document.querySelector('${MORE}').getAttribute('aria-label')`);
  const focused = `document.activeElement.getAttribute('aria-label') === ${JSON.stringify(label)}`;
  await openSheet();
  await phone.eval(`${ITEM('Zur Playlist hinzufügen')}.click()`);
  await phone.waitFor(`!!document.querySelector('dialog.atp-host') && ${GONE}`, 'Playlist-Auswahl');
  await sleep(400);
  await back();
  await phone.waitFor(`!document.querySelector('dialog[open]')`, 'Auswahl zu');
  await phone.waitFor(focused, 'Fokus auf ⋮', 2000);
});

test('Schlummern im großen Player: per Pfeiltaste erreichbar, Fokus bleibt im Menü', { skip }, async () => {
  await openPlaylist();
  await phone.eval(`document.querySelector('.view-playlist .tracks li .track, .view-playlist .tracks li button').click()`);
  await phone.waitFor(`!!document.querySelector('.player-now')`, 'Mini-Player');
  await sleep(600);
  await phone.eval(`document.querySelector('.player-now').click()`);
  await phone.waitFor(`!!document.querySelector('dialog.np[open] [data-sheet]')`, 'großer Player');
  await sleep(700);
  await phone.eval(`document.querySelector('dialog.np [data-sheet]').click()`);
  await phone.waitFor(`!!${ITEM('Schlummern')}`, 'Zeile Schlummern');
  await sleep(500);
  const key = async (k) => {
    await phone.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }))`);
  };
  await key('Home');
  const count = await phone.eval(`document.querySelectorAll('.sheet-list button').length`);
  let reached = false;
  for (let i = 0; i < count && !reached; i++) {
    reached = await phone.eval(`document.activeElement === ${ITEM('Schlummern')}`);
    if (!reached) await key('ArrowDown');
  }
  assert.ok(reached, 'Pfeiltasten überspringen Schlummern');
  await phone.eval(`${ITEM('Schlummern')}.click()`);
  await phone.waitFor(`document.activeElement.textContent === 'Schlummern: 15 Minuten'`, 'Fokus auf der ersten Zeit', 2000);
  await back();
  await phone.waitFor(GONE, 'Blatt zu');
});

test('PC: Menü hat Namen und Rolle, Tab und Größenänderung schließen es', { skip }, async () => {
  pc = await browser.newPage({ width: 1280, height: 800 });
  await pc.goto(stack.web);
  const CARD = `[...document.querySelectorAll('.card')].find((e) => e.innerText.split('\\n')[0] === 'Graduation')`;
  await pc.waitFor(`!!(${CARD})`, 'Karte', 40000);
  await pc.eval(`(${CARD}).click()`);
  const BUTTON = `document.querySelector('.tracks .icon-btn[popovertarget]')`;
  await pc.waitFor(`!!${BUTTON}`, 'Titel mit Menü');
  await sleep(600);
  const open = async () => {
    await pc.click(`js:${BUTTON}`);
    await pc.waitFor(`!!document.activeElement.closest('.menu:popover-open')`, 'Menü offen mit Fokus');
  };
  const shut = `!document.querySelector('.menu:popover-open')`;
  await open();
  const names = await pc.eval(`[${BUTTON}.getAttribute('aria-haspopup'), document.querySelector('.menu:popover-open').getAttribute('aria-label') === ${BUTTON}.getAttribute('aria-label')]`);
  assert.deepEqual(names, ['menu', true]);
  const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
  await pc.cdp('Input.dispatchKeyEvent', { ...tab, type: 'rawKeyDown' });
  await pc.cdp('Input.dispatchKeyEvent', { ...tab, type: 'keyUp' });
  await pc.waitFor(shut, 'Tab schließt', 2000);
  assert.notEqual(await pc.eval('document.activeElement.tagName'), 'BODY');
  await open();
  await pc.resize(900, 500, false);
  await pc.waitFor(shut, 'Größenänderung schließt', 2000);
});

test('Keine Fehler im Browser', { skip }, () => {
  assert.deepEqual(phone.errors, []);
  assert.deepEqual(pc.errors, []);
});
