// Bildschirmfotos zu öffentlichen Links: die Seite für Leute ohne Konto (Handy und PC) und der Weg in der App (Blatt,
// Einstellungen). Der Weg wird dabei wirklich geklickt. Nur Testdaten, kein echter Server.
// Aufruf: SHOTS=/pfad [BUILD=/gebaute/oberfläche] node test/ui/linkShots.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dispose, startService } from '../social/helpers.js';
import { ALBUM, LIST, PUBLIC, SONG, startLinkMock } from '../social/linkMock.js';
import { newDevice, shot, startStack, launchBrowser, sleep, IDS } from './dnaProbe.mjs';

// Die App ist hier unter 127.0.0.1 angemeldet; eine öffentliche Adresse kennt nur der Dienst
process.env.PUBLIC_URL = PUBLIC;
const browser = await launchBrowser();
const PHONE = { width: 390, height: 844, mobile: true, cpu: 1 };
const PC = { width: 1280, height: 800, mobile: false, cpu: 1 };

async function publicPage() {
  const mock = await startLinkMock();
  mock.state.image = execFileSync('magick', ['-size', '640x640', 'gradient:#f0b060-#5a2440', '-fill', '#ffe2a8', '-draw', 'circle 320,300 320,160', '-quality', '82', 'jpg:-']);
  const hash = { Primary: { tag: 'L6GIcxxu0KRj~qxuRjWB-;t7WBay' } };
  for (const item of [...mock.state.items.values(), ...mock.state.list, ...mock.state.album]) if (item.ImageBlurHashes) item.ImageBlurHashes = hash;
  const names = ['Nachtfahrt', 'Küstenstraße', 'Ein Titel mit einem wirklich sehr langen Namen (Extended Version)', 'Morgen', 'Zweite Luft', 'Kein Empfang', 'Regenzeit', 'Halb acht'];
  mock.state.album = names.map((Name) => ({ ...mock.state.album[0], Name }));
  mock.state.list = names.map((Name, i) => ({ ...mock.state.list[0], Name, Artists: [['Band A'], ['Band B', 'Gast'], ['Die Dritte Band mit langem Namen']][i % 3] }));
  const service = await startService(mock);
  try {
    const url = {};
    for (const [type, id] of [['track', SONG], ['album', ALBUM], ['playlist', LIST]]) url[type] = `${service.base}/l/${(await service.post('alice', '/v1/links', { type, id })).body.link.id}`;
    mock.state.image = null;
    url.ohneCover = `${service.base}/l/${(await service.post('bob', '/v1/links', { type: 'track', id: SONG })).body.link.id}`;
    url.weg = `${service.base}/l/gibtesnicht`;
    await Promise.all(
      [['handy', PHONE], ['klein', { width: 320, height: 568, mobile: true }], ['pc', PC]].map(async ([device, size]) => {
        const page = await browser.newPage(size);
        for (const [name, to] of Object.entries(url)) {
          await page.goto(to);
          await page.eval(`document.querySelectorAll('details')[2] && (document.querySelectorAll('details')[2].open = true)`);
          await sleep(250);
          const state = await page.eval(`({ wide: document.documentElement.scrollWidth > innerWidth, cover: [...document.images].every((i) => i.naturalWidth > 0), styled: getComputedStyle(document.body).fontSize === '15px', small: [...document.querySelectorAll('a, summary')].filter((a) => a.checkVisibility() && a.getBoundingClientRect().height < 44).length })`);
          assert.deepEqual(state, { wide: false, cover: true, styled: true, small: 0 }, `${device} ${name}`);
          await shot(page, `seite-${device}-${name}`);
        }
        assert.deepEqual(page.errors ?? [], []);
      })
    );
  } finally {
    await dispose(service);
    await mock.close();
  }
}

const button = (text, root = 'dialog[open]') => `js:[...document.querySelectorAll('${root} button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const has = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`;

async function inApp() {
  const stack = await startStack({ buildDir: process.env.BUILD || null });
  try {
    await stack.befriend('alice', 'bob');
    for (const [device, size] of [['pc', PC], ['handy', PHONE]]) {
      const page = await newDevice(browser, stack, device, size);
      await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      // Zwischenablage nachbauen: Im kopflosen Browser ist sie gesperrt
      await page.eval(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.__copied = text; } } })`);
      const press = (target) => (size.mobile ? page.tap(target) : page.click(target));
      for (const [type, id, name] of [['track', IDS.stronger, 'Stronger'], ['album', IDS.graduation, 'Graduation']]) {
        await page.eval(`window.dispatchEvent(new CustomEvent('app:share', { detail: ${JSON.stringify({ type, id, name })} }))`);
        await page.waitFor(has('Für alle, auch ohne Konto'), 'Teilen-Blatt');
        await sleep(600);
        await shot(page, `app-${device}-blatt-${type}`);
        await press(button('Link teilen'));
        await page.waitFor(has('Link kopiert'), 'Hinweis');
        assert.match(await page.eval('window.__copied'), /^https:\/\/musik\.example\.org\/jellyfin\/musikapp-social\/l\/[\w-]{22}$/);
        await page.waitFor(`!document.querySelector('dialog[open]')`, 'Blatt zu');
      }
      if (size.mobile) {
        await page.click('.profile-btn');
        await sleep(1000);
        await page.click(button('Einstellungen', '.phone-menu-links'));
      } else await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, bubbles: true }))`);
      await page.waitFor(`!!document.querySelector('dialog.settings button')`, 'Einstellungen');
      await sleep(600);
      await press(button('Freunde', 'dialog.settings'));
      await page.waitFor(`document.querySelectorAll('.share-links li').length === 2`, 'Liste der Links');
      await page.eval(`document.querySelector('.share-links').scrollIntoView({ block: 'center' })`);
      await sleep(600);
      await shot(page, `app-${device}-einstellungen`);
      for (let left = 1; left >= 0; left--) {
        await press(button('Zurückziehen', '.share-links'));
        await press(button('Wirklich zurückziehen', '.share-links'));
        await page.waitFor(`document.querySelectorAll('.share-links li').length === ${left}`, 'Link zurückgezogen');
      }
      assert.deepEqual((await stack.service.get('alice', '/v1/links')).body.links, []);
      await page.close();
    }
  } finally {
    await stack.stop();
  }
}

const results = await Promise.allSettled([publicPage(), inApp()]);
await browser.close();
for (const { reason } of results) if (reason) console.error(reason);
const failed = results.some((one) => one.status === 'rejected');
console.log(failed ? 'fehlgeschlagen' : 'fertig');
process.exit(failed ? 1 : 0);
