// Kosten des Netzes am gedrosselten Handy und am PC: Öffnen (längste Aufgabe), Aufbau, Wischen im Netz und Ruhezustand
// (laufende Animationen, Arbeit je Sekunde). Immer allein laufen lassen, sonst sind die Werte wertlos.
// Aufruf: [BUILD=…] CPU=4 node test/ui/dnaCost.mjs [Durchgänge]
import { newDevice, startStack, launchBrowser, sleep, closePage, trace } from './dnaProbe.mjs';

const RUNS = Number(process.argv[2] || 3);
const VIEWS = { handy: { width: 390, height: 844, mobile: true }, pc: { width: 1280, height: 800, mobile: false } };
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
// Titel antippen, Karte im Player (Handy) oder in der rechten Spalte (PC) öffnen; Zeit vom Tipp bis das Netz steht (ms)
async function openSongDna(page, phone) {
  const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("außergewöhnlich"))`;
  await (phone ? page.tap(row) : page.dblclick(row));
  await page.waitFor(`!!document.querySelector('footer.player .player-cover')`, 'Leiste', 30000);
  await sleep(1000);
  if (phone) await page.click('footer.player .player-cover');
  await page.waitFor(`!!document.querySelector('.np-card-dna .dna-card-go, .now-panel-dna .dna-card-go')`, 'Karte', 30000);
  await sleep(1500);
  await page.eval(`window.__perf.longTasks.length = 0`);
  const t0 = Date.now();
  await page.click('.np-card-dna .dna-card-go, .now-panel-dna .dna-card-go');
  await page.waitFor(`!!document.querySelector('.dna .dna-net')`, 'Netz', 30000);
  return Date.now() - t0;
}
const work = (sums) => (sums.RunTask || 0) + (sums.RasterTask || 0);
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    const all = [];
    for (let run = 0; run < RUNS; run++) {
      const page = await newDevice(browser, stack, `${name}${run}`, view);
      const r = {};
      r.oeffnenMs = await openSongDna(page, view.mobile);
      await sleep(2500);
      r.laengsteAufgabe = Math.max(0, ...(await page.eval('window.__perf.longTasks.slice()')));
      // Musik anhalten: gemessen wird nur, was die Seite selbst tut
      await page.eval(`document.querySelector('footer.player .play-btn')?.click()`);
      await page.eval(`document.querySelector('.dna-net').scrollIntoView({ block: 'center' })`);
      await sleep(4000);
      r.endlos = await page.eval(`document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('.dna, .dna-net')).length`);
      const idle = await trace(page, () => sleep(3000));
      r.ruheMsProSek = Math.round(work(idle) / 3);
      r.ruhePaint = Math.round((idle.Paint || 0) / 3);
      r.wischen = await page.eval(`(async () => {
        const el = document.querySelector('.dna-net'); const max = el.scrollWidth - el.clientWidth;
        const times = []; let last = performance.now(); const t0 = last;
        await new Promise((done) => { const step = (now) => { times.push(now - last); last = now; const p = Math.min(1, (now - t0) / 2000); el.scrollLeft = max * (0.5 - Math.cos(p * Math.PI) / 2); p < 1 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); });
        times.shift();
        return { fps: Math.round(1000 / (times.reduce((a, b) => a + b, 0) / times.length)), schlechtestesBild: Math.round(Math.max(...times)) };
      })()`);
      all.push(r);
      await closePage(page);
    }
    for (const r of all) console.log(name, JSON.stringify(r));
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
