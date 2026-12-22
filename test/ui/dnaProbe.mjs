// Messstand für SongDNA und Statistik am Handy und Tablet (kein Teil von npm test): Wegwerf-Teststand, kopfloses
// Chromium, CPU gedrosselt wie bei einem Mittelklasse-Handy. Misst Bilder pro Sekunde beim Scrollen, lange Aufgaben und
// die Zeit bis zur ersten Anzeige, prüft Ränder und Tipp-Ziele, macht Bildschirmfotos.
//
// Aufruf: SHOTS=/pfad/zu/bildern CPU=4 node test/ui/dnaProbe.mjs [dna|stats|all]
// Nie das echte Konto: nur der Teststand aus checklistStack.mjs.
process.env.MX_DNA_DATA = '1';
import fs from 'node:fs';
// Erst nach dem Setzen der Umgebungsvariable laden (feste Imports würden davor ausgewertet)
const { launchBrowser } = await import('./browser.mjs');
const { startStack } = await import('./checklistStack.mjs');
const { IDS } = await import('./fakeJellyfin.mjs');
import { inspect } from './pruefBlick.mjs';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SHOTS = process.env.SHOTS || '';
const CPU = Number(process.env.CPU || 4);
export const VIEWS = {
  'phone360': { width: 360, height: 780, mobile: true },
  'phone375': { width: 375, height: 812, mobile: true },
  'phone412': { width: 412, height: 915, mobile: true },
  'tabletHoch': { width: 820, height: 1180, mobile: true, tablet: true },
  'tabletQuer': { width: 1180, height: 820, mobile: true, tablet: true },
};

// Vor dem ersten Skript im Browser: Zähler für Bilder und lange Aufgaben
export const INSTRUMENT = `
  window.__perf = { longTasks: [], frames: 0 };
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__perf.longTasks.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
  (function tick() { window.__perf.frames++; requestAnimationFrame(tick); })();
`;

export async function newDevice(browser, stack, name, { width, height, mobile, tablet, fontScale, cpu = CPU, media = process.env.REDUCE === '1' ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : null }) {
  const page = await browser.newPage({ width, height, mobile });
  // Medienmerkmale (z. B. reduzierte Bewegung) schon vor dem Laden setzen
  if (media) await page.media(media);
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT });
  await page.goto(stack.web);
  await page.run((n, t, f) => {
    localStorage.setItem('musikapp.deviceName', n);
    if (t) localStorage.setItem('musikapp.forceTablet', '1');
    else localStorage.removeItem('musikapp.forceTablet');
    if (f) localStorage.setItem('musikapp.probeFont', String(f));
  }, name, Boolean(tablet), fontScale || 0);
  await page.reload();
  await page.waitFor('!!document.querySelector(".track, .card")', `${name}: Startseite`, 40000);
  if (fontScale) await page.eval(`document.documentElement.style.fontSize = '${fontScale * 100}%'`);
  if (cpu > 1) await page.cdp('Emulation.setCPUThrottlingRate', { rate: cpu });
  return page;
}

// Scrollt die Fläche (document oder ein Scroll-Container) von oben nach unten und misst Bilder pro Sekunde
export async function measureScroll(page, selector = null, ms = 2500) {
  return page.eval(`(async () => {
    const el = ${selector ? `document.querySelector(${JSON.stringify(selector)})` : 'null'} || document.scrollingElement;
    const max = el.scrollHeight - el.clientHeight;
    if (max <= 0) return { fps: null, note: 'kein Scrollen möglich', max };
    el.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 300));
    const f0 = window.__perf.frames; const t0 = performance.now(); const lt0 = window.__perf.longTasks.length;
    const frameTimes = [];
    let last = t0;
    await new Promise((resolve) => {
      function step(now) {
        frameTimes.push(now - last); last = now;
        const p = Math.min(1, (now - t0) / ${ms});
        el.scrollTop = max * (0.5 - Math.cos(p * Math.PI) / 2);
        if (p < 1) requestAnimationFrame(step); else resolve();
      }
      requestAnimationFrame(step);
    });
    const dt = (performance.now() - t0) / 1000;
    const worst = frameTimes.slice().sort((a, b) => b - a).slice(0, 5).map(Math.round);
    return { fps: Math.round((window.__perf.frames - f0) / dt), long: window.__perf.longTasks.slice(lt0), worstFrames: worst, max };
  })()`);
}

// Bilder pro Sekunde im Stand (Animationen laufen): Leerlauf
export async function measureIdle(page, ms = 2000) {
  return page.eval(`(async () => {
    const f0 = window.__perf.frames; const t0 = performance.now(); const lt0 = window.__perf.longTasks.length;
    await new Promise((r) => setTimeout(r, ${ms}));
    return { fps: Math.round((window.__perf.frames - f0) / ((performance.now() - t0) / 1000)), long: window.__perf.longTasks.slice(lt0) };
  })()`);
}

// Ränder: Elemente, die über den Bildschirmrand laufen, waagerechte Scrollleiste, zu kleine Tipp-Ziele
export function layoutCheck(page, root = 'main') {
  return page.eval(`(() => {
    const w = document.documentElement.clientWidth;
    const out = { width: w, hscroll: document.documentElement.scrollWidth > w + 1, overflow: [], small: [] };
    const scope = document.querySelector(${JSON.stringify(root)}) || document.body;
    for (const el of scope.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      // Elemente in waagerecht wischbaren Flächen zählen nicht
      let p = el.parentElement, inScroll = false;
      while (p && p !== scope) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll' || o === 'hidden') && p.scrollWidth > p.clientWidth + 1) { inScroll = true; break; } p = p.parentElement; }
      if (!inScroll && (r.right > w + 1 || r.left < -1) && r.width < w * 3) out.overflow.push(el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' "' + (el.innerText || '').slice(0, 30).replace(/\\n/g, ' ') + '"');
      if ((el.tagName === 'BUTTON' || el.tagName === 'A') && !el.disabled && (r.width < 44 || r.height < 44)) {
        // Fläche der Zeile mitrechnen: nur zählen, wenn auch das Elternelement klein ist
        out.small.push(el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (el.innerText || el.getAttribute('aria-label') || '').slice(0, 24).replace(/\\n/g, ' ') + '"');
      }
    }
    out.overflow = out.overflow.slice(0, 12);
    out.small = out.small.slice(0, 12);
    return out;
  })()`);
}

export async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot(`${SHOTS}/${name}.png`);
  if (process.env.PRUEFEN) for (const line of await inspect(page, `${SHOTS}/${name}.pruef.png`)) console.log(`${name}: ${line}`);
}

// Titel von der Startseite abspielen und den großen Player öffnen (Handy) bzw. rechte Spalte (Tablet quer)
export async function playTrack(page, title) {
  await page.goto(page.__web);
  const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.split("\\n").includes(${JSON.stringify(title)}))`;
  await page.dblclick(row).catch(async () => page.tap(row));
}

export { IDS, startStack, launchBrowser };

// Song-Seite von SongDNA über die Karte im Player öffnen (so wie ein Mensch). Liefert die Zeit bis das Netz steht (ms)
export async function openSongDna(page, title) {
  await page.dblclick(`js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes(${JSON.stringify(title)}))`);
  await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`, `${title} spielt`, 30000);
  const hasCard = () => page.eval(`!!document.querySelector('.now-panel-dna .dna-card-go')`);
  if (!(await hasCard())) {
    // Tablet: rechte Spalte „Läuft gerade“; Handy: großer Player über das Cover der Leiste
    const tablet = await page.eval(`innerWidth >= 700`);
    await page.click(tablet ? 'footer.player button[aria-label="Läuft gerade"]' : 'footer.player .player-cover').catch(() => {});
    await sleep(1200);
  }
  await page.waitFor(`!!document.querySelector('.np-card-dna .dna-card-go, .now-panel-dna .dna-card-go')`, 'Karte SongDNA', 30000);
  await page.eval(`window.__perf.longTasks.length = 0`);
  const t0 = Date.now();
  await page.click('.np-card-dna .dna-card-go, .now-panel-dna .dna-card-go');
  await page.waitFor(`!!document.querySelector('.dna .dna-net')`, 'Netz', 30000);
  return Date.now() - t0;
}
export const SCROLLER = '.page-wrap';

// Seite schließen: vorher anhalten und den Stand melden lassen, sonst steht sie beim Dienst noch eine Weile als
// spielendes Gerät und die nächste Seite zeigt sie in der Leiste (MX Connect)
export async function closePage(page) {
  if (await page.eval(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`).catch(() => false)) {
    await page.eval(`document.querySelector('footer.player .play-btn')?.click()`).catch(() => {});
    await page.waitFor(`[...document.querySelectorAll('audio')].every((a) => a.paused)`, 'angehalten', 5000).catch(() => {});
    await sleep(2800);
  }
  await page.close();
}

// CPU-Profil über eine Aktion: liefert die Funktionen mit der meisten Eigenzeit (ms)
export async function profile(page, action, top = 14) {
  await page.cdp('Profiler.enable');
  await page.cdp('Profiler.setSamplingInterval', { interval: 200 });
  await page.cdp('Profiler.start');
  await action();
  const { profile: prof } = await page.cdp('Profiler.stop');
  const self = new Map();
  const dt = prof.timeDeltas;
  const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  prof.samples.forEach((id, i) => {
    const n = byId.get(id);
    const f = n.callFrame;
    const key = `${f.functionName || '(anonym)'} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) || 0) + (dt[i] || 0) / 1000);
  });
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, v]) => `${Math.round(v)} ms  ${k}`);
}

// Trace über eine Aktion: Summe der Dauer je Ereignisart auf dem Haupt- und dem Raster-Thread (ms), dazu die Zahl der Bilder
export async function trace(page, action) {
  const events = [];
  const off = page.on('Tracing.dataCollected', (p) => events.push(...p.value));
  await page.cdp('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,cc,gpu', transferMode: 'ReportEvents' });
  await action();
  const done = new Promise((resolve) => {
    const stop = page.on('Tracing.tracingComplete', () => {
      stop();
      resolve();
    });
  });
  await page.cdp('Tracing.end');
  await done;
  off();
  const sums = {};
  for (const e of events) {
    if (e.ph !== 'X' || !e.dur) continue;
    const key = e.name;
    sums[key] = (sums[key] || 0) + e.dur / 1000;
  }
  const wanted = ['Layout', 'UpdateLayoutTree', 'Paint', 'PrePaint', 'Layerize', 'Commit', 'RasterTask', 'ImageDecodeTask', 'EvaluateScript', 'FunctionCall', 'RunTask', 'HitTest', 'ScheduleStyleRecalculation', 'UpdateLayer', 'CompositeLayers'];
  return Object.fromEntries(wanted.filter((k) => sums[k]).map((k) => [k, Math.round(sums[k])]));
}

// ── Statistik ──
const D = (n) => {
  const d = new Date(Date.now() - n * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const LONGNAME = 'Ein Künstlername der wirklich sehr sehr lang ist und niemals in eine Zeile passt feat. Noch Jemand';
// Rohdaten wie GET /music/stats: viele Tage, lange Namen, ein Hörer mit sehr vielen Wiedergaben
export function fakeStats(range, { empty = false, heavy = true, huge = false } = {}) {
  const days = { 7: 7, 14: 14, 30: 30, 60: 60, 90: 90, 365: 365, all: 900, month: 30 }[range] || 7;
  const empty0 = { range, days: range === 'all' ? null : days, plays: 0, seconds: 0, tracks: 0, activeDays: 0, since: null, perDay: [], heat: [], topTracks: [], topArtists: [], topAlbums: [] };
  if (empty) return empty0;
  const mult = heavy ? Math.max(1, days / 7) * 6 : 1;
  const item = (id, name, artist, album) => ({ Id: id, Name: name, Artists: [artist], AlbumArtist: artist, AlbumId: IDS.graduation, Album: album, AlbumPrimaryImageTag: 'x', RunTimeTicks: 2400000000, ArtistItems: [{ Id: IDS.kanye, Name: artist }], AlbumArtists: [{ Id: IDS.kanye, Name: artist }], ImageTags: {}, UserData: { PlayCount: 5 } });
  const tracks = Array.from({ length: 12 }, (_, i) => ({ item: item(IDS.stronger, i === 0 ? 'Ein außergewöhnlich langer Titel mit sehr vielen Zusätzen (Extended Radio Edit Remastered 2024)' : `Titel Nummer ${i + 1}`, i === 1 ? LONGNAME : 'Kanye West', 'Graduation'), plays: Math.round((400 - i * 25) * mult) }));
  const artists = Array.from({ length: 10 }, (_, i) => ({ id: IDS.kanye, name: i === 0 ? LONGNAME : `Künstler ${i + 1}`, plays: Math.round((900 - i * 60) * mult), seconds: 100000 * mult, hasImage: true }));
  const albums = Array.from({ length: 12 }, (_, i) => ({ id: IDS.graduation, name: i === 0 ? 'Ein Albumtitel der ebenfalls viel zu lang ist (Deluxe Edition mit Bonus)' : `Album ${i + 1}`, artist: i % 2 ? LONGNAME : 'Kanye West', hasImage: true, plays: Math.round((500 - i * 30) * mult), seconds: 80000 * mult }));
  const shown = Math.min(days, 900);
  const perDay = Array.from({ length: shown }, (_, i) => ({ date: D(i), plays: Math.round((20 + ((i * 7) % 40)) * (heavy ? 3 : 1)), seconds: Math.round((3000 + ((i * 977) % 9000)) * (heavy ? 3 : 1)) })).reverse();
  const heat = Array.from({ length: 7 * 24 }, (_, i) => ({ weekday: Math.floor(i / 24), hour: i % 24, seconds: ((i * 131) % 17) * 600 }));
  return { range, days: range === 'all' ? null : days, plays: tracks.reduce((s, t) => s + t.plays, 0) * 2, seconds: huge ? 3600 * 61234 : Math.round((days === 7 ? 20 : days / 7 * 12) * 3600 * (heavy ? 1.5 : 1)), tracks: 300, activeDays: shown, since: range === 'all' ? D(900) : null, perDay, heat, topTracks: tracks, topArtists: artists, topAlbums: albums };
}

export async function openStats(page) {
  await page.goto(page.__web || (await page.eval('location.origin')));
  await page.waitFor(`!!document.querySelector('button[aria-label="Menü öffnen"], button[aria-label="Konto und Menü"]')`, 'Menü', 40000);
  if (await page.eval(`!!document.querySelector('button[aria-label="Menü öffnen"]')`)) {
    // Handy: Seitenmenü über das Profilzeichen
    await page.click('button[aria-label="Menü öffnen"]');
    await sleep(900);
    await page.click('js:[...document.querySelectorAll(".phone-menu-links button")].find((e) => e.innerText.trim() === "Statistik")');
  } else {
    await page.click('button[aria-label="Konto und Menü"]');
    await page.click('js:[...document.querySelectorAll("[role=menuitem], [role=menu] button")].find((e) => e.innerText.trim() === "Statistik")');
  }
  await page.waitFor('!!document.querySelector(".stats .stats-head")', 'Statistik', 30000);
}

// Bildschirmfotos von oben bis unten (scrollt die Fläche in Schritten)
export async function shotsDown(page, name, max = 6) {
  if (!SHOTS) return;
  const h = await page.eval(`(() => { const el = document.querySelector('.page-wrap'); el.scrollTop = 0; return [el.scrollHeight, el.clientHeight]; })()`);
  for (let i = 0; i < max; i++) {
    const top = i * (h[1] - 120);
    if (top > h[0] - h[1] && i > 0) break;
    await page.eval(`document.querySelector('.page-wrap').scrollTop = ${top}`);
    await sleep(250);
    await shot(page, `${name}-${i + 1}`);
  }
}
