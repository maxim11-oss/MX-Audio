// Statistik gedrosselt messen (Zeitraum wechseln, durchscrollen) und alle Zahlen der Seite ausgeben, um
// zwei Oberflächen zu vergleichen. Aufruf: BUILD=/gebaute/oberfläche node test/ui/statsPerf.mjs. Kein Teil von npm test.
import { createHash } from 'node:crypto';
import { closePage, launchBrowser, openStats, sleep, startStack } from './dnaProbe.mjs';
import { demoDevice, pick, tab } from './statsDemo.mjs';

const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const START = `(() => { window.__f = []; window.__long = 0; const id = (window.__run = (window.__run || 0) + 1); window.__obs?.disconnect(); window.__obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => { window.__long += e.duration; })); window.__obs.observe({ type: 'longtask' }); let last = performance.now(); const t = (n) => { if (window.__run !== id) return; window.__f.push(n - last); last = n; requestAnimationFrame(t); }; requestAnimationFrame(t); })()`;
const STOP = `(() => { window.__run += 1; const f = window.__f.slice(1).sort((a, b) => a - b); return { bilder: f.length, p95: Math.round(f[Math.floor(f.length * 0.95)]), max: Math.round(f.at(-1)), ueber50: f.filter((x) => x > 50).length, longtask: Math.round(window.__long) }; })()`;
// Alle Zahlen ohne Rücksicht auf den Aufbau: große Zahl, Fakten, Kacheln, Karten (die ersten sechs), Säulen
const NUMBERS = `(() => { const vis = (s) => [...document.querySelectorAll('.stats ' + s)].filter((e) => e.offsetParent); const digits = (e) => (e.textContent.match(/[\\d.]+(?=\\s*(Wiederg|Titel|Min))/g) || []).join(' ');
  return JSON.stringify({ kopf: vis('.stat-lead strong').map((e) => e.innerText.replace(/\\s+/g, ' ')), fakten: vis('.stat-sub').map(digits), kacheln: vis('.stat-tile').map(digits), karten: vis('.stat-albums').flatMap((r) => [...r.children].slice(0, 6).map(digits)), titel: vis('.track').map((e) => (e.querySelector('.track-plays')?.textContent.match(/^[\\d.]+/) || [''])[0]), saeulen: vis('.bars button').map((e) => e.getAttribute('aria-label')) }); })()`;
try {
  for (const [name, view] of [['handy', { width: 390, height: 844, mobile: true }], ['pc', { width: 1280, height: 800 }]]) {
    const page = await demoDevice(browser, stack, name, view);
    await page.goto(stack.web);
    await openStats(page);
    await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Kopf', 30000);
    await sleep(2500);
    for (const range of ['7', 'month', 'year', 'all']) {
      await pick(page, range);
      await sleep(1800);
      const text = await page.eval(NUMBERS);
      console.log(name, range, createHash('sha1').update(text).digest('hex').slice(0, 10), JSON.parse(text).kopf[0]);
    }
    await tab(page, 'Freunde');
    await sleep(1800);
    const group = await page.eval(NUMBERS);
    console.log(name, 'freunde', createHash('sha1').update(group).digest('hex').slice(0, 10), JSON.parse(group).kopf[0]);
    await tab(page, 'Ich');
    await sleep(500);
    await page.cdp('Emulation.setCPUThrottlingRate', { rate: 4 });
    for (let round = 0; round < 3; round++) {
      await page.eval(START);
      for (const range of ['7', 'year']) {
        await pick(page, range);
        await sleep(900);
      }
      console.log(name, 'Wechsel', JSON.stringify(await page.eval(STOP)));
      await page.eval(START);
      await page.eval(`new Promise((done) => { const el = document.querySelector('.page-wrap'); el.scrollTop = 0; const end = el.scrollHeight - el.clientHeight; const t0 = performance.now(); const go = (n) => { const k = Math.min(1, (n - t0) / 3000); el.scrollTop = end * k; k < 1 ? requestAnimationFrame(go) : done(); }; requestAnimationFrame(go); })`);
      console.log(name, 'Scrollen', JSON.stringify(await page.eval(STOP)));
    }
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
