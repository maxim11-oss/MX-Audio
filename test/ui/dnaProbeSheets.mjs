// Messstand Statistik: Vollbild-Ansichten (Top-Liste, Wochenvergleich, Jahresrückblick, Bilderserie) und Freunde.
// Aufruf: SHOTS=… [BUILD=…] node test/ui/dnaProbeSheets.mjs [Gerät,…] [font]
import { newDevice, VIEWS, shot, startStack, launchBrowser, sleep, layoutCheck, openStats, closePage, fakeStats } from './dnaProbe.mjs';

const only = (process.argv[2] || '').split(',').filter(Boolean);
const font = Number(process.argv[3] || 0) || undefined;
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const dialogCheck = (page) => page.eval(`(() => {
  const d = document.querySelector('dialog[open]'); if (!d) return { dialog: false };
  const w = innerWidth; const out = [];
  for (const el of d.querySelectorAll('*')) {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (!r.width || cs.visibility === 'hidden' || cs.display === 'none') continue;
    let p = el.parentElement, inScroll = false;
    while (p && p !== d) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll' || o === 'hidden') && p.scrollWidth > p.clientWidth + 1) { inScroll = true; break; } p = p.parentElement; }
    if (!inScroll && (r.right > w + 1 || r.left < -1)) out.push(el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' "' + (el.innerText || '').slice(0, 24).replace(/\\n/g, ' ') + '"');
  }
  return { dialog: d.className, hscroll: d.scrollWidth > d.clientWidth + 1, overflow: out.slice(0, 8) };
})()`);
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    if (only.length && !only.includes(name)) continue;
    const tag = `${name}${font ? '-gross' : ''}`;
    const page = await newDevice(browser, stack, name, { ...view, fontScale: font, cpu: 1 });
    await page.fake('*/api/music/stats*', (url) => fakeStats(new URL(url).searchParams.get('range')));
    await openStats(page);
    await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Kopf', 30000);
    await sleep(1200);
    const res = {};
    const closeDialog = async () => { await page.eval(`document.querySelector('dialog[open]')?.dispatchEvent(new Event('cancel', { cancelable: true })); document.querySelector('dialog[open]')?.close()`); await sleep(500); };
    // Top-Künstler: Alle anzeigen
    await page.click('js:[...document.querySelectorAll(".stat-block > header .ghost")].find((b) => b.innerText.includes("Alle"))');
    await sleep(900);
    res.topList = await dialogCheck(page);
    await shot(page, `${tag}-stat-toplist`);
    await closeDialog();
    // Wochen vergleichen
    await page.click('js:[...document.querySelectorAll(".stat-sub .link")].find((b) => b.innerText.includes("Wochen"))');
    await sleep(1200);
    res.weeks = await dialogCheck(page);
    await shot(page, `${tag}-stat-wochen`);
    await closeDialog();
    // Dein Jahr
    await page.click('.recap-entry');
    await sleep(1500);
    res.recap = await dialogCheck(page);
    await shot(page, `${tag}-stat-jahr`);
    await closeDialog();
    // Deine Woche (Bilderserie)
    await page.eval(`document.querySelector('.sx-recaps').scrollIntoView()`);
    const story = await page.eval(`!!document.querySelector('.story-entry, .sx-recaps button:nth-child(2)')`);
    if (story) {
      await page.click('.sx-recaps > :nth-child(2)').catch(() => {});
      await sleep(2500);
      res.story = await dialogCheck(page);
      await shot(page, `${tag}-stat-serie`);
      await closeDialog();
    }
    // Freunde
    await page.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
    await page.click('js:[...document.querySelectorAll(".stat-chips button")].find((b) => b.innerText.trim() === "Freunde")');
    await sleep(2000);
    res.friends = (await layoutCheck(page, '.stats')).overflow;
    await shot(page, `${tag}-stat-freunde`);
    console.log(tag, JSON.stringify(res));
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
