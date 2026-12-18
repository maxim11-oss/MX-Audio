// Bildschirmfotos für den Vorher/Nachher-Vergleich des Looks: Startseite, Album, großer Player, Handy und PC.
// Aufruf: SHOTS=/pfad/zum/ordner node test/ui/lookShots.mjs
import { newDevice, shot, startStack, launchBrowser, sleep, closePage, SCROLLER } from './dnaProbe.mjs';

const VIEWS = { pc: { width: 1280, height: 800, mobile: false }, handy: { width: 390, height: 844, mobile: true } };
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const step = async (page, name, fn) => {
  try {
    await fn();
    await sleep(1500);
    await shot(page, name);
  } catch (e) {
    console.error(`${name}: ${e.message}`);
    await shot(page, `${name}-fehler`).catch(() => {});
  }
};
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    const page = await newDevice(browser, stack, name, { ...view, cpu: 1 });
    await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await step(page, `${name}-1-start`, async () => {});
    await step(page, `${name}-2-start-unten`, () => page.eval(`(() => { const el = document.querySelector(${JSON.stringify(SCROLLER)}) || document.scrollingElement; el.scrollTop = 700; })()`));
    await step(page, `${name}-3-album`, async () => {
      await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(SCROLLER)}) || document.scrollingElement; el.scrollTop = 0; })()`);
      await page.click('.album-card .card');
      await sleep(1500);
    });
    await step(page, `${name}-4-player`, async () => {
      await page.goto(page.__web || stack.web);
      await page.waitFor('!!document.querySelector(".track")', 'Start', 30000);
      const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Hells Bells"))`;
      if (view.mobile) await page.tap(row);
      else await page.dblclick(row);
      await sleep(1500);
      await page.click(view.mobile ? 'footer.player .player-cover' : 'footer.player .player-cover');
      await sleep(1500);
    });
    // Startseite mit geladenem Titel: Erst dann gibt es eine Coverfarbe für die Tönung oben
    await step(page, `${name}-5-start-mit-titel`, async () => {
      await page.goto(page.__web || stack.web);
      await page.waitFor('!!document.querySelector(".track")', 'Start', 30000);
      await sleep(2000);
    });
    // Bibliothek am Handy mit Coverfarbe oben: die Filterleiste darf darauf keinen schwarzen Balken zeigen
    if (view.mobile) {
      await step(page, `${name}-6-bibliothek`, async () => {
        await page.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
        await page.waitFor(`!!document.querySelector('main .tabs.shelf')`, 'Bibliothek', 30000);
      });
      await step(page, `${name}-7-bibliothek-unten`, () => page.eval(`(() => { const el = document.querySelector(${JSON.stringify(SCROLLER)}) || document.scrollingElement; el.scrollTop = 400; })()`));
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
