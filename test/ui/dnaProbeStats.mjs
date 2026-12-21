// Messstand Statistik: Geräte, Zeiträume, Zustände. Aufruf: SHOTS=… CPU=4 [BUILD=…] node test/ui/dnaProbeStats.mjs [Gerät,…] [font]
import { newDevice, VIEWS, shot, shotsDown, startStack, launchBrowser, sleep, measureScroll, measureIdle, layoutCheck, openStats, closePage, fakeStats } from './dnaProbe.mjs';

const only = (process.argv[2] || '').split(',').filter(Boolean);
const font = Number(process.argv[3] || 0) || undefined;
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    if (only.length && !only.includes(name)) continue;
    const page = await newDevice(browser, stack, name, { ...view, fontScale: font });
    await page.fake('*/api/music/stats*', (url) => fakeStats(new URL(url).searchParams.get('range')));
    const t0 = Date.now();
    await openStats(page);
    await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Kopf', 30000);
    const r = { firstMs: Date.now() - t0, longOpen: await page.eval('window.__perf.longTasks.slice()') };
    await sleep(1500);
    const tag = `${name}${font ? '-gross' : ''}`;
    await shotsDown(page, `${tag}-stats-woche`, 5);
    r.layout = await layoutCheck(page, '.stats');
    r.scroll = await measureScroll(page, '.page-wrap');
    for (const range of ['30', '365', 'all']) {
      await page.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
      // Zeitraum steht seit 21.12.2026 in einem Menü im Kopf
      await page.click('.stats .stat-range');
      await sleep(600);
      await page.click(`js:[...document.querySelectorAll('button.view-choice')].find((b) => b.innerText.trim() === ${JSON.stringify({ 30: 'Monat', 365: 'Jahr', all: 'Alles' }[range])})`);
      await sleep(1200);
      r[`layout-${range}`] = (await layoutCheck(page, '.stats')).overflow;
      await shot(page, `${tag}-stats-${range}`);
    }
    // Zustände: Fehler, hängender Server, leere Woche, riesige Zahlen
    let mode = 'real';
    await page.unfake();
    await page.fake('*/api/music/stats*', (url) => {
      const range = new URL(url).searchParams.get('range');
      if (mode === 'error') return { raw: true, status: 502, body: { error: 'Jellyfin ist gerade nicht erreichbar. Läuft der Server?' } };
      if (mode === 'hang') return { raw: true, delay: null };
      if (mode === 'empty') return fakeStats(range, { empty: true });
      if (mode === 'huge') return fakeStats(range, { huge: true });
      return fakeStats(range);
    });
    const note = () => page.eval(`document.querySelector('.stats .widget-note')?.innerText || null`);
    // Neue Seite je Zustand (die Statistik merkt sich den letzten Stand und zeigt ihn sofort)
    for (const [state, wait] of [['error', 1500], ['hang', 9500], ['empty', 1500], ['huge', 2000]]) {
      mode = state;
      await page.eval(`localStorage.removeItem('musikapp.statsLast')`);
      await page.reload();
      await openStats(page);
      await sleep(wait);
      r[`state-${state}`] = { note: await note(), layout: (await layoutCheck(page, '.stats')).overflow, hero: await page.eval(`document.querySelector('.stat-lead strong')?.innerText || null`) };
      await shot(page, `${tag}-stats-${state}`);
      if (state === 'error') {
        mode = 'real';
        await page.click('.stats .widget-note .link');
        await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Statistik nach Neuversuch', 20000);
        r.retryWorks = true;
      }
    }
    console.log(tag, JSON.stringify(r));
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
