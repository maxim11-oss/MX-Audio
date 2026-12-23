// Flüssigkeit am Handy (kein Teil von npm test): Wischen, Seitenwechsel, Player und Songtext bei laufender Musik, in der
// Auflösung eines echten Handys. Je Schritt: Hauptthread (ms), Rechenzeit fürs Zeichnen (GPU-Prozess, hier in Software,
// also ein Maß für die Bildpunkte), Bilder über 25 und 50 ms bei gedrosselter CPU, längste Aufgabe.
// Aufruf: BUILD=/gebaut [RUNDEN=3] [KURZ=1] [NUR=Name] [SPUR=1] [CPU=4] [OUT=/x.json] [PROFIL=1] node test/ui/handyTempo.mjs
import fs from 'node:fs';
import { launchBrowser, newDevice, profile, SCROLLER, sleep, startStack } from './dnaProbe.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const ROUNDS = Number(process.env.RUNDEN || 3);
const CPU = Number(process.env.CPU || 4);
const LINES = Array.from({ length: 90 }, (_, i) => ({ Start: Math.round(i * 1.37 * 1e7), Text: i % 5 === 3 ? 'Diese Zeile ist länger und braucht am Handy ganz sicher mehr als zwei Reihen Platz' : `Zeile ${i + 1} mit etwas Text dahinter` }));
const data = installBigLibrary({ albums: 800, longList: 1500, songs: 1504, favorites: 1500 });
const stack = await startStack({ buildDir: process.env.BUILD || null });
await seedAccount(stack, data);
const browser = await launchBrowser();
const all = {};
const metrics = async (page) => Object.fromEntries((await page.cdp('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
// Rechenzeit des Prozesses, der die Bilder zusammensetzt: nur Prozesse dieses Browsers
const gpuTime = () => {
  let ticks = 0;
  for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try {
      if (!fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('--type=gpu-process')) continue;
      const env = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      if (!env.includes('mx-ui-chrome-')) continue;
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
      ticks += Number(stat[11]) + Number(stat[12]);
    } catch {
      // Prozess schon weg
    }
  }
  return ticks * 10;
};
// SPUR=1: Woraus die langen Aufgaben (über 25 ms) bestehen
async function spur(page, name, run) {
  const events = [];
  const off = page.on('Tracing.dataCollected', (p) => events.push(...p.value));
  await page.cdp('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
  await run();
  const done = new Promise((resolve) => page.on('Tracing.tracingComplete', resolve));
  await page.cdp('Tracing.end');
  await done;
  off();
  const main = events.filter((e) => e.ph === 'X' && e.dur > 1500);
  console.log(`— ${name}`);
  for (const task of main.filter((e) => /RunTask/.test(e.name) && e.dur > 25000)) {
    console.log(`  Aufgabe ${Math.round(task.dur / 1000)} ms`);
    const inside = main.filter((e) => e !== task && e.tid === task.tid && e.pid === task.pid && e.ts >= task.ts && e.ts + e.dur <= task.ts + task.dur).sort((a, b) => a.ts - b.ts);
    for (const e of inside) {
      const d = e.args?.data || {};
      console.log(`    +${Math.round((e.ts - task.ts) / 1000)} ${e.name} ${(e.dur / 1000).toFixed(1)} ms ${d.functionName || d.type || ''} ${d.url ? `${d.url.split('/').pop()}:${d.lineNumber}` : ''} ${e.args?.elementCount ? `Elemente ${e.args.elementCount}` : ''}`);
    }
  }
}
const FRAMES = `(() => { window.__f = []; let last = 0; const go = (t) => { if (last) window.__f.push(t - last); last = t; window.__fr = requestAnimationFrame(go); }; window.__fr = requestAnimationFrame(go); })()`;
async function step(page, name, action, settle = 900, frames = true) {
  // KURZ=1: ohne Wischen und Ruhe, nur Öffnen und Wechseln
  if (process.env.KURZ && /wischen|\(6 s\)/.test(name)) return;
  if (process.env.NUR && !new RegExp(process.env.NUR).test(name)) {
    await action();
    await sleep(settle);
    return;
  }
  await page.eval('window.__perf.longTasks.length = 0');
  if (frames) await page.eval(FRAMES);
  const a = await metrics(page);
  const g = gpuTime();
  const run = async () => {
    await action();
    await sleep(settle);
  };
  if (process.env.PROFIL) console.log(`— ${name}\n   ${(await profile(page, run, 12)).join('\n   ')}`);
  else if (process.env.SPUR) await spur(page, name, run);
  else await run();
  const b = await metrics(page);
  const gpu = gpuTime() - g;
  const ms = (k) => Math.round((b[k] - a[k]) * 1000);
  const got = await page.eval(`(() => { cancelAnimationFrame(window.__fr); const f = ${frames} ? window.__f : []; return { ueber25: f.filter((x) => x > 25).length, ueber50: f.filter((x) => x > 50).length, schlimmstes: Math.round(Math.max(0, ...f)), laengste: Math.max(0, ...window.__perf.longTasks) }; })()`);
  const row = { gesamt: ms('TaskDuration'), skript: ms('ScriptDuration'), stil: ms('RecalcStyleDuration'), layout: ms('LayoutDuration'), zeichnen: gpu, ...got };
  const slot = (all[name] ||= {});
  for (const [k, v] of Object.entries(row)) (slot[k] ||= []).push(v);
}
const tab = (page, label) => page.tap(`js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("${label}"))`);
// Wischen mit echtem Finger: Chromium rollt selbst nach, wie im WebView
const swipe = (page, times, distance, speed = 3500) => page.cdp('Input.synthesizeScrollGesture', { x: 190, y: 500, yDistance: -distance, speed, repeatCount: times - 1, repeatDelayMs: 60, gestureSourceType: 'touch' });
try {
  for (let round = 0; round < ROUNDS; round++) {
    const page = await newDevice(browser, stack, `handy${round}`, { width: 390, height: 844, mobile: true, cpu: 1 });
    await page.cdp('Network.setBlockedURLs', { urls: ['*/api/videos/*'] });
    await page.fake('*/api/music/lyrics*', () => ({ Lyrics: LINES }));
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await page.cdp('Performance.enable');
    await page.reload();
    await page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 60000);
    await page.eval(`(() => { const next = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (run) => (run.name === 'tick' ? 0 : next(run)); })()`);
    await sleep(4000);
    await page.cdp('Emulation.setCPUThrottlingRate', { rate: CPU });
    await step(page, 'Startseite wischen', () => swipe(page, 5, 600), 500);
    await step(page, 'Bibliothek öffnen', () => tab(page, 'Bibliothek'), 1500);
    await step(page, 'Bibliothek wischen', () => swipe(page, 12, 600), 500);
    await step(page, 'Zurück zum Start', () => tab(page, 'Start'), 1200);
    await step(page, 'Bibliothek wieder öffnen', () => tab(page, 'Bibliothek'), 1200);
    await page.eval(`document.querySelector('${SCROLLER}').scrollTop = 0`);
    await sleep(500);
    await step(page, 'Playlist öffnen', async () => {
      await page.tap(`js:[...document.querySelectorAll('.lib-row .card')].find((e) => e.offsetParent && e.textContent.includes('Nachtfahrt'))`);
      await page.waitFor(`document.querySelectorAll('.tracks .track').length >= 10`, 'Playlist', 30000);
    }, 1500);
    await step(page, 'Titel starten', () => page.tap('.tracks .track .track-title'), 2500);
    await page.waitFor('[...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0.2)', 'spielt', 20000);
    await step(page, 'Playlist wischen, Musik läuft', () => swipe(page, 14, 600), 500);
    await step(page, 'Musik läuft, Leiste (6 s)', () => sleep(6000), 0, false);
    await step(page, 'Player öffnen', () => page.tap('footer.player .player-cover'), 1200);
    await page.waitFor('!!document.querySelector(".np-live-hit")', 'Songtextzeile');
    await step(page, 'Player offen (6 s)', () => sleep(6000), 0, false);
    await step(page, 'Nächster Titel', () => page.tap(`js:[...document.querySelectorAll('.np [aria-label="Weiter"]')].find((b) => b.getClientRects().length)`), 1500);
    await page.waitFor('!!document.querySelector(".np-live-hit")', 'Songtextzeile');
    await sleep(1500);
    await step(page, 'Songtext öffnen', () => page.tap('.np-live-hit'), 1200);
    await step(page, 'Songtext läuft (6 s)', () => sleep(6000), 0, false);
    await step(page, 'Songtext wischen', () => swipe(page, 4, 400), 300);
    await step(page, 'Songtext schließen', () => page.tap('.np-sheet-head .icon-btn'), 900);
    await step(page, 'Warteschlange öffnen', () => page.tap('.np-extras-phone [aria-label="Warteschlange"]'), 1200);
    if (page.errors?.length) console.error('Fehler:', page.errors.slice(0, 3));
    if (process.env.BILD) await page.screenshot(process.env.BILD);
    // Sonst gilt dieses Gerät noch als spielend, und die nächste Runde steuert es fern, statt selbst zu spielen
    await page.eval(`[...document.querySelectorAll('audio')].forEach((a) => a.pause())`);
    await sleep(1500);
    await page.close();
  }
} catch (e) {
  console.error(e);
} finally {
  const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const out = Object.fromEntries(Object.entries(all).map(([s, vals]) => [s, Object.fromEntries(Object.entries(vals).map(([k, l]) => [k, median(l)]))]));
  for (const [s, vals] of Object.entries(out)) console.log(s.padEnd(32), Object.entries(vals).map(([k, x]) => `${k}=${x}`).join('  '));
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
  await browser.close();
  await stack.stop();
  process.exit(0);
}
