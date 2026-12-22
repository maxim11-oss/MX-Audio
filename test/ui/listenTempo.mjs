// Tempo langer Listen (kein Teil von npm test): Playlist und Favoriten mit 3000 Titeln, Bibliothek mit 1500 Alben,
// Warteschlange mit 3000 Titeln. Gemessen wird die Zeit auf dem Hauptthread (Performance.getMetrics), dazu Zählwerte, die auf
// einem ausgelasteten Rechner nicht schwanken: DOM-Knoten, Ereignis-Lauscher und wie viele Zeilen React neu zeichnet.
// Geprüft wird auch, ob Zurück an die alte Stelle führt.
// Aufruf: BUILD=/gebaute/oberfläche OUT=/tmp/x.json TEIL=bibliothek,liste,schlange DPR=3 node test/ui/listenTempo.mjs [handy|pc]
import fs from 'node:fs';
import { launchBrowser, newDevice, SCROLLER, sleep, startStack } from './dnaProbe.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const SONGS = 3004; // nicht durch 3 teilbar: Die Playlists nehmen jeden dritten Titel, so kommt keiner doppelt vor
const part = (name) => !process.env.TEIL || process.env.TEIL.split(',').includes(name);
const VIEWS = { handy: { width: 390, height: 844, mobile: true, cpu: 4 }, pc: { width: 1440, height: 900, mobile: false, cpu: 2 } };
const only = process.argv[2];
const data = installBigLibrary({ albums: 1500, longList: 3000, songs: SONGS, favorites: 3000 });
const stack = await startStack({ buildDir: process.env.BUILD || null });
await seedAccount(stack, data);
const browser = await launchBrowser();
const all = {};
const metrics = async (page) => Object.fromEntries((await page.cdp('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const quiet = (page) => page.eval(`(() => { const next = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (run) => (run.name === 'tick' ? 0 : next(run)); })()`);
const count = (page, sel) => page.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length || e.offsetParent !== null).length`);

async function measure(page, view, step, action, { settle = 1200, extra } = {}) {
  await page.eval('window.__perf.longTasks.length = 0');
  const a = await metrics(page);
  const got = await action();
  await sleep(settle);
  const b = await metrics(page);
  const ms = (k) => Math.round((b[k] - a[k]) * 1000);
  const long = await page.eval('window.__perf.longTasks.slice()');
  const row = { gesamt: ms('TaskDuration'), skript: ms('ScriptDuration'), stil: ms('RecalcStyleDuration'), layout: ms('LayoutDuration'), laengste: Math.max(0, ...long), langeSumme: long.reduce((x, y) => x + y, 0), ...(extra ? await extra(got) : {}) };
  (all[view] ||= {})[step] = row;
  console.log(view.padEnd(6), step.padEnd(34), Object.entries(row).map(([k, v]) => `${k}=${v}`).join('  '));
  return got;
}
// Speicher nach dem Aufräumen: Knoten im Dokument, Lauscher, Heap
async function weight(page) {
  await page.cdp('HeapProfiler.collectGarbage');
  const m = await metrics(page);
  // Entpackte Bilder: Millionen Bildpunkte aller geladenen Cover
  const bildMP = await page.eval(`Math.round([...document.images].reduce((sum, img) => sum + img.naturalWidth * img.naturalHeight, 0) / 1e5) / 10`);
  return { bildMP, elemente: await page.eval('document.querySelectorAll("*").length'), lauscher: m.JSEventListeners, heapMB: Math.round(m.JSHeapUsedSize / 1048576) };
}
// Zeile für Zeile gleich viel Arbeit, egal wie schnell der Rechner ist: je Bild ein fester Schritt, bis das Ende erreicht ist
const scrollBy = (page, sel, step, max = 5000) =>
  page.eval(`new Promise((done) => { const el = document.querySelector('${sel}'); let n = 0; let still = 0; const go = () => { const was = el.scrollTop; el.scrollTop += ${step}; n += 1; still = el.scrollTop === was ? still + 1 : 0; still > 8 || n > ${max} ? done(n) : requestAnimationFrame(go); }; requestAnimationFrame(go); })`);
// Welche Zeilen React neu zeichnet: Jede gezeichnete Zeile bekommt neue Eigenschaften (neues Objekt an __reactProps$)
const mark = (page, sel) => page.eval(`(() => { const key = (n) => Object.keys(n).find((k) => k.startsWith('__reactProps$')); window.__rows = [...document.querySelectorAll(${JSON.stringify(sel)})].map((n) => [n, n[key(n)], key(n)]); return window.__rows.length; })()`);
const redrawn = (page) => page.eval(`window.__rows.filter(([n, props, key]) => n.isConnected && n[key] !== props).length`);
const TOP = `(() => { const el = document.querySelector('${SCROLLER}'); const y = el.getBoundingClientRect().top + 200; const row = [...document.querySelectorAll('.tracks li')].find((li) => li.getBoundingClientRect().bottom > y && li.querySelector('.track-title')); return { stelle: Math.round(el.scrollTop), zeile: Number(row?.dataset.row ?? -1) }; })()`;

// Alle 1500 Alben sind da (gezeichnet oder als Lücke): Die Liste ist entsprechend hoch
const FULL = `[...document.querySelectorAll('.grid.rows')].some((el) => el.scrollHeight > 1500 * 40)`;
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    if (only && only !== name) continue;
    const page = await newDevice(browser, stack, name, { ...view, media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.cdp('Performance.enable');
    await page.reload();
    await page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 60000);
    await quiet(page);
    await sleep(6000);
    if (process.env.DPR) await page.cdp('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: Number(process.env.DPR), mobile: view.mobile });
    const press = (sel) => (view.mobile ? page.tap(sel) : page.click(sel));
    const back = () => page.eval('history.back()');
    if (view.mobile) {
      await measure(page, name, 'Bibliothek öffnen (1500 Alben)', async () => {
        await page.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
        await page.waitFor(`${FULL}`, 'Bibliothek', 60000);
      }, { extra: () => weight(page) });
    } else {
      await page.waitFor(`${FULL}`, 'Bibliothek', 60000);
      (all[name] ||= {})['Start mit Bibliothek (1500 Alben)'] = await weight(page);
      console.log(name, 'Start mit Bibliothek', JSON.stringify(all[name]['Start mit Bibliothek (1500 Alben)']));
    }
    const libScroller = view.mobile ? SCROLLER : await page.eval(`(() => { let el = document.querySelector('.side-lib'); while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement; el.id ||= 'mx-lib-scroll'; return '#' + el.id; })()`);
    if (part('bibliothek')) await measure(page, name, 'Bibliothek scrollen', () => scrollBy(page, libScroller, 400), { settle: 300, extra: (bilder) => ({ bilder }) });
    await page.eval(`document.querySelector('${libScroller}').scrollTop = 0`);
    await sleep(400);
    const open = (label) => press(`js:[...document.querySelectorAll('.lib-row .card')].find((e) => e.offsetParent && e.textContent.includes('${label}'))`);

    for (const label of part('liste') ? ['Favoriten', 'Nachtfahrt'] : ['Nachtfahrt']) {
      await measure(page, name, `${label} öffnen (3000)`, async () => {
        await open(label);
        await page.waitFor(`document.querySelectorAll('.tracks .track').length >= 15`, label, 60000);
      }, { settle: 2500, extra: async () => ({ zeilen: await page.eval(`document.querySelectorAll('.tracks .track').length`), ...(await weight(page)) }) });
      if (label === 'Favoriten') {
        // Langsames Netz (jedes Bild 150 ms): zügig an 400 Titeln vorbei, dann bis alle Cover im Bild stehen
        data.flags.slowImages = 150;
        data.flags.images = 0;
        await measure(page, name, 'Vorbeiwischen, Bilder langsam', async () => {
          await page.eval(`new Promise((done) => { const el = document.querySelector('${SCROLLER}'); const go = () => { el.scrollTop += 300; el.scrollTop < 24000 ? requestAnimationFrame(go) : done(); }; requestAnimationFrame(go); })`);
          const t0 = Date.now();
          await page.waitFor(`(() => { const seen = [...document.querySelectorAll('.tracks .track img, .tracks .track .cover')].filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 100 && r.top < innerHeight - 150; }); return seen.length > 4 && seen.every((i) => i.complete && i.naturalWidth); })()`, 'Cover', 60000);
          return Date.now() - t0;
        }, { settle: 3000, extra: async (ms) => ({ coverDaMs: ms, bilderGeladen: data.flags.images }) });
        data.flags.slowImages = 0;
        await back();
        await sleep(1200);
      }
    }
    if (part('liste')) {
    // Zurück an dieselbe Stelle: tief in der Liste ein Album öffnen und zurück
    await page.eval(`new Promise((done) => { const el = document.querySelector('${SCROLLER}'); let n = 0; const go = () => { el.scrollTop = 60000; el.scrollTop > 59000 || ++n > 600 ? done() : requestAnimationFrame(go); }; go(); })`);
    await sleep(700);
    const before = await page.eval(TOP);
    await page.eval(`(() => { const el = document.querySelector('${SCROLLER}'); const y = el.getBoundingClientRect().top + 200; const row = [...document.querySelectorAll('.tracks li')].find((li) => li.getBoundingClientRect().top > y); const link = [...row.querySelectorAll('.row-link')].filter((l) => l.getClientRects().length).at(-1); link.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'mouse' })); })()`);
    await page.waitFor(`!document.querySelector('.view-playlist')`, 'andere Seite', 20000);
    await sleep(1500);
    await measure(page, name, 'Zurück in die Playlist', async () => {
      await back();
      await page.waitFor(`document.querySelectorAll('.view-playlist .tracks .track').length >= 15`, 'Playlist', 20000);
    }, { extra: async () => { const now = await page.eval(TOP); return { zeileVorher: before.zeile, zeileNachher: now.zeile, stelleVorher: before.stelle, stelleNachher: now.stelle }; } });

    await page.eval(`document.querySelector('${SCROLLER}').scrollTop = 0`);
    await sleep(500);
    await measure(page, name, 'Playlist ganz scrollen', () => scrollBy(page, SCROLLER, 400), { settle: 500, extra: async (bilder) => ({ bilder, zeilen: await page.eval(`document.querySelectorAll('.tracks .track').length`), ...(await weight(page)) }) });
    }
    if (part('schlange')) {
    // Titelwechsel mit offener Liste
    const first = 'js:document.querySelector(".tracks .track")';
    await page.eval(`document.querySelector('${SCROLLER}').scrollTop = 0`);
    await sleep(600);
    await (view.mobile ? page.tap(first) : page.dblclick(first));
    await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`, 'spielt', 30000);
    await sleep(4000);
    const next = () => page.eval(`[...document.querySelectorAll('footer.player button')].find((b) => /Nächster|Weiter/.test(b.getAttribute('aria-label') || ''))?.click()`);
    const rows = await mark(page, '.tracks li');
    await measure(page, name, 'Titelwechsel, Playlist offen', view.mobile ? () => page.tap('js:document.querySelectorAll(".tracks .track")[3]') : next, { settle: 3000, extra: async () => ({ zeilen: rows, neuGezeichnet: await redrawn(page) }) });
    if (!view.mobile) {
      await measure(page, name, 'Warteschlange öffnen (3000)', async () => {
        await page.click('footer.player button[aria-label*="arteschlange"]');
        await page.waitFor(`!!document.querySelector('.queue li')`, 'Warteschlange', 30000);
      }, { settle: 2500, extra: async () => ({ zeilen: await count(page, '.queue li'), ...(await weight(page)) }) });
      const q = await mark(page, '.queue li');
      await measure(page, name, 'Titelwechsel, Schlange offen', next, { settle: 3000, extra: async () => ({ zeilen: q, neuGezeichnet: await redrawn(page) }) });
      await measure(page, name, 'Warteschlange scrollen', () => scrollBy(page, '.queue-body', 400, 600), { settle: 300, extra: (bilder) => ({ bilder }) });
    } else {
      await measure(page, name, 'Player und Schlange öffnen', async () => {
        await page.tap('footer.player .player-cover');
        await sleep(1500);
        await page.eval(`[...document.querySelectorAll('.np button')].find((b) => /arteschlange/.test((b.getAttribute('aria-label') || '') + b.textContent) && b.getClientRects().length)?.click()`);
      }, { settle: 2500, extra: async () => ({ zeilen: await page.eval(`document.querySelectorAll('.np-queue li, .queue li').length`), ...(await weight(page)) }) });
    }
    }
    if (page.errors.length) console.log(name, 'Fehler im Browser:', page.errors.slice(0, 3));
    await page.eval(`[...document.querySelectorAll('audio')].forEach((a) => a.pause())`).catch(() => {});
    await page.close();
  }
} catch (e) {
  console.error(e);
} finally {
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(all, null, 1));
  await browser.close();
  await stack.stop();
  process.exit(0);
}
