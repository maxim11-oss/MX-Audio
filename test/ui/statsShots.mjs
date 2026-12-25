// Bilder der Statistik für den Vorher/Nachher-Vergleich, mit den Demo-Daten aus statsDemo.mjs.
// Aufruf: SHOTS=/ordner [BUILD=/gebaute/oberfläche] [DAY_SHIFT=-2] node test/ui/statsShots.mjs [handy,pc,tablet] [Teil,…]
import { closePage, launchBrowser, layoutCheck, openStats, shot, sleep, startStack } from './dnaProbe.mjs';
import { demoDevice, pick, tab } from './statsDemo.mjs';

const VIEWS = { handy: { width: 390, height: 844, mobile: true }, pc: { width: 1280, height: 800 }, breit: { width: 1920, height: 1080 }, tablet: { width: 820, height: 1180, mobile: true, tablet: true } };
const only = (process.argv[2] || 'handy,pc').split(',');
const parts = (process.argv[3] || '').split(',').filter(Boolean);
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
try {
  for (const name of only) {
    const view = VIEWS[name];
    const page = await demoDevice(browser, stack, name, view);
    const wants = (part) => !parts.length || parts.includes(part);
    const step = async (part, fn) => {
      if (!wants(part)) return;
      try {
        await fn();
      } catch (e) {
        console.error(`${name}-${part}: ${e.message}`);
        await shot(page, `${name}-${part}-abbruch`).catch(() => {});
      }
    };
    // Die ganze Seite auf einem Bild: Fenster so hoch wie der Inhalt
    const whole = async (part) => {
      const h = await page.eval(`document.querySelector('.page-wrap').scrollHeight + innerHeight - document.querySelector('.page-wrap').clientHeight`);
      await page.resize(view.width, Math.min(6000, h), Boolean(view.mobile));
      await sleep(1600);
      await shot(page, `${name}-${part}-ganz`);
      await page.resize(view.width, view.height, Boolean(view.mobile));
      await sleep(300);
    };
    const check = async (part) => {
      const found = await layoutCheck(page, '.stats');
      if (found.overflow.length || found.hscroll) console.log(`${name}-${part} Überlauf`, JSON.stringify(found.overflow));
      if (view.mobile && part === 'woche') console.log(`${name} kleine Tippflächen`, JSON.stringify(found.small));
    };
    const fresh = async (mode) => {
      page.demo.mode = mode;
      await page.eval(`localStorage.removeItem('musikapp.statsLast')`);
      await page.reload();
      await openStats(page);
    };
    const close = async () => {
      await page.eval(`document.querySelector('dialog[open] .icon-btn, dialog[open] .ghost')?.click()`);
      await sleep(600);
    };
    await fresh('ok');
    await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Kopf', 30000);
    await sleep(1800);
    await step('woche', async () => {
      await shot(page, `${name}-woche`);
      await check('woche');
      await whole('woche');
    });
    for (const [range, part] of [['month', 'monat'], ['year', 'jahr'], ['all', 'alles']]) {
      await step(part, async () => {
        await pick(page, range);
        await sleep(1800);
        await page.hoverAt(5, 5);
        await sleep(300);
        await shot(page, `${name}-${part}`);
        await check(part);
        await whole(part);
      });
    }
    // Diagramm mit gewählter Säule und Uhrzeitfeld
    await step('diagramm', async () => {
      await pick(page, 'month');
      await sleep(1200);
      const at = await page.center('.bars');
      await sleep(900);
      const x = await page.eval(`(() => { const b = document.querySelectorAll('.bars button')[11].getBoundingClientRect(); return b.x + b.width / 2; })()`);
      if (view.mobile) {
        await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: at.y }] });
        await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else await page.hoverAt(x, at.y);
      await sleep(500);
      await shot(page, `${name}-diagramm`);
      await page.center('.heat');
      await sleep(900);
      const cell = await page.eval(`(() => { const b = document.querySelectorAll('.heat-row')[3].querySelectorAll('i')[8].getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
      if (view.mobile) {
        await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [cell] });
        await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else await page.hoverAt(cell.x, cell.y);
      await sleep(500);
      await shot(page, `${name}-uhrzeit`);
    });
    // „Alle anzeigen“: Titel, Künstler und Alben
    const all = async (who) => {
      await page.eval(`[...document.querySelectorAll('.top-block .ghost')].find((e) => e.offsetParent).click()`);
      await sleep(1500);
      await shot(page, `${name}-${who}-alle-titel`);
      for (const kind of ['Künstler', 'Alben']) {
        await page.click(`js:[...document.querySelectorAll('.top-page .stat-tabs button')].find((b) => b.innerText.trim() === '${kind}')`);
        await sleep(1300);
        await shot(page, `${name}-${who}-alle-${kind === 'Alben' ? 'alben' : 'kuenstler'}`);
      }
      await page.eval('history.back()');
      await sleep(900);
    };
    await step('liste', async () => {
      await page.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
      await all('ich');
      await page.click('.sx-weeks');
      await sleep(1300);
      await shot(page, `${name}-wochen`);
      await close();
    });
    // Spalte der Freunde: beim Scrollen noch da, eingeklappt, nach dem Neuladen immer noch eingeklappt
    await step('spalte', async () => {
      const at = () => page.eval(`JSON.stringify([...document.querySelectorAll('.sx-aside, .sx-aside-in, .sx-main')].map((e) => { const b = e.getBoundingClientRect(); return [e.className, Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; }))`);
      await page.eval(`document.querySelector('.page-wrap').scrollTop = 900`);
      await sleep(500);
      console.log('gescrollt', await at());
      await shot(page, `${name}-spalte-gescrollt`);
      await page.click('.sx-fold');
      await sleep(600);
      await page.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
      await sleep(400);
      await shot(page, `${name}-spalte-zu`);
      await page.reload();
      await openStats(page);
      await page.waitFor(`!!document.querySelector('.sx-aside.folded .act-line')`, 'bleibt eingeklappt');
      await page.click('.sx-fold');
      await page.waitFor(`!!document.querySelector('.sx-aside:not(.folded)')`, 'wieder offen');
    });
    await step('geschmack', async () => {
      await tab(page, 'Freunde');
      await sleep(1500);
      await page.eval(`document.querySelector('.tastes').scrollIntoView()`);
      await sleep(500);
      await shot(page, `${name}-geschmack`);
      await tab(page, 'Ich');
    });
    await step('freunde', async () => {
      await pick(page, '7');
      await sleep(800);
      await tab(page, 'Freunde');
      await sleep(2000);
      await page.hoverAt(5, 5);
      await shot(page, `${name}-freunde`);
      await check('freunde');
      await whole('freunde');
      await page.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
      await all('freunde');
      await tab(page, 'Ich');
    });
    await step('lastfm', async () => {
      page.demo.lastfm = true;
      await fresh('ok');
      await sleep(2500);
      await shot(page, `${name}-lastfm`);
      page.demo.lastfm = false;
    });
    for (const [mode, part, wait] of [['thin', 'wenig', 2200], ['empty', 'leer', 1800], ['hang', 'laden', 1500], ['error', 'fehler', 3800]]) {
      await step(part, async () => {
        await fresh(mode);
        await sleep(wait);
        await shot(page, `${name}-${part}`);
        if (part === 'wenig') await whole(part);
        if (part === 'laden') {
          await tab(page, 'Freunde');
          await sleep(1000);
          await shot(page, `${name}-laden-freunde`);
        }
      });
    }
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
