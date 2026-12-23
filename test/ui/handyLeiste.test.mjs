// Handy: Leiste unten klappt beim Scrollen ein, Symbole oben rechts stehen in einer Flucht
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startAll, sleep, UI } from './helpers.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

let stack, browser, stopAll, phone;

before(async () => {
  if (UI.skip) return;
  const data = installBigLibrary();
  ({ stack, browser, stop: stopAll } = await startAll());
  await seedAccount(stack, data);
  phone = await browser.newPage({ width: 393, height: 873, mobile: true });
  await phone.goto(stack.web);
  await phone.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
  await phone.waitFor(`document.querySelectorAll('.lib-row').length > 5`, 'Bibliothek', 30000);
});

after(async () => { await stopAll?.(); });

const HIDDEN = `document.querySelector('.shell').classList.contains('nav-hidden')`;
const scroll = async (...tops) => {
  for (const top of tops) {
    await phone.eval(`document.querySelector('.page-wrap').scrollTop = ${top}`);
    await sleep(60);
  }
};

test('Handy: Leiste unten klappt beim Herunterscrollen ein und kommt beim Hochscrollen wieder', UI, async () => {
  await scroll(60, 120, 180);
  await phone.waitFor(HIDDEN, 'Leiste eingeklappt');
  await phone.waitFor(`document.querySelector('.bottom-nav').getBoundingClientRect().top >= innerHeight - 1`, 'Leiste unter dem Bildrand');
  await scroll(150, 120);
  await phone.waitFor(`!${HIDDEN}`, 'Leiste wieder da');
  // Ein Sprung (Zurück an die alte Stelle) ist kein Wischen
  await scroll(0, 3000);
  await sleep(200);
  assert.equal(await phone.eval(HIDDEN), false);
  await scroll(0);
});

test('Handy: Symbole oben rechts sind gleich groß und enden an derselben Kante', UI, async () => {
  const rows = await phone.run(() => ['.music-head', '.lib-bar'].map((row) => [...document.querySelectorAll(`${row} > .icon-btn svg`)].map((icon) => {
    const { width, right } = icon.getBoundingClientRect();
    return { width, right };
  })));
  assert.deepEqual(rows.map((row) => row.length), [2, 1]);
  assert.equal(new Set(rows.flat().map((icon) => icon.width)).size, 1);
  assert.ok(Math.abs(rows[0].at(-1).right - rows[1].at(-1).right) < 1, JSON.stringify(rows));
});
