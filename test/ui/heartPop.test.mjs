// Herz-Moment (konzept/Heart.jsx): nur beim Liken selbst, nicht wenn der nächste Titel schon ein Favorit ist.
// Aufruf: node --test test/ui/heartPop.test.mjs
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
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

const bar = () => pc.run(() => {
  const icon = document.querySelector('footer.player .heart-icon');
  return { on: icon?.closest('button').getAttribute('aria-pressed'), pop: icon?.classList.contains('heart-pop') };
});
const row = (name) => `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("${name}"))`;
async function play(name) {
  await pc.dblclick(row(name));
  await pc.waitFor(`document.querySelector('footer.player .player-text')?.innerText.includes("${name}")`, `${name} in der Leiste`);
  await sleep(500);
}

test('Herz feiert nur den Like, nicht den Wechsel zu einem Titel, der schon Favorit ist', { skip }, async () => {
  stack.fake.favorites.clear();
  await pc.goto(stack.web);
  await pc.waitFor(`!!${row('Hells Bells').slice(3)}`, 'Startseite', 30000);
  await play('Hells Bells');
  assert.deepEqual(await bar(), { on: 'false', pop: false });
  await pc.click('footer.player button:has(.heart-icon)');
  await sleep(500);
  assert.deepEqual(await bar(), { on: 'true', pop: true }, 'der Like selbst wird gefeiert');
  // Neu laden: kein Herz hat bisher etwas gefeiert. Erst ein Titel ohne Herz, dann der gelikte
  await pc.goto(stack.web);
  await pc.waitFor(`!!${row('Hells Bells').slice(3)}`, 'Startseite', 30000);
  await sleep(1000);
  const other = await pc.run(() => [...document.querySelectorAll('.track')].map((e) => e.innerText.split('\n').find((t) => /[a-z]{3}/i.test(t))).find((t) => t && !t.includes('Hells Bells')));
  assert.ok(other, 'zweiter Titel auf der Startseite');
  await play(other);
  assert.deepEqual(await bar(), { on: 'false', pop: false }, other);
  await play('Hells Bells');
  assert.deepEqual(await bar(), { on: 'true', pop: false }, 'Titelwechsel ist kein Like');
});
