// Nebenseiten: Anmeldung, Musik anfragen und Playlist-Import in den Zuständen, die ein neuer Nutzer zuerst sieht.
// Teststand wie checklist.test.mjs. Aufruf: node --test test/ui/sidePages.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const raw = (status, error) => ({ raw: true, status, body: { error } });
const OUT = { connected: false, userName: null, server: '' };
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

async function open(fakes, storage = {}, device = { width: 390, height: 844, mobile: true }) {
  const page = await browser.newPage(device);
  for (const [glob, reply] of Object.entries(fakes)) await page.fake(glob, typeof reply === 'function' ? reply : () => reply);
  const items = Object.entries({ 'musikapp.deviceName': 'Probe', ...storage });
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: items.map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('') });
  await page.goto(stack.web);
  return page;
}
async function fill(page, selector, text) {
  await page.click(selector);
  await page.eval('document.activeElement.select?.()');
  await page.type(text);
}
const button = (scope, text) => `js:[...document.querySelectorAll('${scope} button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;

test('Anmeldung: Server aus und falsches Passwort sagen, was zu tun ist', { skip }, async () => {
  let reply = raw(502, 'Jellyfin ist unter http://x nicht erreichbar (fetch failed).');
  const page = await open({ '*/api/music/status*': OUT, '*/api/music/discover*': { servers: [] }, '*/api/music/connect*': () => reply });
  await page.waitFor(`!!document.querySelector('.connect')`);
  await fill(page, '.connect input[inputmode=url]', 'http://192.168.1.50:8096');
  await fill(page, '.connect input[autocomplete=username]', 'Oma');
  await fill(page, '.connect input[autocomplete=current-password]', 'falsch');
  await page.click('.connect .primary');
  const text = await page.waitFor(`document.querySelector('.connect [role=alert]')?.innerText`);
  assert.match(text, /192\.168\.1\.50:8096 antwortet nicht/);
  assert.doesNotMatch(text, /fetch failed/);
  assert.equal(await page.eval(`document.querySelector('.connect input[inputmode=url]').getAttribute('aria-invalid')`), 'true');

  reply = raw(401, 'Benutzername oder Passwort stimmen nicht.');
  await page.click('.connect .primary');
  await page.waitFor(`document.querySelector('.connect input[autocomplete=current-password]').getAttribute('aria-invalid') === 'true'`, 'Passwortfeld markiert');
  await page.click(button('.connect', 'Anzeigen'));
  assert.equal(await page.eval(`document.querySelector('.connect input[autocomplete=current-password]').type`), 'text');
  await page.close();
});

test('Anmeldung: Ein langer Servername macht das Formular nicht breiter als das Handy', { skip }, async () => {
  const page = await open({ '*/api/music/status*': OUT, '*/api/music/discover*': { servers: [{ name: 'Wohnzimmer', address: 'http://192.168.1.50:8096' }, { name: 'Jellyfin von Maximilian Alexander von Hohenzollern-Sigmaringen', address: 'http://192.168.1.51:8096' }] } });
  await page.waitFor(`!!document.querySelector('.connect-found button')`);
  const right = await page.eval(`Math.max(...[...document.querySelectorAll('.connect, .connect *')].map((e) => e.getBoundingClientRect().right))`);
  assert.ok(right <= 390, `reicht bis ${right} px`);
  await page.close();
});

test('Scheitert schon die Frage nach dem Konto, hilft „Erneut versuchen“', { skip }, async () => {
  let reply = raw(500, 'Die App antwortet nicht.');
  const page = await open({ '*/api/music/status*': () => reply, '*/api/music/discover*': { servers: [] } });
  await page.waitFor(`!!(${button('body', 'Erneut versuchen').slice(3)})`, 'Meldung mit Knopf');
  reply = OUT;
  await page.click(button('body', 'Erneut versuchen'));
  await page.waitFor(`!!document.querySelector('.connect')`, 'Anmeldung nach dem zweiten Versuch');
  await page.close();
});

test('Musik anfragen: Ein Aussetzer der Suche lässt sich wiederholen', { skip }, async () => {
  let reply = raw(502, 'Lidarr antwortet nicht.');
  const page = await open(
    { '*/api/requests/status*': { configured: true, shared: true, ready: true }, '*/api/requests/missing*': { albums: [] }, '*/api/requests/queue*': { items: [] }, '*/api/requests/search*': () => reply },
    { 'musikapp.tab': 'requests' },
  );
  await page.waitFor(`!!document.querySelector('.request-lead')`, 'Seite', 40000);
  await fill(page, 'input[type=search]', 'kanye');
  await page.waitFor(`!!(${button('.music', 'Erneut versuchen').slice(3)})`, 'Fehler mit Knopf');
  reply = { artists: [], albums: [{ id: 'a1', title: 'Donda', artist: 'Kanye West', type: 'Album', year: '2021', image: null, inLibrary: false }] };
  await page.click(button('.music', 'Erneut versuchen'));
  await page.waitFor(`document.querySelector('.request-list')?.innerText.includes('Donda')`, 'Treffer');
  await page.close();
});

test('Import: Nach einem Abbruch entsteht beim zweiten Versuch keine zweite Playlist', { skip }, async () => {
  const lib = Array.from({ length: 250 }, (_, i) => ({ id: i ? `${IDS.stronger}${i}` : IDS.stronger, title: `Lied Nummer ${i}`, artist: 'Kanye West' }));
  let created = 0;
  let added = 0;
  const page = await open({
    '*/api/music/library*': { tracks: lib },
    '*/api/music/playlists/*/items': () => ((added += 1) === 1 ? raw(502, 'Jellyfin ist nicht erreichbar.') : { ok: true }),
    '*/api/music/playlists': () => ((created += 1), { id: 'neu', name: 'Test' }),
  });
  await page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 40000);
  await page.waitFor(`(() => { if (document.querySelector('dialog.import .tabs')) return true; window.dispatchEvent(new Event('app:import-open')); return false; })()`, 'Import');
  await page.click(button('dialog.import', 'Text'));
  await fill(page, 'dialog.import textarea', lib.map((t) => `${t.artist} - ${t.title}`).join('\n'));
  await page.click('dialog.import form .primary');
  const submit = button('dialog.import', 'Playlist anlegen');
  await page.waitFor(`!!(${submit.slice(3)})`, 'Prüfen');
  await page.click(submit);
  await page.waitFor(`!!document.querySelector('dialog.import [role=alert]')`, 'Fehler');
  await page.click(submit);
  await page.waitFor(`document.querySelector('dialog.import')?.innerText.includes('ist angelegt')`, 'angelegt');
  assert.equal(created, 1, 'Playlist mehrfach angelegt');
  assert.equal(added, 2);
  await page.close();
});
