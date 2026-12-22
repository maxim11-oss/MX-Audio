// Tempo der ganzen App messen: Start, Scrollen, Album, Abspielen, großer Player, Reiter, Suche und vor allem die
// Rechenzeit, während ruhig Musik läuft (Akku). Gezählt wird die Zeit auf dem Hauptthread (Performance.getMetrics),
// die auf einem ausgelasteten Rechner viel weniger schwankt als Bilder pro Sekunde. Kein Teil von npm test.
// Aufruf: BUILD=/gebaute/oberfläche RUNDEN=3 node test/ui/tempo.mjs [handy|pc]   (Ausgabe: Mediane, JSON in OUT)
import fs from 'node:fs';
import { launchBrowser, newDevice, SCROLLER, sleep, startStack } from './dnaProbe.mjs';

const ROUNDS = Number(process.env.RUNDEN || 3);
const VIEWS = { handy: { width: 390, height: 844, mobile: true, cpu: 4 }, pc: { width: 1440, height: 900, mobile: false, cpu: 2 } };
const only = process.argv[2];
const metrics = async (page) => Object.fromEntries((await page.cdp('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const all = {};
const note = (view, step, values) => {
  const slot = ((all[view] ||= {})[step] ||= {});
  for (const [k, v] of Object.entries(values)) (slot[k] ||= []).push(v);
};
const TITLE = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Hells Bells"))`;

// Eine Aktion samt der Ruhe danach; ms je Art, dazu die längste Aufgabe
async function measure(page, view, step, action, settle = 1500) {
  await page.eval('window.__perf.longTasks.length = 0');
  const a = await metrics(page);
  await action();
  await sleep(settle);
  const b = await metrics(page);
  const ms = (k) => Math.round((b[k] - a[k]) * 1000);
  const long = await page.eval('window.__perf.longTasks.slice()');
  note(view, step, { gesamt: ms('TaskDuration'), skript: ms('ScriptDuration'), stil: ms('RecalcStyleDuration'), layout: ms('LayoutDuration'), stilZahl: b.RecalcStyleCount - a.RecalcStyleCount, laengste: Math.max(0, ...long) });
}
// Der Bildzähler der Messhilfe (dnaProbe.mjs) fordert selbst jedes Bild an. Beim Messen muss er schweigen, sonst rechnet
// der Hauptthread für Animationen mit, die der Browser sonst ohne ihn abspielt
const quiet = (page) => page.eval(`(() => { const next = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (run) => (run.name === 'tick' ? 0 : next(run)); })()`);
const scroll = (page) =>
  page.eval(`new Promise((done) => { const el = document.querySelector('${SCROLLER}'); el.scrollTop = 0; const end = el.scrollHeight - el.clientHeight; const t0 = performance.now(); const go = (n) => { const k = Math.min(1, (n - t0) / 2000); el.scrollTop = end * k; k < 1 ? requestAnimationFrame(go) : done(); }; requestAnimationFrame(go); })`);

const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
try {
  for (let round = 0; round < ROUNDS; round++) {
    for (const [name, view] of Object.entries(VIEWS)) {
      if (only && only !== name) continue;
      const page = await newDevice(browser, stack, `${name}${round}`, view);
      const press = (sel) => (view.mobile ? page.tap(sel) : page.click(sel));
      await page.cdp('Performance.enable');
      // Zweiter Start wie am Gerät: alles schon im Zwischenspeicher
      const t0 = Date.now();
      await page.reload();
      await page.waitFor('!!document.querySelector(".track")', 'Startseite', 60000);
      note(name, 'Start', { bisTitel: Date.now() - t0 });
      await quiet(page);
      await sleep(6000);
      const m = await metrics(page);
      note(name, 'Start', { gesamt: Math.round(m.TaskDuration * 1000), skript: Math.round(m.ScriptDuration * 1000), stil: Math.round(m.RecalcStyleDuration * 1000), layout: Math.round(m.LayoutDuration * 1000) });
      note(name, 'Ruhe ohne Musik (10 s)', {});
      await measure(page, name, 'Ruhe ohne Musik (10 s)', () => sleep(10000), 0);
      await measure(page, name, 'Startseite scrollen', () => scroll(page), 300);
      await page.eval(`document.querySelector('${SCROLLER}').scrollTop = 0`);
      await measure(page, name, 'Album öffnen', () => page.click('.album-card .card'));
      await measure(page, name, 'Zurück', () => page.eval('history.back()'));
      await page.goto(page.__web || stack.web);
      await page.waitFor('!!document.querySelector(".track")', 'Startseite', 60000);
      await quiet(page);
      await sleep(4000);
      await measure(page, name, 'Titel abspielen', () => (view.mobile ? page.tap(TITLE) : page.dblclick(TITLE)), 3000);
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`, 'spielt', 20000);
      await sleep(3000);
      await measure(page, name, 'Musik läuft, Leiste (10 s)', () => sleep(10000), 0);
      await measure(page, name, 'Player öffnen', () => page.click('footer.player .player-cover'));
      await measure(page, name, 'Musik läuft, Player offen (10 s)', () => sleep(10000), 0);
      const end = await metrics(page);
      note(name, 'Speicher', { heapMB: Math.round(end.JSHeapUsedSize / 1048576), knoten: end.Nodes, lauscher: end.JSEventListeners });
      if (page.errors?.length) console.error(name, 'Fehler:', page.errors.slice(0, 3));
      await page.eval(`[...document.querySelectorAll('audio')].forEach((a) => a.pause())`);
      await sleep(500);
      await page.close();
    }
  }
} catch (e) {
  console.error(e);
} finally {
  const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const out = Object.fromEntries(Object.entries(all).map(([v, steps]) => [v, Object.fromEntries(Object.entries(steps).map(([s, vals]) => [s, Object.fromEntries(Object.entries(vals).map(([k, l]) => [k, median(l)]))]))]));
  for (const [v, steps] of Object.entries(out)) for (const [s, vals] of Object.entries(steps)) console.log(v.padEnd(6), s.padEnd(34), Object.entries(vals).map(([k, x]) => `${k}=${x}`).join('  '));
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
  await browser.close();
  await stack.stop();
  process.exit(0);
}
