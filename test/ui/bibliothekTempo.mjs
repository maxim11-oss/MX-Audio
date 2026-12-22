// Tempo der Bibliothek mit 800 Alben und einer Playlist mit 1500 Titeln, gedrosselt (kein Teil von npm test).
// Aufruf: [TEIL=raster] BUILD=/gebaute/oberflaeche CPU=4 node test/ui/bibliothekTempo.mjs
import { newDevice, startStack, launchBrowser, sleep, measureScroll, SCROLLER } from './dnaProbe.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const data = installBigLibrary({ albums: 800, longList: 1500 });
const stack = await startStack({ buildDir: process.env.BUILD });
await seedAccount(stack, data);
const browser = await launchBrowser();
try {
  const page = await newDevice(browser, stack, 'handy', { width: 390, height: 844, mobile: true, media: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  // Lange Aufgaben, die eine Handlung auslöst
  const tasks = async (name, fn, wait = 1500) => {
    const from = await page.eval('window.__perf.longTasks.length');
    await fn();
    await sleep(wait);
    const list = await page.eval(`window.__perf.longTasks.slice(${from})`);
    console.log(name.padEnd(22), 'lange Aufgaben', list.length, 'Summe', list.reduce((a, b) => a + b, 0), 'ms, längste', Math.max(0, ...list), 'ms');
  };
  const scroll = async (name) => console.log(name.padEnd(22), JSON.stringify(await measureScroll(page, SCROLLER, 3000)));
  await tasks('Bibliothek öffnen', async () => {
    await page.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
    await page.waitFor(`document.querySelectorAll('.lib-row').length > 500`, 'Bibliothek', 30000);
  }, 2500);
  await scroll('Liste scrollen');
  await page.eval(`document.querySelector('${SCROLLER}').scrollTop = 0`);
  await sleep(500);
  await tasks('Liste zu Raster', () => page.tap('button[aria-label="Als Raster zeigen"]'));
  await scroll('Raster scrollen');
  await page.eval(`document.querySelector('${SCROLLER}').scrollTop = 0`);
  await sleep(500);
  if (process.env.TEIL !== 'raster') {
  await tasks('Raster zu Liste', () => page.tap('button[aria-label="Als Liste zeigen"]'));
  await tasks('Filter Alben', () => page.tap('js:[...document.querySelectorAll("button")].find((b) => b.offsetParent && b.textContent.trim() === "Alben")'));
  await tasks('Filter aus', () => page.eval(`[...document.querySelectorAll('main button')].find((b) => b.offsetParent && (b.getAttribute('aria-label') || '').match(/Filter|aufheben|zurück/i) || b.offsetParent && b.textContent.trim() === 'Alben')?.click()`));
  await page.eval(`document.querySelector('${SCROLLER}').scrollTop = 0`);
  await tasks('Playlist 1500 öffnen', () => page.tap(`js:[...document.querySelectorAll('.lib-row .card')].find((e) => e.offsetParent && e.textContent.includes('Nachtfahrt'))`), 3500);
  await scroll('Playlist scrollen');
  }
  if (page.errors.length) console.log('Fehler im Browser:', page.errors.slice(0, 3));
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
