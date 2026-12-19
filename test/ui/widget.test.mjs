// Widgets auf dem Startbildschirm von Android: Die Oberfläche läuft hier wie in der App (Capacitor nachgebaut, Server-Teil
// in der Oberfläche) gegen das nachgebaute Jellyfin. Geprüft wird, was beim Widget ankommt und ob Antippen die Statistik
// öffnet. Das Zeichnen selbst (StatsWidgetPainter.java) läuft nur auf einem Gerät.
// Aufruf: node --test test/ui/widget.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
let stack;
let browser;
let pad;

// Stellt sich als Capacitor unter Android vor. Was an StatsWidget geht, landet in window.__widget; die Adresse, mit der
// das Widget die App öffnet, wird wie von Capacitor aufgehoben, bis jemand zuhört.
function fakeAndroid() {
  const promise = (...names) => names.map((name) => ({ name, rtype: 'promise' }));
  const listeners = [];
  window.__widget = { calls: [], placed: false, coverId: '' };
  window.__openUrl = (url) => listeners.filter((l) => l.event === 'appUrlOpen').forEach((l) => l.callback({ url }));
  // Hörverlauf: drei Titel, alle heute (die Antworten von Playback Reporting in Jellyfin)
  const songs = JSON.parse(localStorage.getItem('test.songs') || '[]');
  const real = window.fetch;
  window.fetch = async (url, init) => {
    if (!String(url).includes('submit_custom_query') || !songs.length) return real(url, init);
    const sql = JSON.parse(init.body).CustomQueryString;
    const now = new Date();
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const today = iso(now);
    let results = [];
    if (sql.startsWith('SELECT COUNT(*)')) results = [['14', '5430', '3', '1', today]];
    else if (sql.startsWith('SELECT date(')) results = [[today, '14', '5430']];
    else if (sql.startsWith('SELECT DISTINCT')) results = songs.map((id) => [id]);
    else if (sql.includes('ORDER BY 2 DESC')) results = songs.map((id, i) => [id, String(9 - 3 * i), '1500']);
    return new Response(JSON.stringify({ results }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const held = sessionStorage.getItem('test.launchUrl');
  sessionStorage.removeItem('test.launchUrl');
  window.androidBridge = { postMessage() {} };
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    PluginHeaders: [
      { name: 'StatsWidget', methods: promise('status', 'set', 'clear') },
      { name: 'App', methods: [{ name: 'addListener' }, { name: 'removeListener' }, ...promise('minimizeApp', 'getInfo')] },
    ],
    nativePromise: async (plugin, method, options) => {
      if (plugin !== 'StatsWidget') return {};
      const widget = window.__widget;
      if (method === 'status') return { placed: widget.placed, coverId: widget.coverId };
      widget.calls.push({ method, ...options });
      if (method === 'set' && (options.cover || !options.coverId)) widget.coverId = options.coverId;
      return {};
    },
    nativeCallback: (plugin, method, options, callback) => {
      if (plugin !== 'App' || method !== 'addListener') return '0';
      listeners.push({ event: options.eventName, callback });
      if (held && options.eventName === 'appUrlOpen') setTimeout(() => callback({ url: held }));
      return String(listeners.length);
    },
  };
}

before(async () => {
  if (skip) return;
  stack = await startStack();
  // In der App holt das Gerät die Daten von Jellyfin, ohne die Grenzen eines Browsers
  browser = await launchBrowser({ args: ['--disable-web-security'] });
  pad = await browser.newPage({ width: 1200, height: 800, mobile: true });
  await pad.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeAndroid})()` });
  await pad.goto(stack.web);
  const login = await pad.run(
    async (server) => (await import('/src/native/server.js')).handle('POST', '/music/connect', { server, username: 'alice', password: 'test' }),
    stack.fake.url
  );
  assert.equal(login.status, 200, JSON.stringify(login.data));
  // Titel mit Cover aus der Bibliothek
  await pad.run(async () => {
    const { data } = await (await import('/src/native/server.js')).handle('GET', '/music/jf/Items?userId=me&IncludeItemTypes=Audio&Recursive=true&Limit=200');
    const songs = data.Items.filter((item) => item.AlbumPrimaryImageTag).slice(0, 3);
    localStorage.setItem('test.songs', JSON.stringify(songs.map((item) => item.Id)));
  });
  await pad.reload();
  await pad.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 30000);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

const statsShown = `[...document.querySelectorAll('.stats')].some((e) => e.offsetParent)`;

test('Widget bekommt nach dem Start die Woche, das Cover nur einmal', { skip }, async () => {
  const first = await pad.waitFor(`window.__widget.calls.find((c) => c.method === 'set')`, 'Zahlen fürs Widget', 30000);
  const stats = await pad.run(async () => (await import('/src/api.js')).api('/music/stats?range=7'));
  assert.match(first.week, /^\d{4}-\d\d-\d\d$/);
  assert.equal(stats.seconds, 5430);
  assert.equal(first.seconds, 5430);
  const days = first.days.split(',').map(Number);
  assert.equal(days.length, 7);
  assert.equal(days[(new Date().getDay() + 6) % 7], 5430, 'Balken von heute');
  assert.equal(first.song, stats.topTracks[0].item.Name);
  assert.equal(first.plays, 9);
  assert.equal(first.accent, '#1ed760');
  assert.ok(first.coverId, 'Album des Top-Titels');
  assert.ok(first.cover?.length > 50, 'Cover als Base64');
  // Ohne Widget auf dem Startbildschirm passiert beim Verlassen nichts, mit Widget kommt der neue Stand ohne Cover
  const hide = () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
  };
  await pad.run(hide);
  await new Promise((resolve) => setTimeout(resolve, 800));
  assert.equal(await pad.eval('window.__widget.calls.length'), 1);
  await pad.eval('window.__widget.placed = true');
  await pad.run(hide);
  const second = await pad.waitFor('window.__widget.calls[1]', 'zweiter Stand');
  assert.equal(second.seconds, first.seconds);
  assert.equal(second.cover, undefined);
});

test('Antippen öffnet die Statistik, auch über einem offenen Fenster', { skip }, async () => {
  assert.equal(await pad.eval(statsShown), false);
  await pad.eval(`window.__openUrl('mxaudio://etwas-anderes')`);
  assert.equal(await pad.eval(statsShown), false);
  await pad.click('.card');
  await pad.waitFor(`document.querySelectorAll('.tracks .track').length > 0 || !!document.querySelector('h1')`, 'Album');
  await pad.eval(`window.dispatchEvent(new CustomEvent('app:command', { detail: { name: 'settings' } }))`);
  await pad.waitFor(`document.querySelectorAll('dialog[open]').length === 1`, 'Einstellungen offen');
  await pad.eval(`window.__openUrl('mxaudio://statistik')`);
  await pad.waitFor(statsShown, 'Statistik');
  await pad.waitFor(`document.querySelectorAll('dialog[open]').length === 0`, 'Einstellungen zu');
});

test('Antippen startet die App gleich in der Statistik', { skip }, async () => {
  await pad.eval(`localStorage.setItem('musikapp.tab', JSON.stringify('discover')); sessionStorage.setItem('test.launchUrl', 'mxaudio://statistik')`);
  await pad.reload();
  await pad.waitFor(statsShown, 'Statistik nach Kaltstart', 30000);
  assert.deepEqual(pad.errors, []);
});

test('Abgemeldet: Das Widget wird geleert', { skip }, async () => {
  await pad.run(async () => (await import('/src/native/server.js')).handle('POST', '/music/disconnect', {}));
  await pad.run(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
  });
  await pad.waitFor(`window.__widget.calls.at(-1)?.method === 'clear'`, 'Widget geleert');
});
