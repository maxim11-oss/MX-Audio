// Musik, die noch fehlt: Regale auf der Startseite, Stand der eigenen Anfragen, Meldung „jetzt da“ und das Video als Ersatz.
// Lidarr, Deezer und YouTube sind Attrappen. Mit SHOTS=/pfad entstehen dabei Bildschirmfotos.
// Aufruf: node --test test/ui/entdecken.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findChromium, launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const SHOTS = process.env.SHOTS;
const PC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, mobile: true };
const uuid = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const art = (hue) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="hsl(${hue} 45% 40%)"/><circle cx="5" cy="5" r="3" fill="hsl(${hue + 40} 50% 62%)"/></svg>`)}`;
const release = (n, title, artist, type = 'Album') => ({ artist, title, type, date: '2026-12-18', image: art(n * 47) });
const DISCOVER = {
  releases: [release(1, 'Nordlicht', 'Testband Eins'), release(2, 'Später Zug', 'Testband Zwei', 'Single'), release(3, 'Ein außergewöhnlich langer Albumtitel mit Zusatz', 'Testband mit ziemlich langem Namen', 'EP'), release(4, 'Kreise', 'Testband Vier')],
  artists: [1, 2, 3].map((n) => ({ name: `Nachbarband ${n}`, image: art(n * 80), because: ['Kanye West', 'AC/DC'].slice(0, n), album: { title: `Debüt ${n}`, type: 'Album', date: '2020-01-01', image: art(n * 80 + 20) } })),
  pending: false,
};
const entry = (n, title, state, extra) => ({ id: uuid(n), kind: 'album', title, artist: `Testband ${n}`, image: art(n * 47), track: '', release: '', at: 1000 - n, before: 0, filesAt: 0, seen: false, state, text: '', ...extra });
const STATES = [
  entry(1, 'Nordlicht', 'requested', { artist: 'Testband Eins', text: 'Lidarr sucht eine Quelle.' }),
  entry(2, 'Morgenrot', 'loading', { progress: 0.43 }),
  entry(3, 'Ein außergewöhnlich langer Albumtitel mit Zusatz', 'problem', { text: 'Die Musik ist geladen, aber Lidarr kann sie nicht zuordnen.' }),
  entry(4, 'Glashaus', 'importing', { text: 'Geladen, wird einsortiert.' }),
  entry(5, 'Graduation', 'here', { artist: 'Kanye West', itemId: IDS.graduation, seen: true }),
];
let stack;
let browser;

before(async () => {
  if (skip) return;
  stack = await startStack();
  // Nichts geht nach draußen, auch nicht aus dem Rahmen des Videos
  browser = await launchBrowser({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost'] });
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

const button = (scope, text) => `js:[...document.querySelectorAll('${scope} button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const card = (title) => `[...document.querySelectorAll('.discover-card')].find((c) => c.innerText.includes(${JSON.stringify(title)}))`;
const shelf = (title) => `[...document.querySelectorAll('h2')].some((h) => h.innerText.trim() === ${JSON.stringify(title)})`;
const NEW = 'Neu erschienen, noch nicht da';
const SIMILAR = 'Ähnliche Künstler, noch nicht da';

// world: { discover, mine, queue, wish } lässt sich während des Tests ändern
async function open(world, { device = PC, storage = {} } = {}) {
  const page = await browser.newPage({ ...device, blocked: ['*/api/music/lyrics*'] });
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  page.sent = [];
  page.on('Network.requestWillBeSent', ({ request }) => page.sent.push(`${request.method} ${request.url.replace(/^https?:\/\/[^/]+/, '')}`));
  const fakes = {
    '*/api/requests/mine/seen': () => ({ ok: true }),
    '*/api/requests/mine': () => ({ requests: world.mine || [] }),
    '*/api/requests/status*': () => ({ configured: true, shared: true, ready: world.ready !== false }),
    '*/api/requests/missing*': () => ({ albums: [] }),
    '*/api/requests/queue*': () => world.queue || { items: [] },
    '*/api/requests/wish': () => world.wish?.() || { ok: true },
    '*/api/requests/lookup*': () => ({ found: true, artist: 'Testband Eins', album: 'Nordlicht', year: '2026', cover: art(47), tracks: [{ disc: 1, no: 1, name: 'Aufbruch', ms: 200000 }, { disc: 1, no: 2, name: 'Polarnacht', ms: 180000 }] }),
    '*/api/discover': () => world.discover || { releases: [], artists: [], pending: false },
    '*/api/videos/find*': () => ({ videos: [{ id: 'aaaaaaaaaaa', channel: 'Testband', title: 'Video', seconds: 200 }, { id: 'bbbbbbbbbbb', channel: 'Zweitkanal', title: 'Video 2', seconds: 200 }] }),
  };
  for (const [glob, reply] of Object.entries(fakes)) await page.fake(glob, reply);
  const items = Object.entries({ 'musikapp.deviceName': 'Probe', ...storage });
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) { ${items.map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('')} }` });
  await page.goto(stack.web);
  await page.waitFor('!!document.querySelector(".track, .card, .request-lead")', 'Seite', 40000);
  return page;
}
async function shot(page, name) {
  const wide = await page.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth');
  assert.ok(wide <= 1, `${name}: Seite ist ${wide} px zu breit`);
  if (!SHOTS) return;
  await new Promise((resolve) => setTimeout(resolve, 400));
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot(`${SHOTS}/${name}.png`);
}
const sent = (page, pattern) => page.sent.filter((line) => pattern.test(line));
// Auf Dinge warten, die nur der Test sieht (gesendete Anfragen)
async function until(check, what, ms = 25000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Zeitüberschreitung: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
const into = (page, title) => page.eval(`${card(title)}.scrollIntoView({ block: 'center' })`);

test('Startseite: Regale mit Knopf; Angefragtes zeigt seinen Stand, ein Fehlschlag sagt warum', { skip }, async () => {
  const world = { discover: DISCOVER, mine: [STATES[0]] };
  const page = await open(world);
  await page.waitFor(`${shelf(NEW)} && ${shelf(SIMILAR)}`, 'Regale', 20000);
  await page.waitFor(`${card('Nordlicht')}.innerText.includes('Angefragt')`, 'Stand statt Knopf');
  assert.equal(await page.eval(`${card('Nordlicht')}.querySelectorAll('.secondary').length`), 0);
  await into(page, 'Nordlicht');
  await shot(page, 'pc-startseite-regale');

  world.wish = () => ({ raw: true, status: 404, body: { error: 'Lidarr kennt das Album noch nicht.' } });
  await page.click(`js:${card('Kreise')}.querySelector('.secondary')`);
  await page.waitFor(`${card('Kreise')}.querySelector('[role=alert]')?.innerText.includes('kennt das Album noch nicht')`, 'Erklärung');
  world.wish = () => {
    world.mine = [...world.mine, entry(6, 'Kreise', 'loading', { artist: 'Testband Vier', progress: 0.1 })];
    return { ok: true };
  };
  await page.click(`js:${card('Kreise')}.querySelector('.secondary')`);
  await page.waitFor(`${card('Kreise')}.innerText.includes('Lädt, 10 %')`, 'Stand nach der Anfrage');
  assert.equal(sent(page, /POST .*\/requests\/wish$/).length, 2);
  await page.click(`js:${card('Nachbarband 1')}.querySelector('.discover-open')`);
  await page.waitFor(`document.querySelector('.wanted-tracks')?.innerText.includes('Aufbruch')`, 'Seite des fehlenden Albums');
  await shot(page, 'pc-album-fehlt');
  // Videoknopf und Länge stehen in der Zeile des Titels
  assert.ok(await page.eval(`(() => { const row = document.querySelector('.wanted-tracks .track'); const mid = (s) => { const r = row.querySelector(s).getBoundingClientRect(); return r.top + r.height / 2; }; return Math.abs(mid('.track-title') - mid('.wanted-end .mono')) < 6; })()`), 'Länge ist umgebrochen');
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('Kein Regal: nichts gefunden, kein Lidarr, Handy und Tablet', { skip }, async () => {
  for (const [world, options] of [[{}, {}], [{ discover: DISCOVER, ready: false }, {}], [{ discover: DISCOVER }, { device: PHONE }], [{ discover: DISCOVER }, { device: { width: 1180, height: 820, mobile: true }, storage: { 'musikapp.forceTablet': '1' } }]]) {
    const page = await open(world, options);
    await new Promise((resolve) => setTimeout(resolve, 3500));
    assert.equal(await page.eval(`${shelf(NEW)} || ${shelf(SIMILAR)}`), false);
    await page.close();
  }
});

test('Anfragen: jeder Stand mit Erklärung, auch bei defekter Warteschlange', { skip }, async () => {
  const world = { mine: STATES, queue: { raw: true, status: 502, body: { error: 'Lidarr kann gerade nicht sagen, was lädt. Anfragen geht trotzdem.' } } };
  const page = await open(world, { storage: { 'musikapp.tab': 'requests' } });
  const text = await page.waitFor(`document.querySelectorAll('.my-requests li').length === 5 && document.querySelector('.my-requests').innerText`, 'Liste', 30000);
  for (const part of ['Angefragt', 'Lidarr sucht eine Quelle.', 'Lädt, 43 %', 'kann sie nicht zuordnen', 'Erneut anfragen', 'Wird einsortiert', 'Öffnen']) assert.ok(text.includes(part), part);
  await page.waitFor(`document.body.innerText.includes('Lidarr kann gerade nicht sagen, was lädt')`, 'Warteschlange defekt');
  await shot(page, 'pc-anfragen');
  await page.click(button('.my-requests', 'Öffnen'));
  await page.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Graduation')`, 'Album');
  await page.close();

  const phone = await open(world, { device: PHONE, storage: { 'musikapp.tab': 'requests' } });
  await phone.waitFor(`document.querySelectorAll('.my-requests li').length === 5`, 'Liste am Handy', 30000);
  await phone.eval(`document.querySelector('.my-requests').scrollIntoView({ block: 'start' })`);
  await shot(phone, 'handy-anfragen');
  const small = await phone.eval(`[...document.querySelectorAll('.my-requests button')].map((b) => [b.innerText || b.ariaLabel, b.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5 || r.width < 43.5).map(([name]) => name)`);
  assert.deepEqual(small, []);
  await phone.close();
});

test('Regale am Handy, wenn sie eingeschaltet sind', { skip }, async () => {
  const page = await open({ discover: DISCOVER, mine: [STATES[0]] }, { device: PHONE, storage: { 'musikapp.discoverTouch': 'true' } });
  await page.waitFor(`${shelf(NEW)} && ${shelf(SIMILAR)}`, 'Regale', 20000);
  await into(page, 'Nordlicht');
  await shot(page, 'handy-startseite-regale');
  assert.equal(await page.eval(`getComputedStyle(${card('Nachbarband 1')}.querySelector('.cover')).borderRadius`), '50%');
  await page.close();
});

test('Meldung: Was angekommen ist, meldet sich einmal und führt zum Album', { skip }, async () => {
  const page = await open({ mine: [{ ...STATES[4], seen: false }, STATES[0]] });
  await page.waitFor(`document.querySelector('.notice-toast.show')?.innerText.includes('„Graduation“ von Kanye West ist jetzt da.')`, 'Hinweis', 30000);
  await until(() => sent(page, /POST .*\/requests\/mine\/seen/).length === 1, 'als gesehen gemeldet');
  await shot(page, 'pc-meldung');
  await page.click(button('.notice-toast', 'Öffnen'));
  await page.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Graduation')`, 'Album');
  await page.close();
});

test('Video als Ersatz: Musik hält an, nichts zählt als Wiedergabe, das nächste Video springt ein', { skip }, async () => {
  const page = await open({ mine: STATES });
  const song = { id: IDS.stronger, name: 'Stronger', artist: 'Kanye West', album: 'Graduation', albumId: IDS.graduation, imageId: IDS.graduation, durationMs: 240000 };
  await page.waitFor('!!window.musikapp?.load', 'Player');
  await page.run((track) => window.musikapp.load({ queue: [track], index: 0, position: 0, playing: true }), song);
  const playing = 'window.musikapp.state().playing';
  await page.waitFor(playing, 'Musik läuft');
  await page.eval(`window.dispatchEvent(new CustomEvent('app:command', { detail: { name: 'go', arg: 'requests' } }))`);
  await page.waitFor(`document.querySelectorAll('.my-requests li').length === 5`, 'Liste', 30000);
  const plays = () => stack.mock.state.forbidden.filter((line) => !/Progress|Stopped/.test(line)).length;
  const before = plays();
  await page.click(button('.my-requests', 'Video'));
  await page.waitFor(`document.querySelector('.stand-in iframe')?.src.includes('/video.html')`, 'Video');
  await page.waitFor(`!(${playing})`, 'Musik angehalten');
  const text = await page.eval(`document.querySelector('.stand-in').innerText`);
  assert.match(text, /Video von YouTube \(Testband\)/);
  await shot(page, 'pc-video');
  // YouTube sperrt das Einbetten: Die Nachricht kommt aus dem Rahmen
  await page.eval(`(() => { const f = document.querySelector('.stand-in iframe'); window.dispatchEvent(new MessageEvent('message', { source: f.contentWindow, origin: new URL(f.src).origin, data: { mx: 'video', event: { error: 150 } } })); })()`);
  await page.waitFor(`document.querySelector('.stand-in').innerText.includes('Zweitkanal')`, 'zweites Video');
  await page.click(button('.stand-in', 'Schließen'));
  await page.waitFor(`!document.querySelector('.stand-in iframe')`, 'geschlossen');
  assert.equal(plays(), before, 'keine neue Wiedergabe gemeldet');
  assert.deepEqual(page.errors, []);
  await page.close();
});
