// Herz im Player (Teststand wie checklist.test.mjs): zwei Versionen von „Stronger“ (Album und Single), eine mit Herz.
// Aufruf: node --test test/ui/favorite.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { IDS } from './fakeJellyfin.mjs';
import { HOME, openBig, playedFor, sleep, startAll, UI } from './helpers.mjs';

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


const names = Object.fromEntries(Object.entries(IDS).map(([k, v]) => [v, k]));
const server = () => [...stack.fake.favorites].map((id) => names[id]).sort();
async function playSingle(page) {
  await page.goto(stack.web);
  await page.click('input[aria-label="Musik durchsuchen"]');
  await page.type('stronger');
  const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Stronger (Single)"))`;
  await page.waitFor(`!!${row.slice(3)}`, 'Single in der Suche');
  await page.dblclick(row);
  await page.waitFor(playedFor(0.3), 'spielt');
}


const heart = (page) => page.run(() => document.querySelector('dialog[open] .np-heart')?.getAttribute('aria-pressed'));
const shows = (value) => `document.querySelector('dialog[open] .np-heart')?.getAttribute('aria-pressed') === '${value}'`;
// Drücken und warten, bis Herz und Jellyfin den erwarteten Stand haben und dabei bleiben
async function press(page, value, saved, done = null) {
  await page.click('dialog[open] .np-heart');
  if (done) await page.waitFor(done, 'Antwort von Jellyfin');
  await page.waitFor(shows(value), `Herz ${value}`);
  const same = () => JSON.stringify(server()) === JSON.stringify(saved);
  for (const end = Date.now() + 10000; !same() && Date.now() < end; ) await sleep(50);
  await sleep(500);
  assert.equal(await heart(page), value);
  assert.deepEqual(server(), saved);
}
const FAILED = `document.body.innerText.includes('nicht gespeichert')`;

test('Herz im großen Player: Song mit Herz auf der anderen Version zeigt grün; Druck nimmt es überall weg, nächster setzt nur diesen Titel', UI, async () => {
  stack.fake.favorites.clear();
  stack.fake.favorites.add(IDS.stronger);
  await playSingle(pc);
  await openBig(pc);
  await pc.waitFor(shows(true), 'der Song steht in den Favoriten');
  // Das Herz muss bei Jellyfin von beiden Versionen weg sein
  await press(pc, 'false', []);
  // Genau dieser Titel, nicht die andere Version
  await press(pc, 'true', ['strongerSingle']);
  await press(pc, 'false', []);
});

test('Herz im großen Player: nach dem Neuladen zeigt es, was Jellyfin hat', UI, async () => {
  stack.fake.favorites.clear();
  stack.fake.favorites.add(IDS.strongerSingle);
  await playSingle(pc);
  await openBig(pc);
  await pc.waitFor(shows(true), 'Herz an');
  // Anderswo (anderes Gerät) entfernt: nach dem Neuladen darf nichts Altes grün bleiben
  stack.fake.favorites.clear();
  await playSingle(pc);
  await openBig(pc);
  await sleep(900);
  assert.equal(await heart(pc), 'false');
});

test('Herz im großen Player: scheitert Jellyfin, geht das Herz zurück und eine Meldung erscheint', UI, async () => {
  stack.fake.favorites.clear();
  stack.fake.favorites.add(IDS.stronger);
  await playSingle(pc);
  await openBig(pc);
  await pc.waitFor(shows(true), 'Herz an');
  stack.fake.fault.favorite = 500;
  try {
    // Nach der Meldung muss das Herz zurück auf grün sein
    await press(pc, 'true', ['stronger'], FAILED);
  } finally {
    stack.fake.fault.favorite = null;
  }
  // Graue Version ohne Herz: Fehler lässt es grau
  stack.fake.favorites.clear();
  await playSingle(pc);
  await openBig(pc);
  stack.fake.fault.favorite = 500;
  try {
    await press(pc, 'false', [], FAILED);
  } finally {
    stack.fake.fault.favorite = null;
  }
});
