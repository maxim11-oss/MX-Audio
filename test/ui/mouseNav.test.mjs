// Maus zurück und vor auf der Musikseite (Maxim 18.12.: „geht 2 Tabs zurück“, „auch nach vorne“).
// Entwurf Qwen3-Coder, von Claude korrigiert.
// Aufruf: node --test test/ui/mouseNav.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { heading, HOME, openAlbum, sleep, startAll, UI } from './helpers.mjs';

let stack;
let browser;
let stopAll;
let pc;

before(async () => {
  if (UI.skip) return;
  ({ stack, browser, stop: stopAll } = await startAll());
  pc = await browser.newPage();
  await pc.goto(stack.web);
  await pc.waitFor(HOME, 'Startseite', 30000);
});
after(async () => {
  await stopAll?.();
});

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
  // Ein Druck darf nur einen Schritt auslösen: einem zweiten Zeit lassen, dann erst zählen
  await sleep(1200);
}

test('Maus zurück und vor: je ein Schritt, Vor öffnet die verlassene Seite wieder', UI, async () => {

  await openAlbum(pc, stack.web, 'Graduation');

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
  await mouse(pc, 'back');
  await pc.waitFor(`(history.state?.musicDepth ?? 0) === 0 && !document.querySelector('.detail')`, 'Startseite');
  assert.equal(await depth(pc), 0);
  assert.ok(!(await pc.run(() => Boolean(document.querySelector('.detail')))), 'wieder auf der Startseite');
});
