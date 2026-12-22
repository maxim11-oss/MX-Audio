// Bildschirmfotos der SongDNA-Seite (PC und Handy 390 px) für den Vorher/Nachher-Vergleich nach Umzügen im Code.
// Bewegung wird nach dem Aufbau abgeschaltet (prefers-reduced-motion), damit zwei Läufe Pixel für Pixel gleich sein können.
// Aufruf: SHOTS=/pfad/zum/ordner node test/ui/dnaShots.mjs
import { newDevice, shot, startStack, launchBrowser, sleep, closePage, SCROLLER } from './dnaProbe.mjs';

const VIEWS = { pc: { width: 1280, height: 800, mobile: false }, handy390: { width: 390, height: 844, mobile: true } };
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    const page = await newDevice(browser, stack, name, { ...view, cpu: 1 });
    // Im Teststand startet kein Ton (kein Audio-Gerät): Titel antippen, bis die Seite steht
    const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("außergewöhnlich"))`;
    if (view.mobile) {
      await page.tap(row);
      await sleep(1000);
      await page.waitFor(`!!document.querySelector('footer.player .player-cover')`, 'Leiste', 30000);
      await page.click('footer.player .player-cover');
      await page.waitFor(`!!document.querySelector('.np-card-dna .dna-card-go')`, 'Karte SongDNA', 30000);
      await page.click('.np-card-dna .dna-card-go');
    } else {
      await page.dblclick(row);
      // Der lange Titel reicht bis in die Mitte der Zeile und ist selbst ein Link auf SongDNA; sonst über die Karte rechts
      await page.waitFor(`!!document.querySelector('.now-panel-dna .dna-card-go, .dna .dna-net')`, 'Karte oder Seite SongDNA', 30000);
      if (!(await page.eval(`!!document.querySelector('.dna .dna-net')`))) await page.click('.now-panel-dna .dna-card-go');
    }
    await page.waitFor(`!!document.querySelector('.dna .dna-net')`, 'Netz', 30000).catch(async (e) => {
      await page.screenshot(`${process.env.SHOTS || '.'}/fehler-${name}.png`);
      throw e;
    });
    await sleep(2500);
    // Erst nach dem Aufbau Bewegung abschalten: so stehen Spin und Helix still, ohne den Aufbau der Seite zu ändern
    await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await sleep(1000);
    await shot(page, `${name}-oben`);
    await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(SCROLLER)}) || document.scrollingElement; el.scrollTop = el.scrollHeight; })()`);
    await sleep(1500);
    await shot(page, `${name}-unten`);
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
