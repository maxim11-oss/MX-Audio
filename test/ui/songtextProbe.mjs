// Messung und Bewegungsfolgen für den Songtext (kein Teil von npm test).
// Aufruf: BUILD=/gebaut [CPU=4] [FILM=/ordner] node test/ui/songtextProbe.mjs
import fs from 'node:fs';
import { newDevice, startStack, launchBrowser, sleep, trace } from './dnaProbe.mjs';

const lines = Array.from({ length: 60 }, (_, i) => ({ Start: Math.round(i * 1.37 * 1e7), Text: i % 5 === 3 ? 'Diese Zeile ist länger und braucht am Handy ganz sicher mehr als zwei Reihen Platz' : `Zeile ${i + 1} mit etwas Text dahinter` }));
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const film = async (page, name, action, ms) => {
  if (!process.env.FILM) return;
  const dir = `${process.env.FILM}/${name}`;
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  const off = page.on('Page.screencastFrame', (p) => {
    fs.writeFileSync(`${dir}/${String(n++).padStart(3, '0')}.jpg`, Buffer.from(p.data, 'base64'));
    page.cdp('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
  });
  await page.cdp('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 });
  await action();
  await sleep(ms);
  await page.cdp('Page.stopScreencast');
  off();
};
try {
  const page = await newDevice(browser, stack, 'probe', { width: 390, height: 844, mobile: true, cpu: 1 });
  await page.cdp('Network.setBlockedURLs', { urls: ['*/api/videos/*'] });
  await page.fake('*/api/music/lyrics*', () => ({ Lyrics: lines }));
  await page.goto(stack.web);
  await page.waitFor('!!document.querySelector(".track")', 'Start', 40000);
  await page.dblclick('js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Stronger"))');
  await page.waitFor('[...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0.2)', 'spielt', 20000);
  if (!(await page.eval('!!document.querySelector("dialog.np[open]")'))) await page.click('footer.player .player-cover');
  await page.waitFor('!!document.querySelector(".np-live-hit")');
  await sleep(1200);
  await page.click('.np-live-hit');
  await page.waitFor('!!document.querySelector(".lyrics-full .np-lyrics button[aria-current]")');
  await sleep(1000);
  await film(page, 'zeilenwechsel', () => page.eval('0'), 3200);
  await page.cdp('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU || 4) });
  await sleep(500);
  // Wie spät wechselt die Zeile gegenüber „Beginn minus Vorlauf“?
  await page.eval(`(() => {
    const starts = ${JSON.stringify(lines.map((l) => l.Start / 1e7))};
    const audio = [...document.querySelectorAll('audio')].find((a) => !a.paused);
    const box = document.querySelector('.np-lyrics');
    const rows = [...box.querySelectorAll('button')];
    window.__late = [];
    new MutationObserver((list) => { for (const m of list) if (m.target.getAttribute('aria-current')) { const i = rows.indexOf(m.target); window.__late.push(Math.round((audio.currentTime - (starts[i] - 0.25)) * 1000)); } }).observe(box, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  })()`);
  const sums = await trace(page, async () => {
    await page.eval(`(async () => { window.__t = []; let last = performance.now(); const end = last + 16000; await new Promise((done) => { const f = (now) => { window.__t.push(now - last); last = now; now < end ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); }); })()`);
  });
  const out = await page.eval(`(() => { const t = window.__t.slice(1).sort((a, b) => a - b); return { bilder: t.length, median: +t[t.length >> 1].toFixed(1), p95: +t[Math.floor(t.length * 0.95)].toFixed(1), p99: +t[Math.floor(t.length * 0.99)].toFixed(1), max: +t.at(-1).toFixed(1), ueber34: t.filter((x) => x > 34).length, langeAufgaben: window.__perf.longTasks.length, zuSpaet: window.__late }; })()`);
  console.log(JSON.stringify({ ...out, trace: sums }));
  await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
  if (process.env.FILM) {
    await page.click('.np-sheet-head .icon-btn');
    await sleep(700);
    await page.tap('.np-extras-phone [aria-label="Warteschlange"]');
    await sleep(800);
    const g = await page.eval(`(() => { const r = document.querySelector('.np-queue .queue-grip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, h: document.querySelector('.np-queue li').offsetHeight }; })()`);
    const touch = (type, x, y) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await film(page, 'umsortieren', async () => {
      await touch('touchStart', g.x, g.y);
      for (let i = 1; i <= 24; i++) {
        await touch('touchMove', g.x, g.y + (g.h * 2.3 * i) / 24);
        await sleep(25);
      }
      await sleep(250);
      await touch('touchEnd');
    }, 700);
    await film(page, 'entfernen', async () => {
      await touch('touchStart', 220, g.y);
      for (let i = 1; i <= 12; i++) {
        await touch('touchMove', 220 - i * 12, g.y);
        await sleep(16);
      }
      await touch('touchEnd');
    }, 700);
  }
  if (page.errors.length) console.error(page.errors.slice(0, 3));
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
