// Bildschirmfotos der Nebenseiten (kein Teil von npm test): Anmeldung, Einstellungen, Playlist-Import, Musik anfragen,
// Spotify, Last.fm, Vergleich mit Freunden, Handy-Menü und Tastenkürzel, je Gerät und Zustand. Dazu eine Prüfung auf
// seitliches Überlaufen, Tippflächen unter 44 px (Handy, Tablet) und Kontrast unter 4,5:1.
// Aufruf: SHOTS=/pfad/zu/bildern [NUR=anmeldung,import] [GERAET=handy] node test/ui/sideShots.mjs
import fs from 'node:fs';
import { launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

const SHOTS = process.env.SHOTS;
const only = (process.env.NUR || '').split(',').filter(Boolean);
const wanted = (name) => !only.length || only.includes(name);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DEVICES = {
  handy: { width: 390, height: 844, mobile: true },
  tablet: { width: 820, height: 1180, mobile: true, tablet: true },
  pc: { width: 1280, height: 800 },
};
const LONG = 'Ein außergewöhnlich langer Titel mit Zusatz und Untertitel (Extended Radio Edit, Remastered 2024)';
const NAME = 'Maximilian Alexander von Hohenzollern-Sigmaringen';

const raw = (status, error) => ({ raw: true, status, body: { error } });
const never = { raw: true, delay: null };
const LIB = [
  { id: IDS.stronger, title: 'Stronger', artist: 'Kanye West' },
  { id: IDS.goodLife, title: 'Good Life (Live)', artist: 'Kanye West' },
  { id: IDS.hellsBells, title: 'Hells Bells', artist: 'AC/DC' },
];
const album = (n, extra) => ({ id: `album-${n}`, title: ['Donda', 'Back to Black', LONG][n % 3], artist: ['Kanye West', 'Amy Winehouse', NAME][n % 3], type: ['Album', 'EP', 'Single'][n % 3], year: '2021', image: null, inLibrary: n === 1, ...extra });
const FOUND = { albums: [0, 1, 2].map((n) => album(n)), artists: [{ id: 'k1', name: 'Kanye West', note: 'Rapper aus Chicago', image: null, inLibrary: false }, { id: 'k2', name: NAME, note: '', image: null, inLibrary: true }] };
const QUEUE = { items: [
  { id: 1, title: 'Donda', artist: 'Kanye West', state: 'downloading', progress: 0.42, problem: null },
  { id: 2, title: LONG, artist: NAME, state: 'importPending', progress: 1, problem: 'No files found are eligible for import in /downloads/complete/music' },
  { id: 3, title: 'Back to Black', artist: 'Amy Winehouse', state: 'queued', progress: 0, problem: null },
] };
const person = (id, name, extra) => ({ id, name, seconds: 36000, plays: 320, tracks: 140, now: null, match: 62, topArtists: [{ name: 'Kanye West' }, { name: 'AC/DC' }], shared: { artists: [], tracks: [] }, ...extra });
const track = (id, name, artist, extra) => ({ id, name, artist, albumId: IDS.graduation, hasImage: true, mine: 12, theirs: 34, ...extra });
const FRIENDS = (users, sharing = true) => ({ sharing, users: users.map((u) => ({ tracksTop: [], ...u })), tracks: [], artists: [], albums: [] });
const COMPARE = (b, c) => FRIENDS([
  person(b, 'Bob', { now: { playing: true, paused: false, at: Date.now(), item: track(IDS.stronger, 'Stronger', 'Kanye West') }, shared: { artists: [{ id: IDS.kanye, name: 'Kanye West', mine: 12, theirs: 30 }, { id: IDS.acdc, name: 'AC/DC', mine: 4, theirs: 9 }], tracks: [track(IDS.stronger, 'Stronger', 'Kanye West'), track(IDS.goodLife, LONG, NAME)] } }),
  person('aaaaaaaa11111111aaaaaaaa11111111', 'Alice', { me: true, seconds: 21000 }),
  person(c, NAME, { seconds: 1200, plays: 9, tracks: 4, match: null, topArtists: [], now: { playing: false, paused: false, at: Date.now() - 7200000, item: track(IDS.goodLife, LONG, NAME) } }),
]);
const fmArtist = (name, extra) => ({ name, because: ['Kanye West', 'AC/DC'], plays: 210, ...extra });
const FM = { seeds: ['Kanye West', 'AC/DC'], fresh: [fmArtist('Kid Cudi', { album: { name: 'Man on the Moon', image: null } }), fmArtist(NAME, { album: { name: LONG, image: null } }), fmArtist('Pusha T')], missing: [fmArtist(NAME)], shelved: [{ id: IDS.bonez, name: 'Bonez MC', because: ['Kanye West'], hasImage: true }] };

const stack = await startStack();
const browser = await launchBrowser();
const problems = {};

async function open(name, fakes = {}, storage = {}) {
  const device = DEVICES[name];
  const page = await browser.newPage(device);
  page.device = name;
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  for (const [glob, reply] of Object.entries(fakes)) await page.fake(glob, typeof reply === 'function' ? reply : () => reply);
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('musikapp.deviceName', 'Probe'); ${device.tablet ? "localStorage.setItem('musikapp.forceTablet', '1');" : ''} ${Object.entries(storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ')}` });
  await page.goto(stack.web);
  return page;
}

// Kontrast: Schriftfarbe gegen den nächsten deckenden Grund; durchscheinende Flächen werden übereinandergelegt
const CHECK = `(() => {
  const touch = ${'TOUCH'};
  const w = document.documentElement.clientWidth;
  const dialogs = [...document.querySelectorAll('dialog[open]')];
  const scope = dialogs.at(-1) || document.querySelector('.music, .page') || document.body;
  const out = { quer: document.documentElement.scrollWidth > w + 1, ueber: [], klein: [], blass: [] };
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const label = (el) => el.tagName.toLowerCase() + '.' + String(el.className?.baseVal ?? el.className).split(' ')[0] + ' „' + (el.innerText || el.getAttribute('aria-label') || el.placeholder || '').trim().slice(0, 30).replace(/\\n/g, ' ') + '“';
  for (const el of scope.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (cs.visibility === 'hidden' || !r.width || !r.height || el.closest('.sr-only, [aria-hidden=true], .bottom-nav')) continue;
    let p = el.parentElement, inside = false;
    while (p && p !== scope.parentElement) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1 && p !== scope) { inside = true; break; } p = p.parentElement; }
    if (!inside && (r.right > w + 1 || r.left < -1)) out.ueber.push(label(el) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    if (touch && el.matches('button, a[href], input:not([type=hidden]), select, textarea') && !el.closest('.stat-head, .stats-head')) {
      const row = el.closest('label');
      const box = row ? row.getBoundingClientRect() : r;
      const after = getComputedStyle(el, '::after');
      const grow = after.content !== 'none' && after.position === 'absolute' ? [parseFloat(after.width) || 0, parseFloat(after.height) || 0] : [0, 0];
      if (Math.max(box.height, r.height, grow[1]) < 43.5 || Math.max(box.width, r.width, grow[0]) < 43.5) out.klein.push(label(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !el.disabled && !el.closest(':disabled')) {
      const layers = [];
      let q = el, image = false;
      while (q) { const s = getComputedStyle(q); if (s.backgroundImage !== 'none') image = true; const c = rgba(s.backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] === 1) break; q = q.parentElement; }
      if (image) continue;
      let bg = [0, 0, 0, 1];
      for (const c of layers.reverse()) bg = over(c, bg);
      const fg = over(rgba(cs.color), bg);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      const ratio = (a + 0.05) / (b + 0.05);
      const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.6 && Number(cs.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) out.blass.push(label(el) + ' ' + ratio.toFixed(2));
    }
  }
  for (const key of ['ueber', 'klein', 'blass']) out[key] = [...new Set(out[key])].slice(0, 12);
  return out;
})()`;

async function shot(page, name) {
  await sleep(450);
  const file = `${page.device}-${name}`;
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot(`${SHOTS}/${file}.png`);
  }
  const found = await page.eval(CHECK.replace('TOUCH', String(page.device !== 'pc')));
  if (found.quer || found.ueber.length || found.klein.length || found.blass.length) problems[file] = found;
  if (page.errors.length) console.error(file, 'Fehler im Browser:', page.errors.splice(0));
}

const byText = (text, scope = 'body') => `js:[...document.querySelectorAll('${scope} button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;
async function fill(page, selector, text) {
  await page.click(selector);
  await page.eval('document.activeElement.select?.()');
  await page.type(text);
}
const ready = (page) => page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 40000);
const key = (page, init) => page.eval(`void document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...${JSON.stringify(init)} }))`);
const settings = async (page) => {
  await key(page, { key: ',', ctrlKey: true });
  await page.waitFor(`!!document.querySelector('dialog.settings')`);
  await sleep(500);
};

const PAGES = {
  async anmeldung(device) {
    const out = { connected: false, userName: null, server: '' };
    const page = await open(device, { '*/api/music/status*': out, '*/api/music/discover*': { servers: [] } });
    await page.waitFor(`!!document.querySelector('.connect')`);
    await shot(page, 'anmeldung-leer');
    const login = async (server, user, password, name) => {
      await fill(page, '.connect input[inputmode=url]', server);
      await fill(page, '.connect input[autocomplete=username]', user);
      await fill(page, '.connect input[autocomplete=current-password]', password);
      await page.click('.connect .primary');
      if (!name.endsWith('laeuft')) await page.waitFor(`!!document.querySelector('.connect [role=alert]')`, name, 20000);
      else await sleep(400);
      await shot(page, name);
    };
    await login('http://', 'Alice', 'x', 'anmeldung-adresse-ungueltig');
    await login('http://127.0.0.1:9', 'Alice', 'x', 'anmeldung-server-aus');
    await login('http://jellyfin-gibt-es-nicht.invalid:8096', 'Alice', 'x', 'anmeldung-adresse-unbekannt');
    await login(stack.web, 'Alice', 'x', 'anmeldung-kein-jellyfin');
    await login(stack.fake.url, 'Oma', 'falsch', 'anmeldung-passwort-falsch');
    await page.fake('*/api/music/connect*', () => never);
    await login(stack.fake.url, 'Alice', 'x', 'anmeldung-laeuft');
    await page.close();
    const near = await open(device, { '*/api/music/status*': out, '*/api/music/discover*': { servers: [{ name: 'Wohnzimmer', address: 'http://192.168.1.50:8096' }, { name: `Jellyfin von ${NAME}`, address: 'http://192.168.1.51:8096' }] } });
    await near.waitFor(`!!document.querySelector('.connect-found')`);
    await shot(near, 'anmeldung-gefunden');
    await near.close();
    const down = await open(device, { '*/api/music/status*': raw(500, 'Die App antwortet nicht.') });
    await sleep(1500);
    await shot(down, 'anmeldung-app-fehler');
    await down.close();
  },
  async einstellungen(device) {
    if (device === 'pc') return;
    const page = await open(device, { '*/api/requests/status*': { configured: true, shared: true, ready: false, error: 'Lidarr antwortet nicht.' } });
    await ready(page);
    await settings(page);
    await shot(page, 'einstellungen-1');
    const nav = device === 'handy' ? '.set-jump button' : '.set-nav button';
    const names = await page.eval(`[...document.querySelectorAll('${nav}')].map((b) => b.innerText.split('\\n')[0].trim())`);
    for (let at = 1; at < names.length; at += 1) {
      await page.click(`js:document.querySelectorAll('${nav}')[${at}]`);
      await shot(page, `einstellungen-${at + 1}`);
    }
    await page.click(`js:document.querySelectorAll('${nav}')[0]`);
    await sleep(300);
    await page.click(byText('Abmelden', 'dialog.settings'));
    await shot(page, 'einstellungen-abmelden');
    await page.close();
  },
  async import(device) {
    const page = await open(device, { '*/api/import/status*': { available: device === 'pc', clientId: '' }, '*/api/music/library*': { tracks: LIB } });
    await ready(page);
    const start = async () => {
      // Direkt nach dem Start kann das Fenster gerade erst laden (Deferred.jsx): dann noch einmal öffnen
      await page.waitFor(`(() => { if (document.querySelector('dialog.import .tabs button')?.textContent === 'Spotify-Link') return true; window.dispatchEvent(new Event('app:import-open')); return false; })()`, 'Import');
      await sleep(400);
    };
    await start();
    await shot(page, 'import-datei');
    await page.click(byText('Spotify-Link', 'dialog.import'));
    await shot(page, 'import-spotify');
    await page.click(byText('Text', 'dialog.import'));
    await shot(page, 'import-text');
    await fill(page, 'dialog.import textarea', '   ');
    await page.click('dialog.import form button:not(.ghost)');
    await sleep(500);
    await shot(page, 'import-nichts-gefunden');
    await fill(page, 'dialog.import textarea', `Kanye West - Stronger\nKanye West - Good Life\nAC/DC - Hells Bells\n${NAME} - ${LONG}\nAmy Winehouse - Rehab`);
    await page.click('dialog.import form button:not(.ghost)');
    await page.waitFor(`!!document.querySelector('.import-list')`);
    await shot(page, 'import-pruefen');
    await page.fake('*/api/music/playlists', () => raw(502, 'Jellyfin ist nicht erreichbar.'));
    await page.click('dialog.import form button:not(.ghost)');
    await sleep(900);
    await page.eval(`document.querySelector('dialog.import [role=alert]')?.scrollIntoView({ block: 'nearest' })`);
    await shot(page, 'import-anlegen-fehler');
    await page.unfake('*/api/music/library*');
    await page.fake('*/api/music/library*', () => never);
    await start();
    await page.click(byText('Text', 'dialog.import'));
    await fill(page, 'dialog.import textarea', 'Kanye West - Stronger');
    await page.click('dialog.import form button:not(.ghost)');
    await shot(page, 'import-laedt');
    await page.close();
  },
  async anfragen(device) {
    const run = async (fakes, name, term) => {
      const page = await open(device, { '*/api/requests/missing*': { albums: [] }, ...fakes }, { 'musikapp.tab': 'requests' });
      await page.waitFor(`!!document.querySelector('.music .pane:not([hidden]) :is(p, form)')`, name, 40000);
      if (term) {
        await sleep(600);
        await fill(page, 'input[type=search]', term);
        await sleep(900);
      }
      await sleep(400);
      await shot(page, name);
      return page;
    };
    const ok = { '*/api/requests/status*': { configured: true, shared: true, ready: true } };
    const leave = async (page) => page.close();
    const connect = await run({ '*/api/requests/status*': { configured: false, url: '' } }, 'anfragen-einrichten');
    await fill(connect, '.connect input[inputmode=url]', 'http://127.0.0.1:9');
    await fill(connect, '.connect input[autocomplete=off]', 'a'.repeat(32));
    await connect.click('.connect .primary');
    await sleep(900);
    await shot(connect, 'anfragen-einrichten-fehler');
    await leave(connect);
    await leave(await run({ '*/api/requests/status*': never }, 'anfragen-laedt'));
    await leave(await run({ '*/api/requests/status*': { configured: true, shared: false, ready: false, error: 'Lidarr antwortet nicht.' } }, 'anfragen-lidarr-aus'));
    await leave(await run({ ...ok, '*/api/requests/queue*': { items: [] } }, 'anfragen-leer'));
    await leave(await run({ ...ok, '*/api/requests/queue*': QUEUE }, 'anfragen-schlange'));
    await leave(await run({ ...ok, '*/api/requests/queue*': raw(502, 'Lidarr antwortet nicht.') }, 'anfragen-schlange-fehler'));
    const queue = { '*/api/requests/queue*': { items: [] } };
    await leave(await run({ ...ok, ...queue, '*/api/requests/search*': never }, 'anfragen-sucht', 'kanye'));
    await leave(await run({ ...ok, ...queue, '*/api/requests/search*': raw(502, 'Lidarr antwortet nicht.') }, 'anfragen-suche-fehler', 'kanye'));
    await leave(await run({ ...ok, ...queue, '*/api/requests/search*': { artists: [], albums: [] } }, 'anfragen-nichts', 'kanye'));
    const hits = await run({ ...ok, ...queue, '*/api/requests/search*': FOUND, '*/api/requests/album*': raw(502, 'Lidarr antwortet nicht.') }, 'anfragen-treffer', 'kanye');
    await hits.click(byText('Alle Alben anfragen', '.music'));
    await hits.click(byText('Anfragen', '.request-list'));
    await sleep(700);
    await shot(hits, 'anfragen-treffer-fehler');
    await leave(hits);
  },
  async spotify(device) {
    if (device !== 'pc') return;
    const run = async (status, name) => {
      const page = await open(device, { '*/api/spotify/status*': status }, { 'musikapp.tab': 'spotify' });
      await sleep(2500);
      await shot(page, name);
      return page;
    };
    const page = await run({ available: true, connected: false, clientId: '' }, 'spotify-verbinden');
    await page.fake('*/api/spotify/login*', () => raw(400, 'Die Client-ID besteht aus 32 Zeichen (Ziffern und a–f).'));
    await fill(page, '.connect input', 'abc');
    await page.click('.connect .primary');
    await sleep(700);
    await shot(page, 'spotify-verbinden-fehler');
    await page.close();
    await (await run({ available: false, connected: false }, 'spotify-nicht-da')).close();
    await (await run(never, 'spotify-laedt')).close();
  },
  async lastfm(device) {
    const run = async (fakes, name) => {
      const page = await open(device, { '*/api/requests/status*': { configured: true, shared: true, ready: true }, ...fakes });
      await ready(page);
      await sleep(1200);
      const there = await page.eval(`(() => { const el = document.querySelector('.foryou') || [...document.querySelectorAll('.stat-block, .widget-note')].find((e) => /Last\\.fm|Empfehlungen/.test(e.textContent)); el?.scrollIntoView({ block: 'start' }); return Boolean(el); })()`);
      if (there) await shot(page, name);
      return page;
    };
    const page = await run({ '*/api/lastfm/status*': { connected: false } }, 'lastfm-aus');
    if (device === 'pc') {
      await page.click(byText('Last.fm verbinden', '.music'));
      await shot(page, 'lastfm-verbinden');
    }
    await page.close();
    const on = { '*/api/lastfm/status*': { connected: true, username: 'alice' } };
    const full = await run({ ...on, '*/api/lastfm/recommendations*': FM }, 'lastfm-gefuellt');
    if (device === 'pc') {
      await full.eval(`document.querySelector('.request-list.no-art')?.scrollIntoView({ block: 'center' })`);
      await shot(full, 'lastfm-gefuellt-unten');
    }
    await full.close();
    await (await run({ ...on, '*/api/lastfm/recommendations*': raw(502, 'Last.fm antwortet nicht.') }, 'lastfm-fehler')).close();
  },
  async vergleich(device) {
    const run = async (reply, name) => {
      const page = await open(device, { '*/api/music/friends?*': reply }, { 'musikapp.tab': 'stats' });
      await page.waitFor(`!!(${byText('Gruppe', '.music').slice(3)} || ${byText('Freunde', '.music').slice(3)} || ${byText('Wir', '.music').slice(3)})`, name, 40000);
      await page.click(`js:${byText('Gruppe', '.music').slice(3)} || ${byText('Freunde', '.music').slice(3)} || ${byText('Wir', '.music').slice(3)}`);
      await sleep(900);
      await page.eval(`(document.querySelector('.friend-feed, .rank')?.closest('.stat-block') || document.querySelector('.pane:not([hidden]) .widget-note'))?.scrollIntoView({ block: 'start' })`);
      await shot(page, name);
      return page;
    };
    const full = await run(COMPARE(stack.users.bob.id, stack.users.carol.id), 'vergleich-gefuellt');
    await full.eval(`document.querySelector('.tastes')?.scrollIntoView({ block: 'start' })`);
    await shot(full, 'vergleich-geschmack');
    await full.eval(`document.querySelector('.stats-sources')?.scrollIntoView({ block: 'end' })`);
    await shot(full, 'vergleich-unten');
    await full.close();
    await (await run(FRIENDS([person('aaaaaaaa11111111aaaaaaaa11111111', 'Alice', { me: true })]), 'vergleich-allein')).close();
    await (await run(raw(502, 'Jellyfin ist nicht erreichbar.'), 'vergleich-fehler')).close();
  },
  async menue(device) {
    if (device !== 'handy') return;
    const page = await open(device);
    await ready(page);
    await page.click('.profile-btn');
    await sleep(1200);
    await shot(page, 'menue');
    await page.close();
    const alone = await open(device, { '*/api/music/social/*': raw(503, 'social_unavailable'), '*/api/music/status*': { connected: true, userName: NAME, server: 'x' } });
    await ready(alone);
    await alone.click('.profile-btn');
    await sleep(1200);
    await shot(alone, 'menue-ohne-dienst');
    await alone.close();
  },
  async kuerzel(device) {
    if (device === 'handy') return;
    const page = await open(device);
    await ready(page);
    await page.eval(`void window.dispatchEvent(new CustomEvent('app:command', { detail: { name: 'shortcuts' } }))`);
    await page.waitFor(`!!document.querySelector('.shortcuts')`);
    await shot(page, 'kuerzel');
    await page.eval(`(() => { const d = document.querySelector('dialog[open]'); d.scrollTop = d.scrollHeight; for (const e of d.querySelectorAll('*')) e.scrollTop = e.scrollHeight; })()`);
    await shot(page, 'kuerzel-unten');
    await page.close();
  },
};

// Die Anmeldung meldet das Konto des Teststands ab: zuletzt
const order = Object.keys(PAGES).sort((a, b) => (a === 'anmeldung') - (b === 'anmeldung'));
try {
  for (const name of order.filter(wanted)) {
    for (const device of Object.keys(DEVICES).filter((id) => !process.env.GERAET || process.env.GERAET.split(',').includes(id))) {
      await PAGES[name](device).catch((err) => {
        console.error(`${device} ${name}: ${err.message}`);
        process.exitCode = 1;
      });
    }
  }
  console.log(JSON.stringify(problems, null, 1));
} finally {
  await browser.close();
  await stack.stop();
}
process.exit();
