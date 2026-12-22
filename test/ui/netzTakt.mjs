// Netzverkehr und Wecker der ganzen App zählen: Kaltstart, Warmstart, dann je SEKUNDEN sichtbar in Ruhe, mit Musik, mit
// Musik verborgen, verborgen pausiert. Gezählt wird, was der Browser anfragt (ohne Treffer im Zwischenspeicher), was
// davon Jellyfin und der Dienst sehen, und wie oft Zeitgeber feuern. Zählwerte schwanken auf einem ausgelasteten Rechner
// kaum. Kein Teil von npm test.
//   pc     Oberfläche am eingebauten Server, wie in Electron
//   handy  Oberfläche mit nachgebautem Capacitor: Der Server-Teil läuft in der Seite, alles geht direkt ins Netz
// Chromium bremst Zeitgeber hier nicht (Schalter in browser.mjs); am Gerät feuern verborgene Zeitgeber seltener.
// Aufruf: BUILD=/gebaute/oberfläche SEKUNDEN=60 OUT=werte.json node test/ui/netzTakt.mjs [pc|handy]
import fs from 'node:fs';
import { launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const SECONDS = Number(process.env.SEKUNDEN || 60);
const only = process.argv[2];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Vor dem ersten Skript: zählt jeden ausgelösten Zeitgeber mit Abstand und Anfang seiner Funktion, dazu der Schalter
// für document.hidden
function instrument() {
  const fired = (window.__wecker = {});
  const note = (kind, ms, fn) => {
    const key = `${kind} ${Math.round(ms || 0)} ${String(fn).replace(/\s+/g, ' ').slice(0, 70)}`;
    fired[key] = (fired[key] || 0) + 1;
  };
  for (const [name, kind] of [['setInterval', 'alle'], ['setTimeout', 'nach']]) {
    const real = window[name].bind(window);
    window[name] = (fn, ms, ...args) => real(typeof fn === 'function' ? (...a) => (note(kind, ms, fn), fn(...a)) : fn, ms, ...args);
  }
  window.__verbergen = (hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  };
}
function fakeAndroid(file) {
  if (!localStorage.getItem('musikapp.file:/data/musikapp.json')) localStorage.setItem('musikapp.file:/data/musikapp.json', file);
  window.androidBridge = { postMessage() {} };
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    PluginHeaders: [{ name: 'App', methods: [{ name: 'addListener' }, { name: 'removeListener' }, { name: 'minimizeApp', rtype: 'promise' }, { name: 'getInfo', rtype: 'promise' }] }],
    nativePromise: async () => ({}),
    nativeCallback: () => '0',
  };
}

const HEX = /[0-9a-f]{24,32}/g;
// Kennungen, Zufall und lange Kennungslisten raus, damit gleiche Abfragen zusammenfallen
const short = (raw) => {
  const url = new URL(raw, 'http://x');
  const query = [...url.searchParams].map(([k, v]) => `${k}=${v.length > 60 ? '…' : v}`).join('&');
  return `${url.pathname}${query ? `?${query}` : ''}`.replace(HEX, 'ID').replace(/ack=\d+/, 'ack=N');
};

const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser({ args: ['--disable-web-security'] });
const out = {};
try {
  for (const view of ['pc', 'handy']) {
    if (only && only !== view) continue;
    const native = view === 'handy';
    const page = await browser.newPage({ ...(native ? { width: 390, height: 844, mobile: true } : {}), blocked: ['https://*', '*/api/videos/*', '*/api/music/lyrics*'] });
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrument})()` });
    if (native) {
      const { alice } = stack.users;
      const file = JSON.stringify({ server: stack.fake.url, deviceId: 'netztakt-handy', jellyfin: { token: alice.token, userId: alice.id, userName: alice.name } });
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeAndroid})(${JSON.stringify(file)})` });
    }
    let requests = [];
    const byId = new Map();
    page.on('Network.requestWillBeSent', ({ requestId, request }) => {
      if (!/^http:/.test(request.url)) return;
      const entry = { line: `${request.method} ${short(request.url)}`, raw: `${request.method} ${request.url} ${request.postData || ''}`, asset: /\/assets\/|\/fonts\/|\.(js|css|woff2?|svg|png|html|webmanifest)$|:\d+\/$/.test(request.url), bytes: 0, cached: false };
      byId.set(requestId, entry);
      requests.push(entry);
    });
    page.on('Network.requestServedFromCache', ({ requestId }) => byId.has(requestId) && (byId.get(requestId).cached = true));
    page.on('Network.responseReceived', ({ requestId, response }) => byId.has(requestId) && (response.fromDiskCache || response.fromServiceWorker) && (byId.get(requestId).cached = true));
    page.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => byId.has(requestId) && (byId.get(requestId).bytes = encodedDataLength));
    out[view] = {};
    const phase = async (name, run) => {
      requests = [];
      stack.fake.log.length = 0;
      await page.eval('Object.keys(window.__wecker || {}).forEach((k) => delete window.__wecker[k])').catch(() => {});
      await run();
      const net = requests.filter((r) => !r.asset && !r.cached);
      const group = (list, of) => Object.fromEntries(Object.entries(list.reduce((sum, r) => ((sum[of(r)] = (sum[of(r)] || 0) + 1), sum), {})).sort((a, b) => b[1] - a[1]));
      const same = Object.entries(group(net, (r) => r.raw)).filter(([, n]) => n > 1);
      const timers = await page.eval('({ ...window.__wecker })');
      const upstream = stack.fake.log.slice();
      out[view][name] = {
        anfragen: net.length,
        kB: Math.round(net.reduce((sum, r) => sum + r.bytes, 0) / 1024),
        gleicheMehrfach: same.reduce((sum, [, n]) => sum + n - 1, 0),
        anJellyfin: upstream.filter((l) => !l.includes('/musikapp-social/')).length,
        anDienst: upstream.filter((l) => l.includes('/musikapp-social/')).length,
        wecker: Object.values(timers).reduce((a, b) => a + b, 0),
        liste: group(net, (r) => r.line),
        groesste: net.slice().sort((a, b) => b.bytes - a.bytes).slice(0, 5).map((r) => `${Math.round(r.bytes / 1024)} kB ${r.line}`),
        jellyfin: group(upstream.map((l) => short(l.slice(l.indexOf(' ') + 1))), (l) => l),
        zeitgeber: Object.fromEntries(Object.entries(timers).sort((a, b) => b[1] - a[1]).slice(0, 25)),
      };
      const v = out[view][name];
      console.log(view.padEnd(6), name.padEnd(28), ['anfragen', 'kB', 'gleicheMehrfach', 'anJellyfin', 'anDienst', 'wecker'].map((k) => `${k}=${v[k]}`).join('  '));
    };
    const ready = () => page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 60000);
    await phase('Kaltstart (20 s)', async () => {
      await page.goto(stack.web);
      await ready();
      await sleep(20000);
    });
    await phase('Warmstart (20 s)', async () => {
      await page.reload();
      await ready();
      await sleep(20000);
    });
    await phase('Ruhe sichtbar', () => sleep(SECONDS * 1000));
    const title = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Hells Bells"))`;
    await (native ? page.tap(title) : page.dblclick(title));
    await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`, 'spielt', 20000);
    await sleep(8000);
    await phase('Musik sichtbar', () => sleep(SECONDS * 1000));
    await phase('Musik verborgen', async () => {
      await page.eval('window.__verbergen(true)');
      await sleep(SECONDS * 1000);
    });
    await page.eval(`window.musikapp.command('toggle')`);
    await sleep(3000);
    await phase('Verborgen pausiert', () => sleep(SECONDS * 1000));
    if (page.errors.length) console.error(view, 'Fehler:', page.errors.slice(0, 3));
    await page.close();
  }
} finally {
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
  await browser.close();
  await stack.stop();
}
process.exit(0);
