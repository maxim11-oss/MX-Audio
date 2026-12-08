// Herz im Player (Teststand wie checklist.test.mjs): zwei Versionen von „Stronger“ (Album und Single), eine mit Herz.
// Aufruf: node --test test/ui/favorite.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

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


const names = Object.fromEntries(Object.entries(IDS).map(([k, v]) => [v, k]));
const server = () => [...stack.fake.favorites].map((id) => names[id]).sort();
async function playSingle(page) {
  await page.goto(stack.web);
  await page.click('input[aria-label="Musik durchsuchen"]');
  await page.type('stronger');
  const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Stronger (Single)"))`;
  await page.waitFor(`!!${row.slice(3)}`, 'Single in der Suche');
  await page.dblclick(row);
  await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.3)`, 'spielt');
}


const heart = (page) => page.run(() => document.querySelector('dialog[open] .np-heart')?.getAttribute('aria-pressed'));
async function openBig(page) {
  if (!(await page.run(() => Boolean(document.querySelector('dialog[open] .play-btn.big'))))) await page.click('footer.player .player-cover');
  await page.waitFor(`!!document.querySelector('dialog[open] .play-btn.big')`, 'großer Player offen');
  await sleep(900);
}
// Drücken und warten, bis Herz und Jellyfin ruhig sind
async function press(page) {
  await page.click('dialog[open] .np-heart');
  await sleep(1500);
}

test('Herz im großen Player: Song mit Herz auf der anderen Version zeigt grün; Druck nimmt es überall weg, nächster setzt nur diesen Titel', { skip }, async () => {
  stack.fake.favorites.clear();
  stack.fake.favorites.add(IDS.stronger);
  await playSingle(pc);
  await openBig(pc);
  assert.equal(await heart(pc), 'true', 'der Song steht in den Favoriten');
  await press(pc);
  assert.equal(await heart(pc), 'false');
  assert.deepEqual(server(), [], 'Herz muss bei Jellyfin von beiden Versionen weg sein');
  await press(pc);
  assert.equal(await heart(pc), 'true');
  assert.deepEqual(server(), ['strongerSingle'], 'genau dieser Titel, nicht die andere Version');
  await press(pc);
  assert.equal(await heart(pc), 'false');
  assert.deepEqual(server(), []);
});

test('Herz im großen Player: nach dem Neuladen zeigt es, was Jellyfin hat', { skip }, async () => {
  stack.fake.favorites.clear();
  stack.fake.favorites.add(IDS.strongerSingle);
  await playSingle(pc);
  await openBig(pc);
  assert.equal(await heart(pc), 'true');
  // Anderswo (anderes Gerät) entfernt: nach dem Neuladen darf nichts Altes grün bleiben
  stack.fake.favorites.clear();
  await playSingle(pc);
  await openBig(pc);
  assert.equal(await heart(pc), 'false');
});

test('Herz im großen Player: scheitert Jellyfin, geht das Herz zurück und eine Meldung erscheint', { skip }, async () => {
  stack.fake.favorites.clear();
  stack.fake.favorites.add(IDS.stronger);
  await playSingle(pc);
  await openBig(pc);
  stack.fake.fault.favorite = 500;
  try {
    await press(pc);
  } finally {
    stack.fake.fault.favorite = null;
  }
  assert.equal(await heart(pc), 'true', 'Herz muss zurück auf grün');
  assert.match(await pc.run(() => document.body.innerText), /nicht gespeichert/);
  assert.deepEqual(server(), ['stronger']);
  // Graue Version ohne Herz: Fehler lässt es grau
  stack.fake.favorites.clear();
  await playSingle(pc);
  await openBig(pc);
  stack.fake.fault.favorite = 500;
  try {
    await press(pc);
  } finally {
    stack.fake.fault.favorite = null;
  }
  assert.equal(await heart(pc), 'false');
  assert.deepEqual(server(), []);
});
