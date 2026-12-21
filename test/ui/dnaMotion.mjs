// Prüft SongDNA, großen Player und Sheets mit „Bewegung reduzieren“ von Anfang an (Handy, Tablet, PC).
// Aufruf: SHOTS=/pfad REDUCE=1 node test/ui/dnaMotion.mjs   (REDUCE=0: ohne reduzierte Bewegung, zum Vergleich)
import { newDevice, shot, startStack, launchBrowser, sleep, closePage } from './dnaProbe.mjs';

const REDUCE = process.env.REDUCE !== '0';
const VIEWS = {
  handy390: { width: 390, height: 844, mobile: true },
  tabletQuer: { width: 1180, height: 820, mobile: true, tablet: true },
  pc: { width: 1280, height: 800, mobile: false },
};
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
let failed = 0;
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    const page = await newDevice(browser, stack, name, { ...view, cpu: 1, media: REDUCE ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : null });
    const tag = `${name}${REDUCE ? '' : '-normal'}`;
    const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("außergewöhnlich"))`;
    try {
      if (view.mobile && !view.tablet) {
        await page.tap(row);
        await sleep(1000);
        await page.waitFor(`!!document.querySelector('footer.player .player-cover')`, 'Leiste', 30000);
        await page.click('footer.player .player-cover');
        await page.waitFor(`!!document.querySelector('.np-card-dna .dna-card-go')`, 'Karte SongDNA', 30000);
        await shot(page, `${tag}-1-player`);
        await page.click('.np-card-dna .dna-card-go');
      } else if (view.tablet) {
        await page.dblclick(row);
        await sleep(1500);
        if (!(await page.eval(`!!document.querySelector('.now-panel-dna .dna-card-go')`))) {
          await page.click('footer.player button[aria-label="Läuft gerade"]').catch(() => {});
        }
        // Teststand ist nicht immer gleich schnell: Die Seite kann schon offen sein, bevor die Karte erscheint
        await page.waitFor(`!!document.querySelector('.now-panel-dna .dna-card-go, .np-card-dna .dna-card-go, .dna .dna-net')`, 'Karte SongDNA', 30000);
        await shot(page, `${tag}-1-player`);
        if (!(await page.eval(`!!document.querySelector('.dna .dna-net')`))) await page.click('.np-card-dna .dna-card-go, .now-panel-dna .dna-card-go');
      } else {
        // PC: Die Karte steht in der rechten Spalte, von dort geht es zur Seite
        await page.dblclick(row);
        await page.waitFor(`!!document.querySelector('.now-panel-dna .dna-card-go')`, 'Karte SongDNA', 30000);
        await page.click('.now-panel-dna .dna-card-go');
      }
      await page.waitFor(`!!document.querySelector('.dna .dna-net')`, 'Netz', 15000);
      await sleep(1500);
      await shot(page, `${tag}-2-songdna`);
      console.log(name, 'OK Netz steht');
    } catch (e) {
      failed++;
      console.log(name, 'FEHLER', e.message);
      await shot(page, `${tag}-fehler`);
    }
    await closePage(page);
  }
} finally {
  await browser.close();
  await stack.stop();
  console.log(failed ? 'FEHLGESCHLAGEN' : 'ok');
  process.exit(failed ? 1 : 0);
}
