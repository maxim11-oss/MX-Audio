// Läuft den Messstand (dnaProbe.mjs) über alle Geräte. Aufruf: SHOTS=… CPU=4 node test/ui/dnaProbeRun.mjs [Geräte,…]
import { newDevice, VIEWS, shot, startStack, launchBrowser, sleep, measureScroll, measureIdle, layoutCheck, openSongDna, closePage, SCROLLER } from './dnaProbe.mjs';

const only = (process.argv[2] || '').split(',').filter(Boolean);
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const report = {};
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    if (only.length && !only.includes(name)) continue;
    const page = await newDevice(browser, stack, name, view);
    const r = (report[name] = {});
    r.openMs = await openSongDna(page, 'außergewöhnlich');
    await sleep(1500);
    r.longOpen = await page.eval('window.__perf.longTasks.slice()');
    await shot(page, `${name}-song-oben`);
    r.layout = await layoutCheck(page, '.dna');
    r.idle = await measureIdle(page);
    r.scroll = await measureScroll(page, SCROLLER);
    await shot(page, `${name}-song-unten`);
    console.log(name, JSON.stringify(r));
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
