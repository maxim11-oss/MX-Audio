// Bildschirmfotos der Bibliothek links am PC (Raster, Liste, Kompakt) für den Vorher/Nachher-Vergleich.
// Aufruf: SHOTS=/ordner [BUILD=/gebaute/oberflaeche] [BREITE=460] node test/ui/seitenleisteShots.mjs
import { newDevice, shot, startStack, launchBrowser, sleep } from './dnaProbe.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const data = installBigLibrary();
const stack = await startStack({ buildDir: process.env.BUILD || null });
await seedAccount(stack, data);
const browser = await launchBrowser();
const width = Number(process.env.BREITE || 460);

try {
  const page = await newDevice(browser, stack, 'pc', { width: 1440, height: 900, mobile: false, cpu: 1, media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  for (const view of ['grid', 'list', 'compact']) {
    await page.goto(stack.web);
    await page.eval(`localStorage.setItem('musikapp.sideWidth', '${width}'); localStorage.setItem('musikapp.sideView', '${view}'); localStorage.setItem('musikapp.sideFilter', 'all')`);
    await page.goto(stack.web);
    await page.waitFor(`document.querySelectorAll('.side-lib .lib-row').length > 5`, 'Bibliothek', 30000);
    await sleep(1500);
    await shot(page, `pc-${view}`);
  }
} finally {
  await browser.close?.();
  await stack.stop?.();
}
process.exit(0);
