// Spalten der Playlist am PC wie bei Spotify (Maxim 22.12.): Künstler, Album, Hinzugefügt von, Hinzugefügt am, Dauer.
// Aufruf: node --test test/ui/columns.test.mjs (mit SHOTS=/ordner auch Bilder)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS, TRACKS } from './fakeJellyfin.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const SHOTS = process.env.SHOTS;
let stack;
let browser;
let pc;
const shot = async (name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await pc.screenshot(`${SHOTS}/${name}.png`);
};
const HEAD = `[...document.querySelectorAll('.dd-thead > span')].filter((e) => e.getClientRects().length).map((e) => e.innerText.trim()).filter(Boolean)`;
const ROWS = `[...document.querySelectorAll('.tracks.dd-table li .track')].map((r) => [...r.children].filter((e) => e.getClientRects().length).map((e) => e.innerText.trim()))`;
const open = async () => {
  await pc.goto(stack.web);
  await pc.run((id) => {
    localStorage.setItem('musikapp.library', JSON.stringify([{ type: 'playlist', id, addedAt: 3 }]));
    localStorage.setItem('musikapp.library.seeded', '1');
  }, IDS.rap);
  await pc.reload();
  await pc.click(`js:[...document.querySelectorAll('.side-lib .lib-row')].find((e) => e.querySelector('strong').innerText === 'RAP')?.querySelector('.card')`);
  await pc.waitFor(`document.querySelectorAll('.tracks.dd-table li').length > 0`, 'Playlist', 20000);
  // Der Seitenübergang schluckt Klicks, bis er durch ist
  await pc.waitFor(`!document.getAnimations().some((a) => a.effect?.pseudoElement?.startsWith('::view-transition'))`, 'Übergang zu Ende');
};

before(async () => {
  if (skip) return;
  stack = await startStack();
  stack.mock.addPlaylist(IDS.rap, stack.users.alice, 'RAP');
  browser = await launchBrowser();
  pc = await browser.newPage();
  await pc.resize(1920, 1000, false);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

test('Playlist: alle Spalten, nach dem Hinzufügen mit genauem Tag', { skip }, async () => {
  // Über die App hinzugefügt: der Dienst merkt sich Tag und Konto
  const added = await fetch(`${stack.app}/api/music/playlists/${IDS.rap}/entries`).then((r) => r.json());
  assert.equal(added.items[IDS.stronger].exact, false);
  const items = [IDS.stronger, IDS.hellsBells, ...TRACKS.filter((t) => ![IDS.stronger, IDS.hellsBells].includes(t.Id)).slice(0, 14).map((t) => t.Id)];
  await stack.service.post('alice', `/v1/playlists/${IDS.rap}/entries`, { ids: [IDS.stronger] });
  if (SHOTS) await pc.fake('*/api/music/jf/Playlists/*/Items*', () => ({ Items: items.map((id) => ({ ...TRACKS.find((t) => t.Id === id), PlaylistItemId: `e${id}` })), TotalRecordCount: items.length }));
  await open();
  await pc.waitFor(`document.querySelectorAll('.track-by .avatar').length > 0`, 'Hinzugefügt von', 15000);
  await shot('playlist-1920');
  assert.deepEqual(await pc.eval(HEAD), ['#', 'Titel', 'Künstler', 'Album', 'Hinzugefügt von', 'Hinzugefügt am']);
  const rows = await pc.eval(ROWS);
  const today = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
  assert.deepEqual([rows[0][2], rows[0][3], rows[0][5]], ['Kanye West', 'Graduation', today]);
  assert.match(rows[0][4], /Alice$/);
  assert.equal(rows[1][5], 'ab 23. Okt. 2026', 'ohne Vermerk: frühestens');
  // Kopf und Zeilen stehen untereinander
  const off = await pc.eval(`(() => { const x = (s) => document.querySelector(s).getBoundingClientRect().left; return [x('.dd-h-album') - x('.track-album'), x('.dd-h-extra') - x('.track-by')].map(Math.abs); })()`);
  assert.ok(Math.max(...off) < 1, `versetzt: ${off}`);
});

test('Spalten-Menü schaltet um und bleibt offen; schmale Mitte lässt Spalten weg', { skip }, async () => {
  await pc.click('.dd-h-cols');
  await pc.waitFor(`document.querySelectorAll('.col-choice').length === 7`, 'Spalten-Menü');
  await shot('menue');
  await pc.click(`js:[...document.querySelectorAll('.col-choice')].find((e) => e.innerText.includes('Erscheinungsdatum'))`);
  await pc.waitFor(`${HEAD}.includes('Erschienen')`, 'Erschienen');
  assert.ok(await pc.eval(`document.querySelectorAll('.col-choice').length === 7`), 'Menü bleibt offen');
  await pc.click(`js:[...document.querySelectorAll('.col-choice')].find((e) => e.innerText.includes('Hinzugefügt von'))`);
  await pc.waitFor(`!${HEAD}.includes('Hinzugefügt von')`, 'ausgeblendet');
  for (const width of [1440, 1280, 1000]) {
    await pc.resize(width, 900, false);
    await new Promise((r) => setTimeout(r, 400));
    await shot(`playlist-${width}`);
    const title = await pc.eval(`document.querySelector('.tracks.dd-table .track-title').getBoundingClientRect().width`);
    assert.ok(title > 110, `Titel bei ${width}: ${title} px`);
    assert.ok(await pc.eval(`(() => { const t = document.querySelector('.tracks.dd-table .track'); return t.scrollWidth <= t.clientWidth + 1; })()`), `kein Überlauf bei ${width}`);
  }
});
