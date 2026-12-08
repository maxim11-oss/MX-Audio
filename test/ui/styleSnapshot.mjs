// Stil-Schnappschuss des großen Players: nimmt für viele Geräte und Zustände von jedem Element unter dem Player die
// berechneten Stile auf (alle Eigenschaften, dazu ::before, ::after, ::backdrop und die Box) und macht Bildschirmfotos.
// Zweck: Umbauten an den Stylesheets (Dateien zusammenlegen, Regeln aufräumen) beweisbar ohne sichtbare Änderung.
//
//   node test/ui/styleSnapshot.mjs record <Ordner>               Aufnahme (Teststand mit Wegwerf-Daten, kopfloses Chromium)
//   node test/ui/styleSnapshot.mjs compare <Ordner A> <Ordner B> [--mask Rauschen.json]
//   node test/ui/styleSnapshot.mjs noise <Ordner A> <Ordner A2> <Rauschen.json>
//                                                                 zwei Aufnahmen desselben Stands: was dabei schwankt
//                                                                 (Zeitpunkte), wird später beim Vergleich ausgenommen
//
// Geräte: Handy 375×812 und 360×780, Tablet 820×1180 hoch und 1180×820 quer (forceTablet), PC 1400×900 und 1024×700.
// Zustände: Cover, Herz an, Songtext, Warteschlange, Klang (am Handy als Sheet), am Handy zusätzlich die Karten unter
// dem Cover und das kleine Cover mit Songtext, am PC zusätzlich der Kino-Stil (Klassen np-kino/np-video von Hand
// gesetzt, ein echtes Musikvideo gibt der Teststand nicht her) und „Lebendiger Player“ aus. Jeder Zustand zweimal:
// normal und mit prefers-reduced-motion. Animationen werden vor der Aufnahme auf Stelle 0 angehalten bzw. beendet.
// Nie das echte Konto: nur startStack() aus checklistStack.mjs.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const DEVICES = [
  { name: 'handy-375x812', width: 375, height: 812, mobile: true },
  { name: 'handy-360x780', width: 360, height: 780, mobile: true },
  { name: 'tablet-hoch-820x1180', width: 820, height: 1180, mobile: true, tablet: true },
  { name: 'tablet-quer-1180x820', width: 1180, height: 820, mobile: true, tablet: true },
  { name: 'pc-1400x900', width: 1400, height: 900 },
  { name: 'pc-1024x700', width: 1024, height: 700 },
];

// Läuft im Browser: alle Elemente unter den Wurzeln mit allen berechneten Eigenschaften
const COLLECT = `(() => {
  const roots = [['np', document.querySelector('dialog.np')], ['bar', document.querySelector('footer.player')]];
  const keyOf = (el, parentKey, counts) => {
    const base = el.tagName.toLowerCase() + [...el.classList].sort().map((c) => '.' + c).join('');
    const n = (counts[base] = (counts[base] || 0) + 1);
    return parentKey + '>' + base + (n > 1 ? '#' + n : '');
  };
  const read = (cs) => {
    const out = {};
    for (let i = 0; i < cs.length; i++) {
      const name = cs[i];
      if (name.startsWith('--')) continue;
      out[name] = cs.getPropertyValue(name);
    }
    return out;
  };
  const pseudo = (el, which) => {
    const cs = getComputedStyle(el, which);
    const content = cs.content;
    if (which !== '::backdrop' && (content === 'none' || content === 'normal')) return null;
    return read(cs);
  };
  const result = {};
  for (const [rootName, root] of roots) {
    if (!root) continue;
    const walk = (el, parentKey) => {
      const counts = walk.counts.get(parentKey) || {};
      walk.counts.set(parentKey, counts);
      const key = keyOf(el, parentKey, counts);
      const r = el.getBoundingClientRect();
      const entry = { style: read(getComputedStyle(el)), box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10) };
      for (const which of ['::before', '::after']) {
        const p = pseudo(el, which);
        if (p) entry[which] = p;
      }
      if (el === root && rootName === 'np') entry['::backdrop'] = pseudo(el, '::backdrop');
      result[rootName + ':' + key] = entry;
      for (const child of el.children) walk(child, key);
    };
    walk.counts = new Map();
    walk(root, '');
  }
  return result;
})()`;

// Animationen anhalten: endliche beenden, endlose auf Stelle 0 stellen
const FREEZE = `(() => {
  for (const a of document.getAnimations({ subtree: true })) {
    try {
      const t = a.effect?.getComputedTiming?.();
      if (t && Number.isFinite(t.endTime)) a.finish();
      else { a.pause(); a.currentTime = 0; }
    } catch {}
  }
  return true;
})()`;

async function capture(page, dir, name, tag = '') {
  await sleep(1300);
  for (const rm of [false, true]) {
    await page.media(rm ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []);
    await sleep(rm ? 500 : 100);
    await page.eval(FREEZE);
    await sleep(80);
    const data = await page.eval(COLLECT);
    const file = path.join(dir, `${name}${rm ? '.rm' : ''}.json.gz`);
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(data)));
    if (!rm) await page.screenshot(path.join(dir, `${name}.png`));
  }
  await page.media([]);
}

// Zeiger-Zustände: für jeden bedienbaren Knopf im Player :hover, nur das Element und seine Kinder werden aufgenommen
// (:active gibt es nicht: Taste drücken löst Klicks aus, die Wiedergabe, Herz und Titel verstellen). Die Reihenfolge der Elemente ist in beiden Aufnahmen dieselbe (Dokumentreihenfolge).
const INTERACTIVE = `[...document.querySelectorAll('dialog.np button, dialog.np [role="button"], dialog.np a, dialog.np .np-row')].filter((e) => !e.closest('.np-cover, .np-strip') && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).pointerEvents !== 'none')`;
const COLLECT_ONE = (index) => `(() => {
  const el = ${INTERACTIVE}[${index}];
  if (!el) return null;
  const read = (cs) => { const out = {}; for (let i = 0; i < cs.length; i++) { const n = cs[i]; if (!n.startsWith('--')) out[n] = cs.getPropertyValue(n); } return out; };
  const label = (e) => e.tagName.toLowerCase() + [...e.classList].sort().map((c) => '.' + c).join('');
  const out = {};
  const walk = (e, key) => { out[key] = { style: read(getComputedStyle(e)), box: [0, 0, 0, 0] }; let n = 0; for (const c of e.children) walk(c, key + '>' + label(c) + '#' + n++); };
  walk(el, ${index} + ':' + label(el));
  return out;
})()`;
async function interactive(page, dir, name) {
  const count = await page.eval(`${INTERACTIVE}.length`);
  const result = {};
  for (const mode of ['hover']) {
    for (let i = 0; i < Math.min(count, 60); i++) {
      // Ins Bild scrollen (nur senkrecht), damit der Zeiger das Element trifft
      const box = await page.eval(`(() => { const el = ${INTERACTIVE}[${i}]; el.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await page.hoverAt(box.x, box.y);
      await sleep(60);
      await page.eval(FREEZE);
      const got = await page.eval(COLLECT_ONE(i));
      for (const [k, v] of Object.entries(got || {})) result[`np:${mode}:${k}`] = v;
    }
  }
  await page.hoverAt(1, 1);
  // Alles Gescrollte zurück an den Anfang, damit die Aufnahmen danach vom selben Stand ausgehen
  await page.eval(`(() => { const d = document.querySelector('dialog.np'); for (const e of [d, ...d.querySelectorAll('*')]) if (e.scrollTop || e.scrollLeft) { e.scrollTop = 0; e.scrollLeft = 0; } return true; })()`);
  await sleep(400);
  if (process.env.DEBUG_SNAP) console.log('  nach', name, 'spielt:', await page.eval(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`), 'Elemente:', count);
  fs.writeFileSync(path.join(dir, `${name}.json.gz`), zlib.gzipSync(JSON.stringify(result)));
}

async function bigOpen(page) {
  return page.run(() => Boolean(document.querySelector('dialog.np[open] .play-btn.big')));
}
async function openBig(page) {
  if (!(await bigOpen(page))) await page.click('footer.player .player-cover');
  await page.waitFor(`!!document.querySelector('dialog.np[open] .play-btn.big')`, 'großer Player offen');
  await sleep(1200);
}
async function closeBig(page) {
  for (let i = 0; i < 4 && (await page.run(() => Boolean(document.querySelector('dialog[open]')))); i++) {
    await page.press('Escape');
    await sleep(500);
  }
  await sleep(500);
}
// Sichtbares Element mit diesem Selektor anklicken (am Handy gibt es Knöpfe doppelt, einer davon versteckt)
// Reiter des Players anklicken; fehlt er im Teststand (z. B. „Klang“ nur für lokale Titel), wird er übersprungen
async function clickTab(page, label) {
  const find = `[...document.querySelectorAll('dialog.np .tabs button')].find((b) => b.innerText.trim() === ${JSON.stringify(label)} && b.getClientRects().length)`;
  if (!(await page.eval(`Boolean(${find})`))) return false;
  await page.click(`js:${find}`);
  await sleep(900);
  return true;
}
async function clickVisible(page, selector) {
  await page.click(`js:[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')`);
}

// Songtext für den zweiten Titel: eine Zeile je Minute, damit während der Aufnahme immer die erste läuft (stabil)
const LYRICS = Array.from({ length: 14 }, (_, i) => ({ Start: i * 60 * 1e7, Text: ['Erste Zeile des Lieds', 'Zweite Zeile, etwas länger als die erste', 'Dritte', 'Vierte Zeile mit einem sehr langen Text, der in schmalen Fenstern umbrechen muss', 'Fünfte'][i % 5] }));

async function recordDevice(stack, browser, device, root) {
  const dir = path.join(root, device.name);
  fs.mkdirSync(dir, { recursive: true });
  // Songtext und Musikvideo-Suche werden im Browser beantwortet (nichts geht nach draußen); der erste Titel hat keinen
  // Songtext, die folgenden schon. Das Video wird nie gestartet, es gibt nur den Song/Video-Schalter.
  const page = await browser.newPage({ width: device.width, height: device.height, mobile: Boolean(device.mobile), blocked: [] });
  await page.fake('*/api/music/lyrics/*', (url) => ({ Lyrics: url.includes(IDS.stronger) ? [] : LYRICS }));
  await page.fake('*/api/videos/find*', () => ({ videos: [{ id: 'snapshot', seconds: 240, title: 'Snapshot' }] }));
  const phone = device.width <= 760;
  const next = () => clickVisible(page, 'dialog.np button.np-skip[aria-label="Weiter"]');
  const title = () => page.eval(`[...document.querySelectorAll('dialog.np .np-name')].map((e) => e.innerText).join(' ')`);
  const nextTo = async (name) => {
    for (let i = 0; i < 12 && !(await title()).includes(name); i++) {
      await next();
      await sleep(1500);
    }
    await sleep(1500);
  };
  try {
    await page.goto(stack.web);
    await page.run((n, tablet) => {
      localStorage.setItem('musikapp.deviceName', n);
      if (tablet) localStorage.setItem('musikapp.forceTablet', '1');
    }, `Snap ${device.name}`, Boolean(device.tablet));
    await page.reload();
    await page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 30000);
    await sleep(800);
    const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.split("\\n").includes("Stronger"))`;
    await page.dblclick(row);
    await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.3)`, 'Stronger spielt', 30000);
    await sleep(500);

    await openBig(page);
    await capture(page, dir, 'cover');
    await interactive(page, dir, 'zeiger-cover');

    // Herz an und wieder aus
    await clickVisible(page, 'dialog.np .np-heart');
    await page.waitFor(`[...document.querySelectorAll('dialog.np .np-heart')].some((e) => e.classList.contains('lit'))`, 'Herz an');
    await capture(page, dir, 'herz-an');
    await clickVisible(page, 'dialog.np .np-heart');
    await page.waitFor(`![...document.querySelectorAll('dialog.np .np-heart')].some((e) => e.classList.contains('lit'))`, 'Herz aus');
    await sleep(600);

    if (phone) {
      // Karten unter dem Cover
      await page.run(() => { const m = document.querySelector('dialog.np .np-main'); m.scrollTop = m.scrollHeight; });
      await capture(page, dir, 'karten-unten');
      await page.run(() => { document.querySelector('dialog.np .np-main').scrollTop = 0; });
      await sleep(400);
      // Warteschlange als Sheet, dann Songtext (leer) und Klang
      await page.click('dialog.np button[aria-label="Warteschlange"]');
      await page.waitFor(`!!document.querySelector('dialog.np .np-side.queue-sheet')`, 'Warteschlangen-Sheet');
      await sleep(900);
      await capture(page, dir, 'sheet-warteschlange');
      for (const [label, name] of [['Songtext', 'sheet-songtext-leer'], ['Klang', 'sheet-klang']]) {
        if (await clickTab(page, label)) await capture(page, dir, name);
      }
      await closeBig(page);
    } else {
      for (const [label, name] of [['Songtext', 'tab-songtext-leer'], ['Als Nächstes', 'tab-warteschlange'], ['Klang', 'tab-klang']]) {
        if (await clickTab(page, label)) await capture(page, dir, name);
      }
      // Kino-Stil von Hand (kein echtes Video im Teststand)
      await page.run(() => {
        const d = document.querySelector('dialog.np');
        d.classList.add('np-kino');
        d.querySelector('.np-cover')?.classList.add('np-video');
      });
      await capture(page, dir, 'kino-von-hand');
      await page.run(() => {
        const d = document.querySelector('dialog.np');
        d.classList.remove('np-kino');
        d.querySelector('.np-cover')?.classList.remove('np-video');
      });
      await clickTab(page, 'Songtext');
    }

    // Zweiter Titel: mit Songtext, Vorgänger und Nachfolger
    if (!(await bigOpen(page))) await openBig(page);
    await nextTo('Good Life');
    await capture(page, dir, 'b-cover');
    if (phone) {
      await page.run(() => { const m = document.querySelector('dialog.np .np-main'); m.scrollTop = m.scrollHeight; });
      await capture(page, dir, 'b-karten-unten');
      await page.run(() => { document.querySelector('dialog.np .np-main').scrollTop = 0; });
      await sleep(400);
      await page.click('dialog.np button[aria-label="Warteschlange"]');
      await page.waitFor(`!!document.querySelector('dialog.np .np-side.open')`, 'Seite offen');
      await sleep(900);
      await clickTab(page, 'Songtext');
      await sleep(900);
      await capture(page, dir, 'b-sheet-songtext');
      await interactive(page, dir, 'zeiger-songtext');
      await closeBig(page);
      await page.run(() => localStorage.setItem('musikapp.npLyrics', 'on'));
      await openBig(page);
      await capture(page, dir, 'b-cover-klein-songtext');
      await page.run(() => localStorage.removeItem('musikapp.npLyrics'));
    } else {
      await clickTab(page, 'Songtext');
      await capture(page, dir, 'b-tab-songtext');
      await interactive(page, dir, 'zeiger-songtext');
    }

    // Langer Titel (Laufschrift)
    await nextTo('Gastauftritt');
    await capture(page, dir, 'lang-cover');
    await closeBig(page);

    // Lebendiger Player aus
    await page.run(() => { localStorage.setItem('musikapp.livePlayer', 'off'); window.dispatchEvent(new CustomEvent('app:live-player', { detail: false })); });
    await openBig(page);
    await capture(page, dir, 'live-aus');
    await closeBig(page);
    // Anhalten und den Stand melden lassen, sonst steht dieses Gerät beim Dienst noch eine Weile als spielend (MX Connect)
    // und das nächste Gerät der Aufnahme spielt nicht
    if (await page.run(() => [...document.querySelectorAll('audio')].some((a) => !a.paused))) await page.run(() => window.musikapp?.toggle());
    await page.waitFor(`[...document.querySelectorAll('audio')].every((a) => a.paused)`, 'angehalten', 5000).catch(() => {});
    await sleep(3000);
  } finally {
    await page.close();
  }
}

// BUILD=1: statt des Vite-Entwicklungsservers die gebaute Fassung (vite build + vite preview, mit lightningcss
// zusammengezogenes CSS) prüfen. Tablets entfallen dort, forceTablet gibt es nur in der Entwicklungsfassung.
async function startBuilt(stack) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-snap-build-'));
  const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
  execFileSync(process.execPath, [vite, 'build', '--config', 'web/vite.config.js', '--outDir', out, '--emptyOutDir'], { cwd: ROOT, stdio: 'ignore' });
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [vite, 'preview', '--config', 'web/vite.config.js', '--outDir', out, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, env: { ...process.env, MX_API: stack.app }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok).catch(() => false)) break;
    await sleep(150);
  }
  return { web: `http://127.0.0.1:${port}`, stop: () => { child.kill(); fs.rmSync(out, { recursive: true, force: true }); } };
}

async function record(root) {
  fs.mkdirSync(root, { recursive: true });
  const stack = await startStack();
  let built = null;
  if (process.env.BUILD) { built = await startBuilt(stack); stack.web = built.web; }
  const browser = await launchBrowser();
  try {
    // ONLY=pc-1024x700,handy-375x812 nimmt nur diese Geräte auf (sonst alle)
    const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
    for (const device of DEVICES.filter((d) => (!only || only.includes(d.name)) && !(built && d.tablet))) {
      console.log('Aufnahme', device.name);
      // Einmal wiederholen: Der Teststand ist ein echter Server, ab und zu kommt eine Seite zu spät
      try {
        await recordDevice(stack, browser, device, root);
      } catch (err) {
        console.log('  Wiederholung wegen:', err.message.split('\n')[0]);
        await sleep(4000);
        await recordDevice(stack, browser, device, root);
      }
    }
  } finally {
    await browser.close();
    built?.stop();
    await stack.stop();
  }
}

// Der Teststand wählt bei jedem Start andere Ports; sie stehen in den Bild-Adressen und gehören nicht zum Vergleich
const load = (file) => JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString().replace(/127\.0\.0\.1:\d+/g, 'HOST'));
function files(root) {
  const out = [];
  for (const device of fs.readdirSync(root).sort()) {
    const dir = path.join(root, device);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir).sort()) if (f.endsWith('.json.gz')) out.push(`${device}/${f}`);
  }
  return out;
}

// Der Fortschrittsstrich der Leiste wächst mit der Wiedergabe (Zeit, nicht Stil): Breite, Skalierung und Box ausnehmen
const VOLATILE = (key, prop) => /span\.player-progress$/.test(key) && /^(width|inline-size|transform|box)$/.test(prop);

// Unterschiede zwischen zwei Aufnahmen: Liste { combo, key, prop, a, b }
function diff(rootA, rootB) {
  const out = [];
  const a = files(rootA);
  const b = new Set(files(rootB));
  let elements = 0;
  for (const f of a) {
    if (!b.has(f)) { out.push({ combo: f, key: '*', prop: 'Datei fehlt in B' }); continue; }
    const A = load(path.join(rootA, f));
    const B = load(path.join(rootB, f));
    for (const key of new Set([...Object.keys(A), ...Object.keys(B)])) {
      elements++;
      const x = A[key];
      const y = B[key];
      if (!x || !y) { out.push({ combo: f, key, prop: x ? 'Element fehlt in B' : 'Element fehlt in A' }); continue; }
      for (const part of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (part === 'style' || part === '::before' || part === '::after' || part === '::backdrop') {
          const sx = x[part] || {};
          const sy = y[part] || {};
          for (const prop of new Set([...Object.keys(sx), ...Object.keys(sy)])) {
            if (sx[prop] !== sy[prop] && !VOLATILE(key, prop)) out.push({ combo: f, key, prop: part === 'style' ? prop : `${part} ${prop}`, a: sx[prop], b: sy[prop] });
          }
        } else if (part === 'box') {
          if (!VOLATILE(key, 'box') && x.box.some((v, i) => Math.abs(v - y.box[i]) > 0.11)) out.push({ combo: f, key, prop: 'box', a: x.box.join(','), b: y.box.join(',') });
        }
      }
    }
  }
  return { out, elements, files: a.length };
}

async function main() {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === 'record') return record(path.resolve(a));
  if (cmd === 'noise') {
    const { out } = diff(path.resolve(a), path.resolve(b));
    const mask = [...new Set(out.map((d) => `${d.combo}|${d.key}|${d.prop}`))];
    fs.writeFileSync(path.resolve(c), JSON.stringify(mask));
    console.log(`${mask.length} schwankende Werte zwischen zwei Aufnahmen desselben Stands`);
    return undefined;
  }
  if (cmd === 'compare') {
    const maskIndex = process.argv.indexOf('--mask');
    const mask = new Set(maskIndex > 0 ? JSON.parse(fs.readFileSync(process.argv[maskIndex + 1], 'utf8')) : []);
    const { out, elements, files: n } = diff(path.resolve(a), path.resolve(b));
    const real = out.filter((d) => !mask.has(`${d.combo}|${d.key}|${d.prop}`));
    console.log(`${n} Aufnahmen (Gerät × Zustand × Bewegung), ${elements} Elemente, ${out.length} Unterschiede, davon ${out.length - real.length} im Rauschen, ${real.length} echt`);
    const byProp = new Map();
    for (const d of real) {
      const k = `${d.prop}: ${d.a} -> ${d.b}`;
      const list = byProp.get(k) || [];
      list.push(`${d.combo} ${d.key}`);
      byProp.set(k, list);
    }
    for (const [k, list] of [...byProp].slice(0, 60)) console.log(`\n${k}  (${list.length}x)\n  z. B. ${list.slice(0, 3).join('\n        ')}`);
    process.exitCode = real.length ? 1 : 0;
    return undefined;
  }
  console.log('Aufruf: record <Ordner> | compare <A> <B> [--mask Datei] | noise <A> <A2> <Datei>');
  return undefined;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
