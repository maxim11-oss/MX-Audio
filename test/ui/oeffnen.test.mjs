// Handy: Beim Öffnen von Album, Playlist und Favoriten blitzt nichts anderes auf (konzept/platte.js, Cover.jsx,
// pendingHead in PlaylistParts.jsx). Das Netz ist langsam gestellt: Die Titel kommen erst nach der Landung des Covers.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startAll, sleep, UI } from './helpers.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

let stack, browser, stopAll, phone;
const VIEW = ".music > [class^='view-']";

before(async () => {
  if (UI.skip) return;
  const data = installBigLibrary();
  ({ stack, browser, stop: stopAll } = await startAll());
  await seedAccount(stack, data);
  phone = await browser.newPage({ width: 393, height: 873, mobile: true });
  await phone.goto(stack.web);
  await phone.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
  await phone.waitFor(`document.querySelectorAll('.lib-row').length > 5`, 'Bibliothek', 30000);
  await sleep(800);
  await phone.cdp('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 1e6, uploadThroughput: 1e6 });
});
after(async () => { await stopAll?.(); });

const row = (pattern) => `js:[...document.querySelectorAll('.lib-row')].filter((r) => r.offsetParent && ${pattern}.test(r.innerText.replace(/\\s+/g, ' '))).map((r) => (r.matches('button') ? r : r.querySelector('button')))[0]`;
const home = async () => {
  await phone.eval(`history.back()`);
  await phone.waitFor(`!history.state?.musicDepth && !document.querySelector(${JSON.stringify(VIEW)}) && !document.querySelector('.platte')`, 'zurück');
};

// Schreibt bei jedem Bild mit, was im Kopf steht, bis stop() aufgerufen wird
const watch = () => phone.run((view) => {
  const log = (window.__log = { heads: [], pictures: [], dim: [], again: [], under: [] });
  const add = (list, node) => node && !list.includes(node) && list.push(node);
  const step = () => {
    if (window.__log !== log) return;
    const page = document.querySelector(view);
    const flying = document.querySelector('.platte');
    const head = page?.querySelector('.detail');
    const picture = page?.querySelector('.detail > :is(.cover, .mix-art, .liked-art)');
    add(log.heads, head);
    add(log.pictures, picture);
    // Nach der Landung: Das Bild ist ganz da, und nichts läuft ein zweites Mal ein
    if (picture && !flying && page.querySelector('h1')) {
      const seen = [picture, ...picture.querySelectorAll('img')].map((e) => Number(getComputedStyle(e).opacity));
      if (Math.min(...seen) < 0.95) log.dim.push(seen.join());
      const late = page.querySelector('.tracks');
      if (late && Number(getComputedStyle(late).opacity) < 0.95) log.again.push(getComputedStyle(late).opacity);
    }
    // Wo die Fläche liegt, darf nichts von der alten Seite davorstehen
    const sheet = document.querySelector('.platte-flaeche')?.getBoundingClientRect();
    const [x, y] = [180, 420];
    if (sheet && !page?.matches('.view-album') && sheet.left < x && sheet.right > x && sheet.top < y && sheet.bottom > y) {
      const top = document.elementFromPoint(x, y);
      if (!top?.closest('.platte-farbe')) log.under.push(top?.className || top?.tagName);
    }
    requestAnimationFrame(step);
  };
  step();
}, VIEW);
const stop = () => phone.run(() => {
  const { heads, pictures, dim, again, under } = window.__log;
  window.__log = null;
  return { heads: heads.length, pictures: pictures.length, dim, again, under, art: pictures.at(-1)?.className };
});
async function openWatched(target) {
  await watch();
  await phone.tap(target);
  await phone.waitFor(`document.querySelectorAll("${VIEW} .tracks .track").length > 0 && !document.querySelector('.platte')`, 'Titel da', 30000);
  // Danach kommt noch das große Cover
  await sleep(1300);
  return stop();
}
const steady = (seen) => assert.deepEqual({ heads: seen.heads, pictures: seen.pictures, dim: seen.dim, again: seen.again }, { heads: 1, pictures: 1, dim: [], again: [] });

test('Album: Cover und Liste bleiben stehen, wenn die Daten nachkommen', UI, async () => {
  const seen = await openWatched(row('/Südwind.*Album/'));
  await home();
  steady(seen);
});

test('Favoriten: Das Herz der Kachel bleibt das Bild der Seite', UI, async () => {
  const seen = await openWatched(row('/Favoriten/'));
  await home();
  steady(seen);
  assert.match(seen.art, /liked-art/);
});

test('Playlist: Kopf und Bild bleiben dieselben', UI, async () => {
  for (const name of ['/Sommer 2026/', '/Nachtfahrt.*Playlist/']) {
    const seen = await openWatched(row(name));
    await home();
    steady(seen);
  }
});

test('Vom Künstler zum Album: Die alte Seite steht nicht vor der Farbfläche', UI, async () => {
  await phone.tap(row('/Künstler/'));
  await phone.waitFor(`!!document.querySelector('.view-artist .card')`, 'Alben des Künstlers', 30000);
  await sleep(500);
  const seen = await openWatched('.view-artist .card');
  assert.deepEqual(seen.under, []);
});
