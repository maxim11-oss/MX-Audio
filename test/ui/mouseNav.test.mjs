// Maus zurück und vor auf der Musikseite (Maxim 18.12.: „geht 2 Tabs zurück“, „auch nach vorne“).
// Entwurf Qwen3-Coder, von Claude korrigiert.
// Aufruf: node --test test/ui/mouseNav.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let stack;
let browser;
let pc;

before(async () => {
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
  pc = await browser.newPage();
  await pc.goto(stack.web);
  await pc.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 30000);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

async function settledHome(page) {
  await page.waitFor('document.querySelectorAll(".card").length > 0', 'Startseite');
  await sleep(2800);
}

async function openAlbum(page, name) {
  await page.goto(stack.web);
  await settledHome(page);
  await page.click(`js:[...document.querySelectorAll(".card")].find((e) => e.innerText.split("\\n")[0] === ${JSON.stringify(name)})`);
  await page.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === ${JSON.stringify(name)}) && document.querySelectorAll('.tracks .track').length > 0`, `Albumseite ${name}`);
  // Cover und Farbe kommen nach; erst klicken, wenn nichts mehr verrutscht
  await sleep(1000);
}

const heading = (name) => `[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === ${JSON.stringify(name)} && h.offsetParent)`;
const depth = (page) => page.run(() => history.state?.musicDepth ?? 0);

async function mouse(page, button) {
  for (const type of ['mouseMoved','mousePressed','mouseReleased']) {
    await page.cdp('Input.dispatchMouseEvent', {
      type,
      x: 600,
      y: 400,
      button,
      buttons: type === 'mousePressed' ? (button === 'back' ? 8 : 16) : 0,
      clickCount: 1
    });
  }
  await sleep(1200);
}

test('Maus zurück und vor: je ein Schritt, Vor öffnet die verlassene Seite wieder', { skip }, async () => {

  await openAlbum(pc, 'Graduation');

  // Künstler-Link klicken
  await pc.click('js:[...document.querySelectorAll(".detail button, .detail a")].find((e) => e.innerText.trim() === "Kanye West")');
  await pc.waitFor(heading('Kanye West'), 'Künstlerseite');

  // Zurück
  await mouse(pc, 'back');
  await pc.waitFor(heading('Graduation'), 'zurück auf der Albumseite');
  assert.equal(await depth(pc), 1, 'genau ein Schritt zurück');

  // Vor
  await mouse(pc, 'forward');
  await pc.waitFor(heading('Kanye West'), 'Künstlerseite');
  assert.equal(await depth(pc), 2);

  // Zweimal zurück
  await mouse(pc, 'back');
  await sleep(1200);
  await mouse(pc, 'back');
  await sleep(1200);
  assert.equal(await depth(pc), 0);
  assert.ok(!(await pc.run(() => Boolean(document.querySelector('.detail')))), 'wieder auf der Startseite');
});
