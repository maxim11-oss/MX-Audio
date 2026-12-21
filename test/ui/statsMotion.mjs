// Wechsel zwischen Zeiträumen und Ich/Freunde in der Statistik: Bilder währenddessen und ob der Kopf je verschwindet.
// Aufruf: SHOTS=/ordner [BUILD=…] node test/ui/statsMotion.mjs. Kein Teil von npm test.
import { closePage, launchBrowser, openStats, shot, sleep, startStack } from './dnaProbe.mjs';
import { demoDevice, pick, tab } from './statsDemo.mjs';

const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
// Je Bild: steht eine Zahl da, wie hoch ist die Seite, wo liegt der Kopf
const WATCH = `(() => { window.__log = []; const t0 = performance.now(); const tick = () => {
  const hero = [...document.querySelectorAll('.stats .sx-hero')].find((e) => e.offsetParent); const r = hero?.querySelector('strong').getBoundingClientRect();
  window.__log.push([Math.round(performance.now() - t0), r ? Math.round(r.top) : null, hero?.querySelector('strong').innerText.replace(/\\s+/g, ' ') || null, document.querySelector('.page-wrap').scrollHeight]);
  if (performance.now() - t0 < 2600) requestAnimationFrame(tick); }; tick(); })()`;
const summary = `(() => { const out = []; let last = ''; for (const [t, top, text, h] of window.__log) { const key = [top, text, h].join('|'); if (key !== last) out.push(t + ' ms: Kopf ' + top + ', ' + text + ', Höhe ' + h); last = key; } return out; })()`;
try {
  for (const [name, view] of [['handy', { width: 390, height: 844, mobile: true }], ['pc', { width: 1280, height: 800 }]]) {
    const page = await demoDevice(browser, stack, name, view);
    await page.goto(stack.web);
    await openStats(page);
    await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Kopf', 30000);
    await sleep(2500);
    page.demo.delay = 1200;
    const run = async (label, act) => {
      await page.eval(WATCH);
      await act();
      for (const ms of [150, 450, 700, 350]) {
        await sleep(ms);
        await shot(page, `${name}-${label}-${ms}`);
      }
      await sleep(1600);
      console.log(name, label, JSON.stringify(await page.eval(summary), null, 1));
    };
    await run('jahr', () => pick(page, 'year'));
    await run('freunde', () => tab(page, 'Freunde'));
    await run('ich', () => tab(page, 'Ich'));
    page.demo.mode = 'hang';
    await pick(page, 'all');
    await sleep(9000);
    await shot(page, `${name}-haengt`);
    console.log(name, 'hängt:', await page.eval(`document.querySelector('.sx-late')?.innerText`));
    page.demo.mode = 'ok';
    await page.click('.sx-late .link');
    await sleep(2500);
    console.log(name, 'danach:', await page.eval(`document.querySelector('.sx-hero')?.innerText`));
    page.demo.mode = 'error';
    page.demo.delay = 0;
    await pick(page, 'month');
    await sleep(4000);
    console.log(name, 'Fehler:', await page.eval(`[...document.querySelectorAll('.stats .widget-note')].map((e) => e.innerText).join(' / ')`));
    if (page.errors.length) console.log(name, 'Fehler im Browser', page.errors.slice(0, 5));
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
