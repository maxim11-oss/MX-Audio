// Downloads und Hören ohne Netz in der echten Oberfläche (offline.js im Browser, nachgebautes Jellyfin, freie Ports).
// Aufruf: node --test test/ui/offline.test.mjs   (braucht Chromium; fehlt es, werden die Tests übersprungen)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS, TRACKS } from './fakeJellyfin.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let stack;
let browser;
before(async () => {
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

// Seite mit steuerbarem Netz: net.type ('wifi' | 'cellular'), net.mode(id, wieOft) sagt, was mit einem Titel geschieht:
// 'ok', 'fail' (Verbindung reißt ab) oder 'hang' (lädt, bis abgebrochen wird)
async function openPage(modeSource = "() => 'ok'") {
  const page = await browser.newPage({ width: 420, height: 900, mobile: true });
  await page.goto(stack.web);
  await page.waitFor('!!window.musikapp', 'Player bereit', 30000);
  await page.eval(`(async () => {
    window.offline = await import('/src/offline.js');
    window.net = { type: 'wifi', asked: [], aborted: 0, mode: ${modeSource} };
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { get type() { return net.type; }, addEventListener() {} } });
    const real = window.fetch.bind(window);
    window.CapacitorWebFetch = (url, init) => {
      const id = /Audio\\/([0-9a-f]{32})\\/stream/.exec(url)?.[1];
      if (!id) return real(url, init);
      net.asked.push(id);
      const mode = net.mode(id, net.asked.filter((x) => x === id).length);
      if (mode === 'fail') return Promise.reject(new TypeError('Failed to fetch'));
      if (mode === 'hang') return new Promise((_, reject) => init.signal.addEventListener('abort', () => { net.aborted += 1; reject(new DOMException('weg', 'AbortError')); }));
      return real(url, init);
    };
  })()`);
  return page;
}
const has = (id) => `Boolean(JSON.parse(localStorage.getItem('musikapp.offline') || '{}').tracks?.['${id}'])`;
const album = (id) => JSON.stringify({ type: 'album', id, name: 'Album', imageId: id });

test('Download abbrechen bricht wirklich ab: nichts lädt weiter', { skip }, async () => {
  const page = await openPage("() => 'hang'");
  try {
    await page.eval(`offline.downloadSet(${album(IDS.long)})`);
    await page.waitFor('net.asked.length === 2', 'zwei Titel laden');
    await page.eval(`offline.removeSet('album', '${IDS.long}')`);
    await page.waitFor('net.aborted === 2', 'laufende Titel abgebrochen', 3000);
    await sleep(500);
    assert.equal(await page.eval('net.asked.length'), 2);
    assert.equal(await page.eval(`offline.setState('album', '${IDS.long}').state`), 'none');
    // Danach lädt anderes ganz normal
    await page.eval("net.mode = () => 'ok'");
    await page.eval(`offline.downloadSet(${album(IDS.hells)})`);
    await page.waitFor(`${has(IDS.hellsBells)} && ${has(IDS.backInBlack)}`, 'anderes Album geladen');
  } finally {
    await page.close();
  }
});

test('Mobilfunk: wartende Favoriten sperren das angetippte Album nicht', { skip }, async () => {
  stack.fake.favorites.add(IDS.stronger).add(IDS.goodLife);
  const page = await openPage();
  try {
    await page.eval("net.type = 'cellular'; offline.setOfflineSetting('auto', true)");
    await page.waitFor("JSON.parse(localStorage.getItem('musikapp.offline') || '{}').sets?.favorites?.ids.length === 2", 'Favoriten warten');
    await page.eval(`offline.downloadSet(${album(IDS.hells)})`);
    await page.waitFor(`${has(IDS.hellsBells)} && ${has(IDS.backInBlack)}`, 'Album geladen', 8000);
    assert.equal(await page.eval(has(IDS.stronger)), false, 'Favoriten warten weiter aufs WLAN');
  } finally {
    stack.fake.favorites.clear();
    await page.close();
  }
});

test('Reißt ein einzelner Titel ab, kommt er von selbst nach', { skip }, async () => {
  const page = await openPage(`(id, n) => (id === '${IDS.hellsBells}' && n === 1 ? 'fail' : 'ok')`);
  try {
    await page.eval(`offline.downloadSet(${album(IDS.hells)})`);
    await page.waitFor(has(IDS.backInBlack), 'zweiter Titel geladen');
    await page.waitFor(has(IDS.hellsBells), 'abgerissener Titel nachgeladen', 25000);
    assert.equal(await page.eval(`offline.setState('album', '${IDS.hells}').state`), 'done');
  } finally {
    await page.close();
  }
});

test('Neu in der heruntergeladenen Playlist: wartet im Mobilfunk aufs WLAN, auf Knopfdruck sofort', { skip }, async () => {
  const page = await openPage();
  const item = (id) => TRACKS.find((t) => t.Id === id);
  let ids = [IDS.stronger];
  try {
    await page.fake(`*/api/music/jf/Playlists/${IDS.rap}/Items*`, () => ({ Items: ids.map(item), TotalRecordCount: ids.length }));
    const desc = JSON.stringify({ type: 'playlist', id: IDS.rap, name: 'RAP' });
    await page.eval(`offline.downloadSet(${desc})`);
    await page.waitFor(has(IDS.stronger), 'erster Titel geladen');
    ids = [IDS.stronger, IDS.goodLife];
    await page.eval("net.type = 'cellular'; offline.setOfflineSetting('wifiOnly', true)");
    await page.waitFor(`JSON.parse(localStorage.getItem('musikapp.offline')).sets['playlist:${IDS.rap}'].ids.length === 2`, 'neuer Titel bekannt');
    await sleep(1500);
    assert.equal(await page.eval(`net.asked.includes('${IDS.goodLife}')`), false, 'lädt im Mobilfunk');
    await page.eval(`offline.downloadSet(${desc})`);
    await page.waitFor(has(IDS.goodLife), 'auf Knopfdruck geladen', 8000);
    // Aus der Playlist genommen: Die Kopie verschwindet
    ids = [IDS.goodLife];
    await page.eval("offline.setOfflineSetting('wifiOnly', true)");
    await page.waitFor(`!${has(IDS.stronger)}`, 'entfernter Titel gelöscht');
  } finally {
    await page.close();
  }
});

// Hält das erste fn(…) von Cache.prototype fest, bis net.release() kommt
const holdCache = (name) => `(() => {
  const real = Cache.prototype.${name};
  const gate = new Promise((resolve) => (net.release = resolve));
  net.held = 0;
  Cache.prototype.${name} = async function (...args) {
    const mine = net.held === 0 && (${name === 'keys'} || String(args[0]).includes('/audio/'));
    if (mine) net.held += 1;
    const result = await real.apply(this, args);
    if (mine) await gate;
    return result;
  };
})()`;
const inCache = (id) => `caches.open('mx-audio-v1').then((c) => c.match('https://offline.mx-audio.local/audio/${id}')).then(Boolean)`;

test('Abgleich beim Start löscht Verwaistes, aber nichts, was währenddessen fertig wurde', { skip }, async () => {
  const page = await openPage();
  try {
    await page.eval("caches.open('mx-audio-v1').then((c) => c.put('https://offline.mx-audio.local/audio/verwaist', new Response('x'))).then(() => true)");
    await page.eval(holdCache('keys'));
    await page.waitFor('net.held === 1', 'Abgleich hat aufgelistet', 15000);
    await page.eval(`offline.downloadSet(${album(IDS.hells)})`);
    await page.waitFor(`${has(IDS.hellsBells)} && ${has(IDS.backInBlack)} && offline.setState('album', '${IDS.hells}').state === 'done'`, 'Album geladen');
    await page.eval('net.release()');
    await sleep(1000);
    assert.equal(await page.eval(inCache('verwaist')), false, 'Verwaistes gelöscht');
    for (const id of [IDS.hellsBells, IDS.backInBlack]) {
      assert.equal(await page.eval(has(id)), true, 'steht noch in der Liste');
      assert.equal(await page.eval(inCache(id)), true, 'Datei noch da');
    }
  } finally {
    await page.close();
  }
});

test('Abgebrochen und gleich wieder angetippt: Der alte Auftrag löscht die neue Datei nicht', { skip }, async () => {
  const page = await openPage();
  try {
    await page.eval(holdCache('put'));
    await page.eval(`offline.downloadSet(${album(IDS.hells)})`);
    await page.waitFor('net.held === 1', 'erste Datei wird abgelegt');
    await page.eval(`offline.removeSet('album', '${IDS.hells}')`);
    await page.eval(`offline.downloadSet(${album(IDS.hells)})`);
    await page.waitFor(`offline.setState('album', '${IDS.hells}').state === 'done'`, 'neu geladen');
    await page.eval('net.release()');
    await sleep(1000);
    for (const id of [IDS.hellsBells, IDS.backInBlack]) {
      assert.equal(await page.eval(has(id)), true, 'steht noch in der Liste');
      assert.equal(await page.eval(inCache(id)), true, 'Datei noch da');
    }
  } finally {
    await page.close();
  }
});

test('Während des Abgleichs entfernt: Die Sammlung kommt nicht zurück', { skip }, async () => {
  const page = await openPage();
  try {
    await page.eval(`offline.downloadSet(${album(IDS.hells)})`);
    await page.waitFor(`offline.setState('album', '${IDS.hells}').state === 'done'`, 'Album geladen');
    await page.eval(`(() => {
      const real = window.fetch.bind(window);
      const gate = new Promise((resolve) => (net.release = resolve));
      net.held = 0;
      window.fetch = async (url, init) => {
        if (String(url?.url || url).includes('${IDS.hells}')) { net.held += 1; await gate; }
        return real(url, init);
      };
      offline.setOfflineSetting('wifiOnly', true);
    })()`);
    await page.waitFor('net.held > 0', 'Abgleich fragt nach dem Album');
    await page.eval(`offline.removeSet('album', '${IDS.hells}')`);
    await page.eval('net.release()');
    await sleep(1500);
    assert.equal(await page.eval(`offline.setState('album', '${IDS.hells}').state`), 'none');
    assert.equal(await page.eval(inCache(IDS.hellsBells)), false, 'Datei gelöscht');
  } finally {
    await page.close();
  }
});
