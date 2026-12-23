// Prüfliste am echten Gerät (Status-Notiz, „für 0.9.68“): alles, was sich ohne echtes Gerät nachstellen lässt, als
// Oberflächentest. Läuft gegen den Wegwerf-Teststand (checklistStack.mjs: nachgebautes Jellyfin, Dienst, App-Server,
// Vite) mit kopflosem Chromium. Nie das echte Konto, nie der echte Server.
//
// Aufruf: npm run test:ui   (braucht Chromium; fehlt es, werden die Tests übersprungen)
// Dauer: gut eine Minute. Die Tests bauen aufeinander auf (ein PC und später ein Handy und ein Tablet als Geräte).
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';
import { audio, closeAll, closePage as closeOn, HOME, mixesChecked, openAlbum as albumOn, openBig, PAUSED, PLAYING, settledHome, sleep, startAll, text, UI } from './helpers.mjs';

let stack;
let browser;
let stopAll;
let pc;
const closePage = (page) => closeOn(page, stack);
const openAlbum = (page, name) => albumOn(page, stack.web, name);

// Neues Gerät (eigener Browser-Kontext) mit festem Namen für MX Connect
async function device(name, options) {
  const page = await browser.newPage(options);
  await page.goto(stack.web);
  await page.run((n) => localStorage.setItem('musikapp.deviceName', n), name);
  await page.reload();
  await page.waitFor(HOME, `${name}: Startseite`, 30000);
  return page;
}

// Den Titel auch in noch nicht gezeichneten Zeilen finden.
const trackRow = (title) => `[...document.querySelectorAll('.track')].find((e) => e.querySelector('.track-title strong')?.textContent.trim() === ${JSON.stringify(title)})`;
// Zur Startseite und einen Titel aus „Am häufigsten gehört“ abspielen (Doppelklick wie am PC)
async function playFromHome(page, title, web = stack.web) {
  await page.goto(web);
  await mixesChecked(page);
  await page.dblclick(`js:${trackRow(title)}`);
  await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.3)`, `${title} spielt`);
}

// Farbe als [r, g, b]; color(srgb …) und rgb(…)
const rgb = (value) => {
  const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(value);
  if (srgb) return srgb.slice(1, 4).map((v) => Math.round(Number(v) * 255));
  return (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
};
const luminance = ([r, g, b]) => {
  const ch = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

before(async () => {
  if (UI.skip) return;
  ({ stack, browser, stop: stopAll } = await startAll());
  pc = await device('PC');
});

after(async () => {
  await stopAll?.();
});

test('Suche „kanye“: eigene Titel unter Titel, Chip „Alben“ da', UI, async () => {
  await pc.goto(stack.web);
  await pc.click('input[aria-label="Musik durchsuchen"]');
  await pc.type('kanye');
  await pc.waitFor(`[...document.querySelectorAll('h2')].some((h) => h.innerText === 'Titel')`, 'Abschnitt Titel');
  const result = await pc.run(() => {
    const songs = [...document.querySelectorAll('h2')].find((h) => h.innerText === 'Titel');
    const section = songs.closest('section') || songs.parentElement;
    return {
      songs: [...section.querySelectorAll('.track')].map((t) => t.innerText),
      chips: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()),
      top: document.querySelector('main')?.innerText.split('Top-Ergebnis')[1]?.slice(0, 40),
    };
  });
  // Jellyfin findet mit „kanye“ nur den Gasttitel; die eigenen Titel von Kanye West müssen trotzdem unter Titel stehen
  assert.ok(result.songs.some((s) => s.includes('Stronger')), `Titel: ${result.songs.join(' | ')}`);
  assert.ok(result.songs.some((s) => s.includes('Good Life')), `Titel: ${result.songs.join(' | ')}`);
  assert.ok(result.chips.includes('Alben'), `Chips: ${result.chips.slice(0, 12).join(', ')}`);
  assert.match(result.top, /Kanye West/);
});

test('PC: Leertaste pausiert auch nach Klick auf einen Knopf, im Suchfeld tippt sie ein Leerzeichen', UI, async () => {
  await playFromHome(pc, 'Stronger');
  // Fokus auf einen Knopf, der nichts mit der Wiedergabe zu tun hat
  await pc.click('js:[...document.querySelectorAll("button")].find((e) => e.innerText.trim() === "Alben")');
  const pressedBefore = await pc.run(() => document.activeElement?.getAttribute('aria-pressed'));
  await pc.press('Space');
  await pc.waitFor(PAUSED, 'Pause nach Leertaste');
  // Der Knopf darf nicht zusätzlich ausgelöst worden sein
  assert.equal(await pc.run(() => document.activeElement?.getAttribute('aria-pressed')), pressedBefore);
  await pc.press('Space');
  await pc.waitFor(PLAYING, 'weiter nach zweiter Leertaste');

  await pc.click('input[aria-label="Musik durchsuchen"]');
  await pc.press('Space');
  await sleep(500);
  assert.equal(await pc.run(() => document.querySelector('input[aria-label="Musik durchsuchen"]').value), ' ');
  assert.equal((await audio(pc)).paused, false, 'Leertaste im Suchfeld darf nicht pausieren');
});

test('Künstler nicht doppelt, jeder Name öffnet die richtige Seite', UI, async () => {
  await pc.goto(stack.web);
  const row = trackRow('Tag am Meer');
  await pc.waitFor(`${row}?.innerText && document.body.innerText.includes('AC/DC')`, 'Startseite mit „Tag am Meer“ und „AC/DC“');
  const line = await pc.eval(`${row}?.innerText`);
  // Jellyfin liefert „Bonez MC/DJ MAC/CrashDummy“, „DJ MAC“, „CrashDummy“: Angezeigt wird jeder Name genau einmal
  assert.match(line, /Bonez MC, DJ MAC, CrashDummy/);
  assert.doesNotMatch(line, /\//);
  // AC/DC bleibt ganz
  assert.ok(await pc.run(() => document.body.innerText.includes('AC/DC')));

  for (const name of ['Bonez MC', 'DJ MAC', 'CrashDummy']) {
    await playFromHome(pc, 'Tag am Meer');
    await pc.click(`button[aria-label="Künstler öffnen: ${name}"]`);
    await pc.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === ${JSON.stringify(name)})`, `Künstlerseite ${name}`);
  }
});

test('Warteschlange rechts beginnt mit „Läuft gerade“, auch mitten in einem langen Album', UI, async () => {
  await openAlbum(pc, 'Lange Nacht');
  // Auf die Nummer: Name und Künstler sind Links, und in der schmalen Mitte liegt der Name auch in der Zeilenmitte
  await pc.dblclick(`js:${trackRow('Nachtlied 20')}?.querySelector('.track-no')`);
  await pc.waitFor(`${PLAYING} && document.querySelector('footer.player')?.innerText.includes('Nachtlied 20')`, 'Nachtlied 20 spielt');
  await pc.click('footer.player button[aria-label="Warteschlange"]');
  await pc.waitFor(`[...document.querySelectorAll('h3')].some((h) => h.innerText === 'Läuft gerade')`, 'Warteschlange offen');
  // Die Spalte könnte noch zum laufenden Titel scrollen: ihr Zeit dafür lassen
  await sleep(800);
  const state = await pc.run(() => {
    const head = [...document.querySelectorAll('h3')].find((h) => h.innerText === 'Läuft gerade');
    let box = head.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    const panel = box || head.closest('aside');
    const top = panel.getBoundingClientRect().top;
    return { scrollTop: box ? box.scrollTop : 0, headTop: head.getBoundingClientRect().top - top, first: panel.innerText.split('\n').filter(Boolean)[0], current: head.parentElement.innerText };
  });
  assert.equal(state.scrollTop, 0, 'Die Spalte darf nicht zum laufenden Titel weggescrollt sein');
  assert.ok(state.headTop >= 0, `„Läuft gerade“ liegt oberhalb des sichtbaren Bereichs (${state.headTop})`);
  assert.match(state.current, /Nachtlied 20/);
});

test('PC, rechte Spalte: Künstlerkarte mit Bild, Name und drei Zeilen; Spalte scrollt bis „Als Nächstes“ (Fenster nicht maximiert)', UI, async () => {
  for (const [width, height] of [[1440, 900], [1280, 700]]) {
    await pc.resize(width, height);
    await playFromHome(pc, 'Stronger');
    const lit = await pc.run(() => document.querySelector('footer.player button[aria-label="Läuft gerade"]')?.classList.contains('lit'));
    if (!lit) await pc.click('footer.player button[aria-label="Läuft gerade"]');
    await pc.waitFor('!!document.querySelector(".now-panel-artist img")', 'Künstlerkarte');
    await pc.waitFor('document.querySelector(".now-panel-artist img").naturalWidth > 0', 'Künstlerbild geladen');
    const card = await pc.run(() => {
      const c = document.querySelector('.now-panel-artist');
      const about = c.querySelector('.now-panel-about');
      const lh = parseFloat(getComputedStyle(about).lineHeight);
      return { name: c.querySelector('strong')?.innerText, lines: Math.round(about.getBoundingClientRect().height / lh), clipped: about.scrollHeight > about.clientHeight + 1 };
    });
    assert.equal(card.name, 'Kanye West');
    assert.equal(card.lines, 3, `${width}×${height}: Text hat ${card.lines} Zeilen`);
    assert.ok(card.clipped, 'Langer Text wird nach drei Zeilen gekürzt');
    const scroll = await pc.run(() => {
      const body = document.querySelector('.now-panel-body');
      body.scrollTop = body.scrollHeight;
      const next = [...body.querySelectorAll('*')].find((e) => /^Als Nächstes/.test(e.innerText || '') && e.children.length < 4);
      const b = body.getBoundingClientRect();
      const n = next?.getBoundingClientRect();
      return { scrolls: body.scrollHeight > body.clientHeight, overflow: getComputedStyle(body).overflowY, visible: Boolean(n && n.top >= b.top - 1 && n.bottom <= b.bottom + 1) };
    });
    if (scroll.scrolls) assert.match(scroll.overflow, /auto|scroll/);
    assert.ok(scroll.visible, `${width}×${height}: „Als Nächstes“ nicht erreichbar ${JSON.stringify(scroll)}`);
  }
  await pc.resize(1440, 900);
});

test('Coverfarben: Schwarz-Weiß-Cover gibt grauen Kopf, helles Cover bleibt mit weißer Schrift lesbar', UI, async () => {
  const head = () => pc.run(() => {
    const h = document.querySelector('header.album-head');
    const tint = h?.style.getPropertyValue('--dd-tint');
    const title = h?.querySelector('h1');
    return { tint, title: title && getComputedStyle(title).color };
  });
  await openAlbum(pc, 'Grau in Grau');
  await pc.waitFor(`!!document.querySelector('header.album-head')?.style.getPropertyValue('--dd-tint')`, 'Farbe gemessen');
  const grey = await head();
  const [, saturation] = grey.tint.match(/[\d.]+/g).map(Number);
  assert.ok(saturation <= 6, `Schwarz-Weiß-Cover wurde bunt: ${grey.tint}`);

  await openAlbum(pc, 'Graduation');
  await pc.waitFor(`!!document.querySelector('header.album-head')?.style.getPropertyValue('--dd-tint')`, 'Farbe gemessen');
  const light = await head();
  // Fläche als Farbe auswerten lassen (hsl → rgb) und gegen die Titelfarbe rechnen
  const surface = await pc.run((tint) => {
    const probe = document.createElement('div');
    probe.style.color = tint;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, light.tint);
  const ratio = contrast(rgb(surface), rgb(light.title));
  assert.ok(ratio >= 4.5, `Titel auf hellem Cover: Kontrast ${ratio.toFixed(2)} (${light.tint} / ${light.title})`);
});

// Last.fm ist im Teststand nicht verbunden (kein Zugriff nach draußen): Der Browser bekommt nachgebaute Antworten
// des App-Servers. Ein Künstler, den nur Last.fm kennt, zeigt, ob Last.fm mitzählt.
async function fakeLastfm(page) {
  await page.fake('*/api/lastfm/status*', () => ({ connected: true, username: 'testfm', suggestedUser: '' }));
  await page.fake('*/api/lastfm/overview*', () => ({
    period: '30d', totals: {}, username: 'testfm', scrobbles: 5000, plays: 900, since: 0, artistCount: 1, trackCount: 1,
    artists: [{ name: 'Nur Bei Lastfm', plays: 777 }],
    albums: [{ name: 'Lastfm Album', artist: 'Nur Bei Lastfm', plays: 500, image: '' }],
    tracks: [{ name: 'Lastfm Song', artist: 'Nur Bei Lastfm', plays: 300 }],
    recent: [],
  }));
  await page.fake('*/api/lastfm/weeks*', () => ({ weeks: [] }));
}
// Zeitraum wählen: Seit 21.12.2026 ein Menü im Kopf („Jahr ⌄“) statt einer Reihe Chips
async function pickRange(page, label) {
  await page.click('.stats .stat-range');
  const item = `js:[...document.querySelectorAll("button.view-choice")].find((b) => b.innerText.trim() === ${JSON.stringify(label)})`;
  await page.click(item);
}
async function openStats(page) {
  await page.goto(stack.web);
  await page.click('button[aria-label="Konto und Menü"]');
  await page.click('js:[...document.querySelectorAll("[role=menuitem], [role=menu] button")].find((e) => e.innerText.trim() === "Statistik")');
  await page.waitFor('!!document.querySelector(".stat-fm-row input")', 'Statistik mit Last.fm-Schalter', 30000);
}

test('Abspielknopf: hält an und spielt an derselben Stelle weiter; die Bibliothek zeigt, woraus gehört wird', UI, async () => {
  const page = await browser.newPage();
  await page.goto(stack.web);
  // Zwei Playlists heißen gleich; dazu das Album, aus dem der erste Titel stammt
  await page.run((ids) => {
    localStorage.setItem('musikapp.library', JSON.stringify([{ type: 'playlist', id: ids.rap, addedAt: 3 }, { type: 'playlist', id: ids.rap2, addedAt: 2 }, { type: 'album', id: ids.graduation, addedAt: 1 }]));
    localStorage.setItem('musikapp.library.seeded', '1');
  }, IDS);
  await page.reload();
  const row = (name, n = 0) => `js:[...document.querySelectorAll('.side-lib .lib-row')].filter((e) => e.querySelector('strong').textContent.trim() === '${name}')[${n}]?.querySelector('.card')`;
  const button = '.actions > .primary';
  const label = () => page.run((s) => document.querySelector(s).getAttribute('aria-label'), button);
  const live = () => page.run(() => [...document.querySelectorAll('.side-lib .lib-row')].map((e) => (e.querySelector('.lib-live') ? (e.querySelector('.eq.still') ? 'steht' : 'läuft') : '-')).join(' '));
  const openRow = async (name, n, what) => {
    await page.click(row(name, n));
    await page.waitFor(`${row(name, n).slice(3)}?.closest('.lib-row').classList.contains('on') && document.querySelector('.dd-head h1')?.innerText === '${name}' && !!document.querySelector('${button}') && document.querySelectorAll('main .track').length > 0`, what);
  };
  await openRow('RAP', 0, 'erste Playlist');
  assert.equal(await label(), 'Abspielen');
  await page.click(button);
  await page.waitFor(`document.querySelector('${button}').getAttribute('aria-label') === 'Pause'`, 'Knopf zeigt Pause');
  await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 1)`, 'spielt');
  assert.equal(await live(), '- läuft - -');
  const color = await page.run(() => getComputedStyle(document.querySelector('.side-lib .lib-live')).color);
  assert.deepEqual(rgb(color), [30, 215, 96], `Name nicht grün: ${color}`);

  await openRow('RAP', 1, 'Playlist gleichen Namens');
  assert.equal(await label(), 'Abspielen');
  await openRow('Graduation', 0, 'Album des laufenden Titels');
  assert.equal(await label(), 'Abspielen');

  await openRow('RAP', 0, 'wieder die erste Playlist');
  await page.click(button);
  await page.waitFor(PAUSED, 'angehalten');
  const at = (await audio(page)).time;
  await page.waitFor(`document.querySelector('${button}').getAttribute('aria-label') === 'Abspielen'`, 'Knopf zeigt Abspielen');
  assert.equal(await live(), '- steht - -');
  await page.click(button);
  await page.waitFor(PLAYING, 'spielt weiter');
  assert.ok(Math.abs((await audio(page)).time - at) < 2, 'beginnt von vorn statt weiterzuspielen');
  await page.click(button);
  await page.waitFor(`document.querySelector('${button}').getAttribute('aria-label') === 'Abspielen'`, 'wieder angehalten');

  // Die Mitte des Dreiecks liegt zwischen Kasten und Schwerpunkt: beide gleich weit vom Kreismittelpunkt
  const off = await page.run((s) => {
    const b = document.querySelector(s).getBoundingClientRect();
    const p = document.querySelector(`${s} path`).getBoundingClientRect();
    const middle = p.x + p.width / 2 - (b.x + b.width / 2);
    return { box: middle / p.width, y: p.y + p.height / 2 - (b.y + b.height / 2) };
  }, button);
  assert.ok(off.box > 0.05 && off.box < 0.12 && Math.abs(off.y) < 0.6, `Symbol nicht mittig: ${JSON.stringify(off)}`);
  await closePage(page);
});

test('Statistik: Schalter „Last.fm“ wechselt die Ranglisten und bleibt nach Neustart; Kacheln gleich hoch, Minuten in einer Zeile', UI, async () => {
  const page = await browser.newPage();
  await fakeLastfm(page);
  await openStats(page);
  const chip = () => page.run(() => String(document.querySelector('.stat-fm-row input').checked));
  const lastfmShown = () => page.run(() => document.querySelector('main').innerText.includes('Nur Bei Lastfm'));
  assert.equal(await chip(), 'true');
  await page.waitFor(`!!document.querySelector('.sx-hero') && document.querySelector('main').innerText.includes('Nur Bei Lastfm')`, 'Künstler, den nur Last.fm kennt');
  await page.still('.stat-tiles .stat-tile');

  const tiles = await page.run(() => {
    // Je Reihe (.stat-tiles) alle Kacheln gleich hoch; die Minuten (.stat-big) in einer Zeile
    const rows = [...document.querySelectorAll('.stat-tiles')].map((row) => [...row.querySelectorAll('.stat-tile')].map((t) => Math.round(t.getBoundingClientRect().height)));
    const big = document.querySelector('.stat-tile .stat-big');
    return { rows, minutesLines: big ? Math.round(big.getBoundingClientRect().height / parseFloat(getComputedStyle(big).lineHeight)) : null };
  });
  assert.ok(tiles.rows.length > 0, 'keine Kacheln');
  for (const row of tiles.rows) assert.ok(row.every((h) => Math.abs(h - row[0]) <= 1), `Kacheln ungleich hoch: ${row.join(', ')}`);
  // Die Minuten-Kachel fiel am 5.12. weg (Minuten stehen im Kopfsatz, f97f1cc); gibt es sie wieder, gilt die Prüfung
  if (tiles.minutesLines !== null) assert.equal(tiles.minutesLines, 1, 'Minuten brechen um');

  const answered = `!!document.querySelector('.sx-hero, .stats-empty')`;
  await page.click('.stat-fm-row input');
  await page.waitFor(`document.querySelector('.stat-fm-row input').checked === false`, 'Schalter aus');
  await page.waitFor(`${answered} && !document.querySelector('main').innerText.includes('Nur Bei Lastfm')`, 'Ranglisten ohne Last.fm');

  // „Neustart“: Seite neu laden, die Wahl bleibt
  await openStats(page);
  assert.equal(await chip(), 'false');
  // Ohne Last.fm zählt nur Jellyfin: Hat es in dieser Woche nichts gezählt, steht statt der Zahlen ein Satz da
  await page.waitFor(answered, 'Statistik ohne Last.fm geladen');
  // Wie bisher auch verspätet geladene Last.fm-Daten prüfen.
  await sleep(1500);
  assert.equal(await lastfmShown(), false);
  await page.click('.stat-fm-row input');
  await page.waitFor(`document.querySelector('main').innerText.includes('Nur Bei Lastfm')`, 'wieder mit Last.fm');
  await openStats(page);
  assert.equal(await chip(), 'true');
  await closePage(page);
});

test('Statistik: die Woche geht von Montag bis Sonntag', UI, async () => {
  const page = await browser.newPage();
  await fakeLastfm(page);
  await page.fake('*/api/music/stats*', () => ({ range: '7', days: 7, plays: 3, seconds: 720, tracks: 2, activeDays: 1, since: null, perDay: [], heat: [], topTracks: [], topArtists: [{ id: IDS.kanye, name: 'Kanye West', plays: 3, seconds: 720, hasImage: false }], topAlbums: [] }));
  await openStats(page);
  await pickRange(page, 'Woche');
  await page.waitFor(`document.querySelector('.stat-lead')?.innerText.includes('diese Woche') && document.querySelectorAll('.bars button').length === 7`, 'sieben Tage');
  const days = await page.run(() => [...document.querySelectorAll('.bars button')].map((b) => b.getAttribute('aria-label').slice(0, 2)));
  assert.deepEqual(days, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
  if (process.env.SHOTS) await page.screenshot(`${process.env.SHOTS}/woche.png`);
  await closePage(page);
});

test('Statistik am Tablet hochkant: große Zahl und Karten passen in die schmale Spalte; Fehler und lange Wartezeit zeigen „Erneut versuchen“', UI, async () => {
  // Tablet hochkant (820 px) mit Bibliothek links: die Spalte der Statistik ist nur gut 500 px breit. Mit den Regeln nach
  // Bildschirmbreite lief „180.000 Minuten“ über den Rand, und drei Karten standen gequetscht in einer Reihe.
  const page = await browser.newPage({ width: 820, height: 1180, mobile: true });
  await page.goto(stack.web);
  await page.run(() => localStorage.setItem('musikapp.forceTablet', '1'));
  await fakeLastfm(page);
  const item = (id, name) => ({ Id: id, Name: name, Artists: ['Kanye West'], AlbumArtist: 'Kanye West', AlbumId: IDS.graduation, Album: 'Graduation', AlbumPrimaryImageTag: 'x', RunTimeTicks: 2400000000, ArtistItems: [{ Id: IDS.kanye, Name: 'Kanye West' }], AlbumArtists: [{ Id: IDS.kanye, Name: 'Kanye West' }], ImageTags: {} });
  const stats = (range) => ({ range, days: 7, plays: 5000, seconds: 3600 * 3000, tracks: 40, activeDays: 7, since: null, perDay: [], heat: [], topTracks: [{ item: item(IDS.stronger, 'Ein außergewöhnlich langer Titel mit sehr vielen Zusätzen'), plays: 90 }], topArtists: [{ id: IDS.kanye, name: 'Kanye West', plays: 300, seconds: 9000, hasImage: false }], topAlbums: [{ id: IDS.graduation, name: 'Graduation', artist: 'Kanye West', hasImage: true, plays: 200, seconds: 8000 }] });
  let mode = 'ok';
  await page.fake('*/api/music/stats*', (url) => (mode === 'error' ? { raw: true, status: 502, body: { error: 'Jellyfin ist gerade nicht erreichbar.' } } : mode === 'hang' ? { raw: true, delay: null } : stats(new URL(url).searchParams.get('range'))));
  try {
    await openStats(page);
    await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Kopf der Statistik');
    await page.still('.stats-head, .stat-lead strong, .stat-tiles .stat-tile');
    const fit = await page.run(() => {
      const width = document.documentElement.clientWidth;
      const hero = document.querySelector('.stat-lead strong').getBoundingClientRect();
      const tiles = [...document.querySelectorAll('.stat-tiles .stat-tile')].map((t) => Math.round(t.getBoundingClientRect().width));
      return { width, heroRight: Math.round(hero.right), hscroll: document.documentElement.scrollWidth > width + 1, tiles };
    });
    assert.ok(fit.heroRight <= fit.width, `Zahl läuft über den Rand: ${JSON.stringify(fit)}`);
    assert.equal(fit.hscroll, false, 'waagerechte Scrollleiste');
    assert.ok(fit.tiles.every((w) => w > 350), `Karten zu schmal (nicht untereinander): ${fit.tiles.join(', ')}`);
    // Reiter und Zeitraum-Knopf vollständig im Bild
    const chips = await page.run(() => [...document.querySelectorAll('.stats-head .stat-tabs button, .stats-head .stat-range')].map((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; }));
    assert.ok(chips.length === 3 && chips.every(Boolean), 'Reiter oder Zeitraum liegt außerhalb des Bildes');

    // Fehler: Meldung mit Knopf, nach dem Neuversuch steht die Statistik da
    mode = 'error';
    await page.run(() => localStorage.removeItem('musikapp.statsLast'));
    await openStats(page);
    await page.waitFor(`document.querySelector('.stats .widget-note.failure')?.innerText.includes('Erneut versuchen')`, 'Fehlermeldung mit Neuversuch');
    mode = 'ok';
    await page.click('.stats .widget-note .link');
    await page.waitFor(`!!document.querySelector('.sx-hero')`, 'Statistik nach Neuversuch');

    // Hängender Server: erst „wird berechnet“, nach 8 s der Hinweis mit Neuversuch
    mode = 'hang';
    await page.run(() => localStorage.removeItem('musikapp.statsLast'));
    await openStats(page);
    await page.waitFor(`document.querySelector('.stats .widget-note')?.innerText.includes('Statistik wird berechnet')`, 'Hinweis „wird berechnet“', 5000);
    await page.waitFor(`document.querySelector('.stats .widget-note')?.innerText.includes('Das dauert länger als sonst')`, 'Hinweis bei langer Wartezeit', 15000);
    assert.ok(await page.run(() => Boolean(document.querySelector('.stats .widget-note .link'))));
  } finally {
    await closePage(page);
  }
});

test('Profil eines Freundes: „Zuletzt gehört“ mit „vor …“ (nicht in der Zukunft), „Diesen Monat“ gefüllt', UI, async () => {
  const zone = 'Europe/Berlin';
  // Playback Reporting speichert die Ortszeit des Servers ohne Zone, mit sieben Nachkommastellen
  const serverStamp = (minutesAgo) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(Date.now() - minutesAgo * 60000)).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}.1234567`;
  };
  const bob = stack.users.bob;
  stack.mock.state.recent[bob.id] = [[IDS.stronger, serverStamp(5)], [IDS.hellsBells, serverStamp(90)]];
  stack.mock.state.top[bob.id] = [[IDS.stronger, 12, 2880], [IDS.hellsBells, 4, 960]];
  await stack.befriend('alice', 'bob');
  assert.equal((await stack.service.put('bob', '/v1/me', { showRecent: true })).status, 200);

  const page = await browser.newPage();
  await page.timezone(zone);
  await page.goto(stack.web);
  await page.waitFor('!!document.querySelector(".card")', 'Startseite');
  // Wie ein Tipp auf Bob in der Freundesliste (showProfile in social.js)
  await page.eval(`import('/src/social.js').then((m) => m.showProfile(${JSON.stringify(bob.id)}))`);
  await page.waitFor(`!!document.querySelector('section[aria-label="Zuletzt gehört"]')`, 'Profil von Bob');
  await page.waitFor(`document.querySelector('section[aria-label="Top-Künstler diesen Monat"]')?.innerText.includes('Kanye West')`, 'Diesen Monat gefüllt');
  const recent = await text(page, 'section[aria-label="Zuletzt gehört"]');
  assert.match(recent, /Stronger[\s\S]*vor 5 Minuten/);
  assert.match(recent, /vor 2 Stunden/);
  assert.doesNotMatch(recent, /\bin \d/, 'Zeitangabe in der Zukunft');
  await closePage(page);
});

// ── Störungen und Downloads ──
// Diese Tests warten vor allem auf Fristen des Players (Hänger nach 15 und 20 s, neue Versuche nach 1, 3 und 8 s, Abgleich
// der Downloads nach 10 s). Sie laufen deshalb nebeneinander, jeder mit eigenem Teststand: Eine Störung trifft nur den
// Test, der sie auslöst, und kein Gerät sieht das andere.
const onOwnStack = (run) => async () => {
  const own = await startStack();
  try {
    await run(own);
  } finally {
    await own.stop();
  }
};

// Funkloch: Die Musik kommt nur tröpfchenweise (wie über Mobilfunk), dann reißt die Verbindung ab und Jellyfin ist für
// ein paar Sekunden nicht erreichbar
async function dropConnection(page, stack, seconds) {
  stack.fake.fault.audio = 'down';
  stack.fake.cutStreams();
  // Erst läuft der Puffer leer, dann erkennt der Player nach 20 s den Hänger (STALL_MS in playTrouble.js)
  await page.waitFor(`document.body.innerText.includes('Neuer Versuch')`, '„Neuer Versuch …“ erscheint', 60000);
  if (seconds) setTimeout(() => (stack.fake.fault.audio = null), seconds * 1000);
}

describe('Störungen und Downloads', { concurrency: os.availableParallelism() >= 8 ? 6 : 2 }, () => {
  test('Störung: nach kurzem Ausfall läuft die Musik an derselben Stelle weiter', UI, onOwnStack(async (stack) => {
    const page = await browser.newPage();
    stack.fake.fault.slow = 4;
    try {
      await playFromHome(page, 'Hells Bells', stack.web);
      await page.run(() => {
        window.__mxLog = [];
        const warn = console.warn;
        console.warn = (...args) => {
          window.__mxLog.push(`${(performance.now() / 1000).toFixed(1)} ${args.join(' ')}`);
          warn(...args);
        };
      });
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 3)`, '3 Sekunden gespielt', 20000);
      const before = (await audio(page)).time;
      await dropConnection(page, stack, 4);
      const stalled = (await audio(page)).time;
      // Weiter geht es von selbst, an der Stelle des Abrisses, nicht von vorn
      await page.waitFor(`${PLAYING} && !document.body.innerText.includes('Neuer Versuch')`, 'spielt wieder', 45000);
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > ${stalled + 1})`, 'läuft weiter', 15000);
      const after = await audio(page);
      assert.ok(after.time >= before && after.time < stalled + 20, `Stelle vorher ${before.toFixed(1)} s, Abriss ${stalled.toFixed(1)} s, danach ${after.time.toFixed(1)} s`);
      assert.match(decodeURIComponent(after.src), new RegExp(IDS.hellsBells), await page.run(() => window.__mxLog.join('\n')));
    } finally {
      stack.fake.fault.slow = false;
      stack.fake.fault.audio = null;
      await closeOn(page, stack);
    }
  }));

  // 14.12.: Der neue Versuch scheitert, und genau zur Nachfrage danach ist der Server wieder da. Vorher galt der heile Titel
  // als kaputt und wurde übersprungen (der Test darüber traf das nur unter Last)
  test('Störung: Server kommt genau zur Nachfrage zurück, der Titel läuft weiter statt übersprungen zu werden', UI, onOwnStack(async (stack) => {
    const page = await browser.newPage();
    stack.fake.fault.slow = 4;
    try {
      await playFromHome(page, 'Hells Bells', stack.web);
      await page.run(() => {
        window.__mxLog = [];
        const warn = console.warn;
        console.warn = (...args) => {
          window.__mxLog.push(args.join(' '));
          warn(...args);
        };
      });
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 3)`, '3 Sekunden gespielt', 20000);
      stack.fake.fault.audio = 'late';
      stack.fake.cutStreams();
      await page.waitFor(`document.body.innerText.includes('Neuer Versuch')`, '„Neuer Versuch …“ erscheint', 60000);
      const stalled = (await audio(page)).time;
      await page.waitFor(`window.__mxLog.some((line) => line.includes('unklarer Fehler') || line.includes('lässt sich nicht abspielen'))`, 'Nachfrage beantwortet', 30000);
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > ${stalled + 1})`, 'läuft weiter', 30000);
      const log = await page.run(() => window.__mxLog.join('\n'));
      assert.match(decodeURIComponent((await audio(page)).src), new RegExp(IDS.hellsBells), log);
      assert.doesNotMatch(log, /lässt sich nicht abspielen/);
    } finally {
      stack.fake.fault.slow = false;
      stack.fake.fault.audio = null;
      await closeOn(page, stack);
    }
  }));

  // 12.12. (PC eines Freundes): Der Stream verstummt mitten im Titel, die Verbindung bleibt offen, und auch neue Anfragen bekommen
  // erst einmal keine Antwort. Vorher stand der Ton minutenlang; jetzt lädt der Player nach LOAD_STUCK_MS an derselben
  // Stelle neu, unter frischer Adresse (am Zwischenspeicher von Chromium vorbei), und schreibt es ins Protokoll.
  test('Störung: verstummter Stream ohne Abriss läuft von selbst an derselben Stelle weiter', UI, onOwnStack(async (stack) => {
    const page = await browser.newPage();
    stack.fake.fault.slow = 4;
    try {
      await playFromHome(page, 'Hells Bells', stack.web);
      await page.run(() => {
        window.__mxLog = [];
        const warn = console.warn;
        console.warn = (...args) => {
          window.__mxLog.push(args.join(' '));
          warn(...args);
        };
      });
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 3)`, '3 Sekunden gespielt', 20000);
      stack.fake.fault.freeze = true;
      await page.waitFor(`window.__mxLog.some((line) => line.includes('Wartet seit 15 s auf Daten'))`, 'Wächter meldet den Hänger', 40000);
      const stalled = (await audio(page)).time;
      stack.fake.fault.freeze = false;
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > ${stalled + 1})`, 'läuft weiter', 60000);
      const after = await audio(page);
      const lines = await page.run(() => window.__mxLog.join('\n'));
      assert.ok(after.time < stalled + 20, `Abriss ${stalled.toFixed(1)} s, danach ${after.time.toFixed(1)} s`);
      assert.match(decodeURIComponent(after.src), new RegExp(`${IDS.hellsBells}.*fresh=`));
      assert.match(lines, /readyState [0-2], networkState \d, gepuffert bis [\d.]+ s, Quelle Server → neu laden/);
    } finally {
      stack.fake.fault.freeze = false;
      stack.fake.fault.slow = false;
      await closeOn(page, stack);
    }
  }));

  test('Störung: Pause während „Neuer Versuch …“ hält wirklich an', UI, onOwnStack(async (stack) => {
    const page = await browser.newPage();
    stack.fake.fault.slow = 4;
    try {
      await playFromHome(page, 'Back in Black', stack.web);
      await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 4)`, '4 Sekunden gespielt', 20000);
      await dropConnection(page, stack, 0);
      // Der Knopf zeigt während des Wartens „Pause“; ein Druck darauf muss den nächsten Versuch abbestellen
      const state = () => page.run(() => `Knopf ${document.querySelector('footer.player .play-btn')?.getAttribute('aria-label')}, Decks ${[...document.querySelectorAll('audio')].map((a) => (a.paused ? 'P' : 'S') + a.currentTime.toFixed(1)).join(' ')}, Leiste „${document.querySelector('footer.player')?.innerText.replace(/\n/g, ' / ')}“`);
      const before = await state();
      await page.click('footer.player .play-btn');
      await page.waitFor(`document.querySelector('footer.player .play-btn').getAttribute('aria-label') === 'Abspielen'`, 'Knopf zeigt Abspielen', 5000).catch(async (err) => {
        throw new Error(`${err.message}\nvor dem Klick: ${before}\nnachher: ${await state()}`);
      });
      stack.fake.fault.audio = null;
      // Die Versuche kommen nach 1, 3 und 8 Sekunden: lange genug warten, dass einer hätte zuschlagen können
      await sleep(14000);
      const now = await audio(page);
      assert.equal(now.paused, true, 'Nach der Pause spielt die Musik von selbst wieder');
      assert.equal(await page.run(() => document.querySelector('footer.player .play-btn').getAttribute('aria-label')), 'Abspielen');
    } finally {
      stack.fake.fault.slow = false;
      stack.fake.fault.audio = null;
      await closeOn(page, stack);
    }
  }));

  // ── Downloads (offline.js, downloadCheck.js) ──
  // Im Browser läuft Offline nur in der Entwicklungsfassung (Vite) mit, genau die nutzt der Teststand.
  const offlineIndex = (page) => page.run(() => JSON.parse(localStorage.getItem('musikapp.offline') || '{"tracks":{},"sets":{}}'));
  const albumTracks = [IDS.hellsBells, IDS.backInBlack];
  const mp3Requests = (stack) => stack.fake.log.filter((line) => /\/stream\.mp3/.test(line));

  test('Downloads: leere Antworten von Jellyfin gelten nicht als heruntergeladen und laden später neu', UI, onOwnStack(async (stack) => {
    const page = await browser.newPage({ width: 1180, height: 820, mobile: true });
    stack.fake.fault.download = 'empty';
    try {
      const asked = mp3Requests(stack).length;
      await albumOn(page, stack.web, 'Back in Black');
      await page.click('button.dl-btn[aria-label="Herunterladen"]');
      // Beide Titel wurden angefragt und kamen leer (200 ohne Inhalt, wie am 24.11.2026)
      const end = Date.now() + 20000;
      while (mp3Requests(stack).length < asked + 2 && Date.now() < end) await sleep(200);
      await sleep(1500);
      let data = await offlineIndex(page);
      assert.ok(data.sets[`album:${IDS.hells}`], 'Das Album steht als gewünscht in der Liste');
      for (const id of albumTracks) assert.equal(data.tracks[id], undefined, `leere Kopie von ${id} gilt als heruntergeladen`);
      assert.notEqual(await page.run(() => document.querySelector('.dl-btn')?.innerText.trim()), 'Heruntergeladen');

      // Jellyfin kann wieder umrechnen: Beim nächsten Start (Abgleich nach 10 s) laden die Titel neu
      stack.fake.fault.download = null;
      await page.reload();
      await page.waitFor(`(() => { const d = JSON.parse(localStorage.getItem('musikapp.offline') || '{}'); return ${JSON.stringify(albumTracks)}.every((id) => d.tracks?.[id]?.bytes > 1e6); })()`, 'Titel neu geladen', 40000);
      data = await offlineIndex(page);
      for (const id of albumTracks) assert.ok(data.tracks[id].bytes >= 240 * 32000 * 0.9, `${id}: ${data.tracks[id].bytes} Byte`);
    } finally {
      stack.fake.fault.download = null;
      await closeOn(page, stack);
    }
  }));

  test('Downloads: leere Altbestände verschwinden beim Start und laden neu', UI, onOwnStack(async (stack) => {
    const page = await browser.newPage({ width: 1180, height: 820, mobile: true });
    try {
      await page.goto(stack.web);
      // Stand eines Tablets vor 0.9.70: zwei Titel als „heruntergeladen“, aber 0 Byte
      await page.run((ids, albumId) => {
        const track = (id, name) => ({ id, name, artist: 'AC/DC', album: 'Back in Black', albumId, imageId: albumId, durationMs: 240000 });
        const tracks = Object.fromEntries(ids.map((id, i) => [id, { track: track(id, `Titel ${i + 1}`), bytes: 0, quality: 'small' }]));
        const sets = { [`album:${albumId}`]: { key: `album:${albumId}`, type: 'album', id: albumId, name: 'Back in Black', imageId: albumId, sub: 'AC/DC', ids, manual: true, auto: false } };
        localStorage.setItem('musikapp.offline', JSON.stringify({ tracks, sets }));
      }, albumTracks, IDS.hells);
      const asked = mp3Requests(stack).length;
      await page.reload();
      // Sofort beim Start: Die leeren Einträge sind weg …
      await page.waitFor(`(() => { const d = JSON.parse(localStorage.getItem('musikapp.offline') || '{}'); return ${JSON.stringify(albumTracks)}.every((id) => !d.tracks?.[id] || d.tracks[id].bytes > 0); })()`, 'leere Einträge entfernt', 15000);
      // … und beim Abgleich kommen sie vollständig neu
      await page.waitFor(`(() => { const d = JSON.parse(localStorage.getItem('musikapp.offline') || '{}'); return ${JSON.stringify(albumTracks)}.every((id) => d.tracks?.[id]?.bytes > 1e6); })()`, 'Titel neu geladen', 40000);
      assert.ok(mp3Requests(stack).length >= asked + 2, 'Die Titel wurden nicht neu angefragt');
    } finally {
      await closeOn(page, stack);
    }
  }));
});

// ── MX Connect mit nachgebauten Geräten ──
// Jedes Gerät ist ein eigener Browser-Kontext (eigene Gerätekennung). PC: die Seite pc von oben. Die Lautstärketasten
// des Handys gibt es nur in der Android-App, die Lautstärke wird hier über den Regler im Fenster geprüft.
let phone;
let tablet;
const accentOf = (page) => page.run(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-accent').trim());
// Zeile im MX-Connect-Fenster nach dem sichtbaren Gerätenamen (erste Zeile)
const rowOf = (name) => `js:[...document.querySelectorAll(".dev-sheet button.dev-row-pick")].find((b) => b.innerText.split("\\n")[0].trim() === ${JSON.stringify(name)})`;
const devices = async () => (await stack.service.get('alice', '/devices?self=pruefliste')).body.devices;
const deviceNamed = async (name) => (await devices()).find((d) => d.name === name);

async function openConnect(page) {
  if (!(await page.run(() => Boolean(document.querySelector('.dev-sheet'))))) {
    await openBig(page);
    await page.click('dialog[open] .dev-btn');
  }
  await page.waitFor(`document.querySelector('.dev-sheet')?.innerText.includes('Wo soll die Musik spielen?')`, 'MX Connect offen');
}
test('MX Connect: Handy zeigt den Titel des PCs mit grüner Gerätezeile; Weiter und Pause steuern den PC', UI, async () => {
  phone = await device('Handy', { width: 390, height: 844, mobile: true });
  await playFromHome(pc, 'Stronger');
  await phone.waitFor(`document.querySelector('footer.player .player-device')?.innerText.trim() === 'PC'`, 'Mini-Player zeigt den PC', 40000);
  assert.match(await text(phone, 'footer.player'), /Stronger/);
  const line = await phone.run(() => getComputedStyle(document.querySelector('footer.player .player-device')).color);
  assert.deepEqual(rgb(line), rgb(await accentOf(phone)), `Gerätezeile ${line}`);

  // „Weiter“ hat am Handy nur der große Player
  await openBig(phone);
  await phone.click('dialog[open] button.np-skip[aria-label="Weiter"]');
  await pc.waitFor(`document.querySelector('footer.player')?.innerText.includes('Good Life')`, 'PC springt zum nächsten Titel', 20000);
  await closeAll(phone);
  // Pause vom Handy, fortsetzen am PC (umgekehrt prüft der nächste Test)
  await phone.click('footer.player .play-btn');
  await pc.waitFor(PAUSED, 'PC pausiert vom Handy', 20000);
  await pc.click('footer.player .play-btn');
  await pc.waitFor(PLAYING, 'PC spielt wieder');
});

// Bis 1.12.2026 verschwand der Mini-Player nach „Pause“ am Handy, weiterspielen ging nur noch am PC. Jetzt wählt Steuern
// das Gerät (RemotePlayer.jsx), und es bleibt auch pausiert sichtbar.
test('MX Connect: „Als Nächstes“ am Handy folgt sofort, springt nicht zurück, und Entfernen und Umsortieren kommen am PC an', UI, async () => {
  const names = () => phone.run(() => [...document.querySelectorAll('.np-queue .np-row strong')].map((e) => e.innerText));
  const onPc = () => pc.run(() => window.musikapp.state().upcoming.map((t) => t.name));
  await openBig(phone);
  await phone.click('dialog[open] button[aria-label="Warteschlange"]');
  await phone.waitFor(`document.querySelectorAll('.np-queue li .np-row').length > 3`, 'Warteschlange am Handy', 20000);
  await phone.still('.np-queue, .np-queue .np-row');
  // Zeichnet die Liste nicht bei jedem Takt neu: Über drei Sekunden (zwei Abfragen, sechs Schläge der Uhr) ändert sich nichts
  const changes = await phone.run(
    () =>
      new Promise((resolve) => {
        let n = 0;
        const watch = new MutationObserver((list) => (n += list.length));
        watch.observe(document.querySelector('.np-queue'), { subtree: true, childList: true, attributes: true, characterData: true });
        // Erst das Öffnen zu Ende gehen lassen: eine halbe Sekunde Ruhe, höchstens fünf Sekunden lang darauf warten
        const count = () => ((n = 0), setTimeout(() => resolve((watch.disconnect(), n)), 3000));
        const calm = (left) => ((n = 0), setTimeout(() => (n && left ? calm(left - 1) : count()), 500));
        calm(10);
      })
  );
  assert.equal(changes, 0, `${changes} Änderungen in der ruhenden Liste`);

  // Einen Titel weiter unten antippen: oben steht sofort der Rest, ohne zwischendurch den alten Stand zu zeigen
  const before = await names();
  await phone.run(() => {
    window.__seen = [];
    const note = () => {
      const first = document.querySelector('.np-queue .np-row strong')?.innerText;
      if (first && window.__seen.at(-1) !== first) window.__seen.push(first);
    };
    note();
    window.__timer = setInterval(note, 20);
    document.querySelectorAll('.np-queue .np-row')[1].click();
  });
  await pc.waitFor(`window.musikapp.state().track.name === ${JSON.stringify(before[1])}`, 'PC springt', 20000);
  await sleep(3500);
  const seen = await phone.run(() => (clearInterval(window.__timer), window.__seen));
  assert.deepEqual(seen, [before[0], before[2]], 'die Liste sprang zurück');

  // Entfernen und nach unten schieben
  const list = await names();
  await phone.waitFor(`!!document.querySelector('.np-queue li .icon-btn:not(.queue-grip)')`, 'Menüknopf der Zeile');
  await phone.run(() => document.querySelector('.np-queue li .icon-btn:not(.queue-grip)').click());
  await phone.waitFor(`[...document.querySelectorAll('dialog .sheet-list [role="menuitem"]')].some((b) => b.innerText === 'Nach unten')`, 'Menü der Zeile');
  await phone.run(() => [...document.querySelectorAll('dialog .sheet-list [role="menuitem"]')].find((b) => b.innerText === 'Nach unten').click());
  await pc.waitFor(`window.musikapp.state().upcoming[0].name === ${JSON.stringify(list[1])} && window.musikapp.state().upcoming[1].name === ${JSON.stringify(list[0])}`, 'PC sortiert um', 20000);
  await phone.waitFor(`document.querySelector('.np-queue .np-row strong').innerText === ${JSON.stringify(list[1])}`, 'Handy zeigt die neue Folge');
  await phone.waitFor(`!document.querySelector('dialog .sheet-list')`, 'Menü zu');
  await phone.waitFor(`!!document.querySelector('.np-queue li .icon-btn:not(.queue-grip)')`, 'Menüknopf der Zeile');
  await phone.run(() => document.querySelector('.np-queue li .icon-btn:not(.queue-grip)').click());
  await phone.waitFor(`[...document.querySelectorAll('dialog .sheet-list [role="menuitem"]')].some((b) => b.innerText === 'Aus der Warteschlange entfernen')`, 'Menü der Zeile');
  await phone.run(() => [...document.querySelectorAll('dialog .sheet-list [role="menuitem"]')].find((b) => b.innerText === 'Aus der Warteschlange entfernen').click());
  await pc.waitFor(`window.musikapp.state().upcoming[0].name === ${JSON.stringify(list[0])}`, 'PC entfernt', 20000);
  assert.equal((await onPc()).length, list.length - 1);
  await phone.waitFor(`!document.querySelector('dialog .sheet-list')`, 'Menü zu');
  await closeAll(phone);
});

test('MX Connect: dreimal schnell „Weiter“ am Handy springt am PC drei Titel weit', UI, async () => {
  await pc.waitFor(PLAYING, 'PC spielt');
  await pc.run(() => window.musikapp.command('repeat'));
  await pc.waitFor(`window.musikapp.state().repeat === 'all'`, 'PC wiederholt alle');
  const [now, first, second, third] = await pc.run(() => [window.musikapp.state().track.name, ...window.musikapp.state().upcoming.map((t) => t.name)]);
  assert.ok(third, `Zu wenige Titel für den Test: ${[now, first, second].join(', ')}`);
  // Der PC holt den ersten Befehl sofort ab, die beiden anderen kommen danach zusammen an
  await phone.run(async () => {
    const { refreshDevices, sendToDevice } = await import('/src/devices.js');
    await refreshDevices();
    const target = (await (await fetch('/api/music/devices?self=pruefliste')).json()).devices.find((d) => d.name === 'PC');
    await Promise.all([1, 2, 3].map(() => sendToDevice(target.id, 'next')));
  });
  await pc.waitFor(`window.musikapp.state().track.name === ${JSON.stringify(third)}`, `PC spielt ${third}`, 10000);
  await sleep(1500);
  assert.equal(await pc.run(() => window.musikapp.state().track.name), third);
  await pc.run(() => window.musikapp.command('setRepeat', 'off'));
});

test('MX Connect: nach Pause vom Handy bleibt der PC im Mini-Player und lässt sich fortsetzen', UI, async () => {
  await pc.waitFor(PLAYING, 'PC spielt');
  // Das Handy ist seit dem letzten Test mit dem PC verbunden: Die Leiste steht immer, erst warten, bis sie weiß, dass der
  // PC wieder spielt (sonst schickt der Knopf noch „Abspielen“)
  const button = (label) => `document.querySelector('footer.player .player-device') && document.querySelector('footer.player .play-btn')?.getAttribute('aria-label') === '${label}'`;
  await phone.waitFor(button('Pause'), 'Mini-Player zeigt den spielenden PC', 40000);
  await phone.click('footer.player .play-btn');
  await pc.waitFor(PAUSED, 'PC pausiert vom Handy', 20000);
  try {
    await sleep(4000);
    assert.ok(await phone.run(() => Boolean(document.querySelector('footer.player .player-device'))), 'Mini-Player zeigt den pausierten PC nicht mehr');
    await phone.waitFor(button('Abspielen'), 'Mini-Player zeigt den pausierten PC', 20000);
    await phone.click('footer.player .play-btn');
    await pc.waitFor(PLAYING, 'PC spielt nach Abspielen am Handy', 20000);
  } finally {
    // Für die nächsten Tests: PC spielt wieder
    if (await pc.run(() => [...document.querySelectorAll('audio')].every((a) => a.paused))) await pc.click('footer.player .play-btn');
  }
});

// Maxims Wunsch vom 1.12.2026: Läuft es am PC und man wählt am Handy etwas, spielt es weiter am PC
test('MX Connect: am Handy gewählt spielt es am PC weiter; Bibliothek und Abspielknopf am Handy zeigen und steuern es', UI, async () => {
  // Ein frisches Handy, das noch kein Gerät gewählt hat
  const fresh = await device('Zweithandy', { width: 390, height: 844, mobile: true });
  await fresh.run((ids) => {
    localStorage.setItem('musikapp.library', JSON.stringify([{ type: 'playlist', id: ids.rap, addedAt: 3 }, { type: 'playlist', id: ids.rap2, addedAt: 2 }]));
    localStorage.setItem('musikapp.library.seeded', '1');
  }, IDS);
  await fresh.reload();
  await pc.waitFor(PLAYING, 'PC spielt');
  // Zeilen außerhalb des Bildes haben wegen content-visibility noch keinen innerText.
  const rows = `[...document.querySelectorAll('main .lib-row')].filter((e) => e.querySelector('strong').textContent.trim() === 'RAP')`;
  const rapRow = (n) => `js:${rows}[${n}]?.querySelector('.card')`;
  // Gleich nach dem Öffnen, ohne zu warten, bis die Leiste den PC zeigt
  const library = async () => {
    await fresh.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
    await fresh.waitFor(`document.querySelectorAll('main .lib-row').length >= 3 && ${rows}.length === 2`, 'Bibliothek mit beiden Playlists „RAP“');
  };
  const button = '.actions > .primary';
  const says = (label) => `document.querySelector('${button}')?.getAttribute('aria-label') === '${label}'`;
  await library();
  await fresh.tap(rapRow(0));
  await fresh.waitFor(`${says('Abspielen')} && document.querySelector('.detail h1')?.innerText === 'RAP'`, 'Playlist offen');
  await fresh.tap(button);
  await pc.waitFor(`document.querySelector('footer.player')?.innerText.includes('Stronger') && [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime < 12)`, 'PC spielt die Playlist', 20000);
  await fresh.waitFor(`document.querySelector('footer.player .player-device')?.innerText.trim() === 'PC'`, 'Mini-Player zeigt den PC');
  assert.equal((await audio(fresh)).paused, true, 'Das Handy selbst spielt');
  assert.equal(await pc.run(() => document.querySelector('.side-lib') && [...document.querySelectorAll('.now-panel h2, aside h2')].some((h) => h.innerText === 'RAP')), true, 'Der PC kennt die Herkunft nicht');

  // Knopf am Handy: Pause und weiter, am PC ausgeführt, nicht von vorn
  await fresh.waitFor(says('Pause'), 'Knopf zeigt Pause');
  await sleep(2500);
  await fresh.tap(button);
  await pc.waitFor(PAUSED, 'PC hält an', 20000);
  const at = (await audio(pc)).time;
  await fresh.waitFor(says('Abspielen'), 'Knopf zeigt Abspielen');
  await fresh.tap(button);
  await pc.waitFor(PLAYING, 'PC spielt weiter', 20000);
  assert.ok((await audio(pc)).time >= at - 0.5, 'PC beginnt von vorn');
  await fresh.waitFor(says('Pause'), 'Knopf zeigt wieder Pause');

  // Nur diese Playlist ist grün, nicht die zweite gleichen Namens
  await library();
  await fresh.waitFor(`${rows}.some((e) => e.querySelector('.lib-live'))`, 'eine Playlist „RAP“ ist grün');
  const live = await fresh.eval(`${rows}.map((e) => Boolean(e.querySelector('.lib-live')))`);
  assert.deepEqual(live, [true, false]);
  // Auch „Pause“ hält die Verbindung: Die nächste Wahl spielt wieder am PC
  await fresh.tap('footer.player .play-btn');
  await pc.waitFor(PAUSED, 'PC pausiert', 20000);
  await fresh.tap(rapRow(1));
  await fresh.waitFor(says('Abspielen'), 'zweite Playlist offen');
  await fresh.tap(button);
  await pc.waitFor(PLAYING, 'PC spielt die zweite Playlist', 20000);
  assert.equal((await audio(fresh)).paused, true, 'Das Handy selbst spielt');
  await fresh.close();
});

test('MX Connect: Regler im Fenster ändert die Lautstärke des gewählten Geräts; Umbenennen steht unten', UI, async () => {
  await pc.waitFor(PLAYING, 'PC spielt');
  await phone.waitFor(`!!document.querySelector('footer.player .player-device')`, 'Mini-Player zeigt den PC', 40000);
  await openConnect(phone);
  const sheet = await text(phone, '.dev-sheet');
  // Dieses Gerät zuerst, das gewählte mit Titel, Umbenennen und „Gerät fehlt?“ unten
  assert.ok(sheet.indexOf('Handy') < sheet.indexOf('PC'), sheet);
  assert.match(sheet, /Dieses Gerät umbenennen[\s\S]*Gerät fehlt\?$/m);
  await phone.run(() => {
    const range = document.querySelector('input[aria-label="Lautstärke auf PC"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, '0.3');
    range.dispatchEvent(new Event('input', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const end = Date.now() + 15000;
  while ((await deviceNamed('PC'))?.volume !== 0.3 && Date.now() < end) await sleep(300);
  assert.equal((await deviceNamed('PC')).volume, 0.3);
  assert.equal((await deviceNamed('Handy')).volume !== 0.3, true, 'Die Lautstärke des Handys darf sich nicht ändern');
});

test('MX Connect: „Dieses Gerät“ holt die Musik ans Handy an derselben Stelle, PC antippen schickt sie zurück', UI, async () => {
  await openConnect(phone);
  const before = (await audio(pc)).time;
  await phone.click('button[aria-label^="Hier auf Handy abspielen"]');
  await phone.waitFor(PLAYING, 'Handy spielt', 20000);
  await pc.waitFor(PAUSED, 'PC pausiert', 20000);
  const onPhone = await audio(phone);
  assert.ok(Math.abs(onPhone.time - before) < 6, `PC war bei ${before.toFixed(1)} s, Handy beginnt bei ${onPhone.time.toFixed(1)} s`);

  // Am PC: großer Player zeigt „Wiedergabe auf Handy“, kein Radio-Knopf, aktive Knöpfe grün wie in der Leiste
  await pc.waitFor(`document.querySelector('footer.player')?.innerText.length > 0 && !!document.querySelector('.connect-strip')`, 'PC zeigt die Wiedergabe am Handy', 40000);
  await openBig(pc);
  await pc.waitFor(`document.querySelector('dialog[open]')?.innerText.includes('Wiedergabe auf Handy')`, 'großer Player: Wiedergabe auf Handy');
  const labels = await pc.run(() => [...document.querySelectorAll('dialog button')].map((b) => b.getAttribute('aria-label') || b.innerText));
  assert.ok(!labels.some((l) => /radio/i.test(l)), `Radio-Knopf im großen Player: ${labels.join(', ')}`);
  const green = rgb(await accentOf(pc));
  for (const label of ['Zufällige Reihenfolge', 'Wiederholen: aus', 'Zu den Favoriten']) {
    // Den Knopf markieren: Sein Name ändert sich beim Umschalten (Wiederholen: alle, Aus den Favoriten …)
    await pc.run((l) => document.querySelector(`dialog button[aria-label="${l}"]`).setAttribute('data-probe', l), label);
    await pc.click(`dialog button[data-probe="${label}"]`);
    // Der Befehl geht übers Handy und kommt als Zustand zurück
    await pc.waitFor(`(() => { const b = document.querySelector('dialog button[data-probe="${label}"]'); return b && (b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-label') !== ${JSON.stringify(label)}); })()`, `${label} an`, 20000);
    // Farbe nach dem Übergang, vom Browser in RGB umgerechnet (er notiert sie sonst etwa als oklab)
    await pc.still(`dialog button[data-probe="${label}"]`);
    const color = await pc.run((l) => {
      const css = getComputedStyle(document.querySelector(`dialog button[data-probe="${l}"]`)).color;
      const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, label);
    assert.ok(color.every((v, i) => Math.abs(v - green[i]) <= 3), `${label}: rgb(${color}), erwartet --theme-accent rgb(${green})`);
  }
  await closeAll(pc);

  // Zurück: PC antippen
  await openConnect(phone);
  const there = (await audio(phone)).time;
  await phone.click(rowOf('PC'));
  await pc.waitFor(PLAYING, 'PC spielt wieder', 20000);
  await phone.waitFor(PAUSED, 'Handy pausiert', 20000);
  const back = await audio(pc);
  assert.ok(Math.abs(back.time - there) < 6, `Handy war bei ${there.toFixed(1)} s, PC macht bei ${back.time.toFixed(1)} s weiter`);
  await closeAll(phone);
});

test('MX Connect: Tablet als drittes Gerät, vom Handy aus geht die Wiedergabe vom PC aufs Tablet', UI, async () => {
  tablet = await device('Tablet', { width: 1180, height: 820, mobile: true });
  await pc.waitFor(PLAYING, 'PC spielt');
  await phone.waitFor(`!!document.querySelector('footer.player .player-device')`, 'Handy zeigt den PC', 40000);
  await openConnect(phone);
  await phone.waitFor(`!!${rowOf('Tablet').slice(3)}`, 'Tablet in der Liste', 30000);
  const before = (await audio(pc)).time;
  await phone.click(rowOf('Tablet'));
  await tablet.waitFor(PLAYING, 'Tablet spielt', 30000).catch(async (err) => {
    const list = (await devices()).map((d) => `${d.name}: ${d.playing ? 'spielt' : 'pausiert'} ${d.track?.name || '–'} bei ${Math.round(d.position)} s`).join('; ');
    const shown = await phone.run(() => `${document.querySelector('.dev-sheet')?.innerText.replace(/\n/g, ' / ')} | Hinweis: ${document.querySelector('[role=status]')?.innerText || '–'}`);
    throw new Error(`${err.message}\nGeräte beim Dienst: ${list}\nHandy: ${shown}`);
  });
  await pc.waitFor(PAUSED, 'PC pausiert', 20000);
  assert.equal((await audio(phone)).paused, true, 'Das Handy selbst spielt nicht');
  const onTablet = await audio(tablet);
  assert.ok(Math.abs(onTablet.time - before) < 8, `PC war bei ${before.toFixed(1)} s, Tablet bei ${onTablet.time.toFixed(1)} s`);
  await closeAll(phone);
});

test('Rückblicke am TV und vier vollständige Profilbilder auf dem Handy', UI, async () => {
  const page = await browser.newPage({ width: 1280, height: 720 });
  await fakeLastfm(page);
  const perDay = Array.from({ length: 365 }, (_, i) => ({
    date: new Date(Date.now() - (364 - i) * 86400000).toISOString().slice(0, 10),
    seconds: i % 13 === 0 ? 0 : 300 + ((i * 3197) % 12000),
  }));
  let years = 0;
  let comparisons = 0;
  await page.fake('*/api/music/stats*', (url) => {
    const range = new URL(url).searchParams.get('range');
    // Seit 0.10.21 fragt „Jahr“ als Kalenderjahr (range=year) statt der letzten 365 Tage
    if (range === 'year') years++;
    return { range, days: range === 'year' ? 365 : Number(range), seconds: perDay.reduce((n, d) => n + d.seconds, 0), plays: 9500, tracks: 740, activeDays: 336, perDay, heat: [],
      topArtists: Array.from({ length: 5 }, (_, i) => ({ name: ['Luna Vale', 'Orbit West', 'Midnight Radio', 'Nora', 'Atlas'][i], plays: 1400 - i * 174, seconds: 3500 })),
      topAlbums: [{ id: IDS.graduation, name: 'Graduation', artist: 'Kanye West', plays: 90, hasImage: true }],
      topTracks: Array.from({ length: 5 }, (_, i) => ({ plays: 590 - i * 62, item: { Id: String(i + 1).repeat(32), Name: ['Stronger', 'Good Morning', 'Champion', 'Flashing Lights', 'Homecoming'][i], AlbumArtist: 'Kanye West', Artists: ['Kanye West'], ArtistItems: [], AlbumArtists: [], ImageTags: {}, AlbumId: IDS.graduation, AlbumPrimaryImageTag: 'cover', RunTimeTicks: 2100000000 } })) };
  });
  await page.fake('*/api/music/friends*', (url) => {
    const range = new URL(url).searchParams.get('range');
    if (range === 'year' && ++comparisons === 1) return { raw: true, status: 500, body: { error: 'Server ausgelastet' } };
    return { range, users: ['Anna', 'Ben', 'Cara', 'Daniel'].map((name, i) => ({
      name, id: String(i + 1).repeat(32), me: i === 0, seconds: 45000, plays: 100, tracks: 50, topArtists: [], match: null, shared: { artists: [], tracks: [] },
    })), group: { top: [{ id: IDS.stronger, name: 'Song', artist: 'Artist', plays: 10 }] } };
  });
  try {
    await openStats(page);
    assert.equal(years, 0);
    await pickRange(page, 'Jahr');
    await page.waitFor('!!document.querySelector(".recap-entry:not(.story-entry)")', 'Jahresrückblick');
    await page.click('.recap-entry:not(.story-entry)');
    await page.waitFor('!!document.querySelector(".recap-content")', 'Vollbild');
    const cards = await page.eval('document.querySelectorAll(".recap-progress li").length');
    assert.equal(cards, 8);
    for (const [width, height] of [[1280, 720], [420, 933], [360, 640]]) {
      await page.resize(width, height, width < 600);
      await page.click('.recap-controls [aria-label="Pausieren"]');
      for (let i = 0; i < cards; i++) {
        await page.waitFor('!!document.querySelector(".recap-progress li:nth-child(' + (i + 1) + ').now")', 'Karte ' + i);
        if (process.env.SHOTS) {
          await sleep(740);
          await page.screenshot(`${process.env.SHOTS}/jahr-${width}-${i}.png`);
        }
        const layout = await page.run(() => {
          const el = document.querySelector('.recap-content');
          const stage = document.querySelector('.recap-stage').getBoundingClientRect();
          const rect = el.getBoundingClientRect();
          return [rect.left >= stage.left && rect.right <= stage.right && rect.top >= 0 && rect.bottom <= innerHeight,
            el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight];
        });
        assert.deepEqual(layout, [true, 0, 0], `Karte ${i} bei ${width} × ${height}`);
        if (i !== cards - 1) await page.run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })));
      }
      await page.waitFor('!!document.querySelector(".recap-export button:enabled")', 'Jahresposter');
      const expected = width === 1280 ? [1920, 1080] : [1080, 1920];
      assert.deepEqual(await savedImage(page, '.recap-export button'), ['image/png', ...expected]);
      await page.click('.recap-preview');
      await checkPreview(page, '.recap-poster img', expected);
      if (process.env.SHOTS) {
        await page.screenshot(`${process.env.SHOTS}/poster-${width}.png`);
        if (width === 420) {
          const png = await page.run(async () => {
            const blob = await (await fetch(document.querySelector('.recap-poster img').src)).blob();
            return new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result.split(',')[1]);
              reader.readAsDataURL(blob);
            });
          });
          const { writeFile } = await import('node:fs/promises');
          await writeFile(`${process.env.SHOTS}/jahresposter.png`, Buffer.from(png, 'base64'));
        }
      }
      await page.click('.recap-poster button');
      await page.click('.recap-replay');
      await page.waitFor('document.querySelector(".recap-stage").dataset.slide === "intro"', 'Neustart');
    }
    await page.click('.recap-controls [aria-label="Schließen"]');
    assert.equal(years, 1);
    await page.resize(420, 933, true);
    await page.click('js:[...document.querySelectorAll(".stat-tabs button")].find(e => e.innerText === "Freunde")');
    await page.waitFor('document.querySelectorAll(".sx-faces .stat-avatar").length === 4', 'Vier Profilbilder', 10000);
    assert.equal(comparisons, 2);
    assert.ok(await page.run(() => {
      const boxes = [...document.querySelectorAll('.sx-faces .stat-avatar')].map(e => e.getBoundingClientRect());
      return boxes.every((r, i) => r.width > 0 && r.left >= 0 && r.right <= innerWidth && (!i || r.left > boxes[i - 1].right));
    }));
  } finally {
    await closePage(page);
  }
});

test('Statistik am 4K-Fernseher über die ganze Spalte; Profilbilder der Freunde nirgends angeschnitten', UI, async () => {
  // Maxims Bilder vom 14.12.: Fernseher als zweiter Bildschirm (3840 × 2160 bei 120 %), „Eure Top-Künstler“ im Fenster
  const page = await browser.newPage({ width: 3200, height: 1800 });
  await fakeLastfm(page);
  const names = ['Anna', 'Ben', 'Cara'];
  const ids = names.map((_, i) => String(i + 1).repeat(32));
  const list = (kind) => Array.from({ length: 12 }, (_, i) => ({
    id: `${kind}${i.toString(16)}`.padEnd(32, '0'), name: `${kind === 'a' ? 'Künstler' : 'Album'} ${i + 1}`, artist: 'Jemand', plays: 200 - i, seconds: 9000, hasImage: false,
    listeners: names.slice(0, 1 + (i % 3)).map((name, n) => ({ id: ids[n], name, plays: 50 })),
  }));
  await page.fake('*/api/music/stats*', (url) => ({ range: new URL(url).searchParams.get('range'), days: 30, plays: 300, seconds: 90000, tracks: 60, activeDays: 9, since: null, perDay: [], heat: [], topTracks: [], topArtists: list('a'), topAlbums: list('b') }));
  await page.fake('*/api/music/friends*', (url) => ({
    range: new URL(url).searchParams.get('range'),
    users: names.map((name, i) => ({ name, id: ids[i], me: i === 0, seconds: 45000, plays: 100, tracks: 50, topArtists: [], match: null, shared: { artists: [], tracks: [] }, now: i === 0 ? { playing: true, paused: false, secondsAgo: 0, item: { name: 'BOGUS', artist: 'Don Toliver' } } : null })),
    group: { top: [{ id: IDS.stronger, name: 'Song', artist: 'Artist', plays: 10 }], artists: list('a'), albums: list('b') },
  }));
  const shot = (name) => process.env.SHOTS && page.screenshot(`${process.env.SHOTS}/${name}.png`);
  const wide = () => page.run(() => {
    const stats = document.querySelector('.stats');
    const column = stats.closest('.page-wrap');
    // Rand rechts so breit wie links (ohne die Bildlaufleiste)
    const c = column.getBoundingClientRect();
    const r = stats.getBoundingClientRect();
    const left = r.left - c.left - column.clientLeft;
    const rows = [...stats.querySelectorAll('.stat-albums:not(.stat-people)')].filter((row) => row.offsetParent);
    return { width: r.width, gap: Math.round(column.clientWidth - left * 2 - r.width), overflow: column.scrollWidth - column.clientWidth,
      rows: rows.map((row) => new Set([...row.children].filter((c) => c.offsetParent).map((c) => c.offsetTop)).size), cards: rows.map((row) => [...row.children].filter((c) => c.offsetParent).length) };
  });
  // Bild samt Ring liegt in jedem Vorfahren, der abschneidet, und deckt sich mit keinem Nachbarn
  const faces = (selector) => page.run((s) => {
    const all = [...document.querySelectorAll(s)].filter((e) => e.offsetParent);
    const bad = [];
    for (const el of all) {
      const r = el.getBoundingClientRect();
      const ring = el.classList.contains('live') ? parseFloat(getComputedStyle(el).boxShadow.split('px').at(-2).trim().split(' ').at(-1)) || 2 : 0;
      const scrolls = { x: false, y: false };
      // Ein offenes <dialog> liegt über allem, was darunter abschneidet
      for (let p = el.parentElement; p && p !== document.body; p = p.matches('dialog') ? null : p.parentElement) {
        const style = getComputedStyle(p);
        // content-visibility: auto schneidet wie overflow ab, steht dort aber nicht
        if (style.overflowY === 'visible' && style.contentVisibility !== 'auto') continue;
        const c = p.getBoundingClientRect();
        // Was man hereinscrollen kann, ist nicht abgeschnitten, auch nicht von den Vorfahren der wischbaren Reihe
        scrolls.x ||= p.scrollWidth > p.clientWidth + 1;
        scrolls.y ||= p.scrollHeight > p.clientHeight + 1;
        if (p.scrollTop === 0 && r.top - ring < c.top - 0.5) bad.push(`oben ${p.className}`);
        if (p.scrollLeft === 0 && r.left - ring < c.left - 0.5) bad.push(`links ${p.className}`);
        if (!scrolls.x && r.right + ring > c.right + 0.5) bad.push(`rechts ${p.className}`);
        if (!scrolls.y && r.bottom + ring > c.bottom + 0.5) bad.push(`unten ${p.className}`);
      }
      const next = el.nextElementSibling;
      if (next && next.matches(s)) {
        const n = next.getBoundingClientRect();
        if (n.left < r.right) bad.push('überlappt');
        if (Math.abs(n.top + n.height / 2 - r.top - r.height / 2) > 1) bad.push('steht schief');
      }
    }
    // Die Hörer verdecken weder Namen noch Zahl (die Zahl bricht nicht um und kann aus ihrer Spalte ragen)
    for (const row of document.querySelectorAll('.stat-rank li')) {
      const people = row.querySelector('.stat-listeners')?.getBoundingClientRect();
      if (!people) continue;
      for (const text of row.querySelectorAll('.stat-rank-text > *')) {
        const range = document.createRange();
        range.selectNodeContents(text);
        const box = range.getBoundingClientRect();
        const right = text.matches('strong, small') ? Math.min(box.right, text.getBoundingClientRect().right) : box.right;
        if (right > people.left && box.left < people.right && box.bottom > people.top && box.top < people.bottom) bad.push(`verdeckt „${text.textContent}“`);
      }
    }
    return { count: all.length, bad };
  }, selector);
  try {
    await openStats(page);
    for (const who of ['Ich', 'Freunde']) {
      await page.click(`js:[...document.querySelectorAll(".stat-tabs button")].find(e => e.innerText === "${who}")`);
      await page.waitFor('[...document.querySelectorAll(".stat-albums")].filter(e => e.offsetParent).length > 1', who);
      for (const [width, height] of [[3200, 1800], [1920, 1080], [1280, 720]]) {
        await page.resize(width, height);
        await page.still('.stats, .stat-albums > *');
        await shot(`tv-${who}-${width}`);
        const got = await wide();
        assert.ok(Math.abs(got.gap) <= 1, `${who} bei ${width}: ${got.gap} px leer neben der Statistik`);
        assert.ok(got.overflow <= 0, `${who} bei ${width}: ragt ${got.overflow} px hinaus`);
        // Ab 1000 px Spalte stehen die Karten in einer Reihe, darunter (auch bei offener rechter Spalte) 3 × 2
        assert.ok(got.width < 1000 || got.rows.every((n) => n === 1), `${who} bei ${width}: Karten in ${got.rows} Reihen`);
        assert.ok(got.cards.every((n) => n >= 6), `${who} bei ${width}: nur ${got.cards} Karten`);
      }
      await page.resize(3200, 1800);
    }
    for (const [width, height, mobile] of [[836, 1121, false], [420, 933, true], [360, 640, true], [3200, 1800, false]]) {
      await page.resize(width, height, mobile);
      await page.click('js:[...document.querySelectorAll(".stat-tile")].find(e => e.offsetParent && e.innerText.includes("Top-Künstler"))');
      await page.waitFor('document.querySelectorAll(".stat-page .stat-rank li").length === 10', 'Eure Top-Künstler');
      await page.still('.stat-page, .stat-page .stat-avatar');
      await shot(`eure-${width}`);
      const top = await faces('.stat-friends .stat-avatar');
      const listeners = await faces('.stat-listeners .stat-avatar');
      assert.equal(top.count, 3);
      assert.ok(listeners.count >= 15);
      assert.deepEqual([...top.bad, ...listeners.bad], [], `Profilbilder bei ${width} × ${height}`);
      await page.click('.stat-page-head [aria-label="Zurück"]');
      await page.waitFor('!document.querySelector(".stat-page")', 'geschlossen');
    }
    // „Minuten mit Freunden“ bei „Ich“: am Handy eine wischbare Reihe, am Tablet mit content-visibility; der Ring bleibt ganz
    await page.click('js:[...document.querySelectorAll(".stat-tabs button")].find(e => e.innerText === "Ich")');
    await page.waitFor('[...document.querySelectorAll(".stat-people .stat-avatar.live")].some(e => e.offsetParent)', 'Minuten mit Freunden');
    for (const [width, height] of [[420, 933], [1280, 800]]) {
      await page.resize(width, height, true);
      await page.run(() => document.documentElement.classList.add('touch'));
      await page.run(() => document.querySelector('.stat-people').scrollIntoView({ block: 'center' }));
      await page.still('.stat-people .stat-avatar');
      await shot(`minuten-${width}`);
      assert.deepEqual((await faces('.stat-people .stat-avatar')).bad, [], `Minuten mit Freunden bei ${width}`);
    }
  } finally {
    await closePage(page);
  }
});

test('Offline gehört, wieder online, Stopp schlägt fehl, nach Neustart genau einmal bestätigt', UI, async () => {
  const page = await browser.newPage();
  const calls = [];
  try {
    await page.fake('*/api/music/report/*', (url) => {
      calls.push(new URL(url).pathname.split('/').pop());
      return calls.length === 2 ? { raw: true, status: 502, body: { error: 'Aussetzer' } } : { ok: true };
    });
    await page.goto(stack.web);
    await settledHome(page);
    await page.waitFor('!!window.musikapp', 'Player bereit');
    await page.eval("import('/src/api.js').then(m => m.setReachable(false))");
    await page.run((itemId) => localStorage.setItem('musikapp.laterReports', JSON.stringify([{ itemId, positionMs: 180000, paused: false }])), IDS.stronger);
    await page.eval("import('/src/api.js').then(m => m.setReachable(true))");
    await page.waitFor("JSON.parse(localStorage.getItem('musikapp.laterReports'))[0]?.started", 'Start bestätigt');
    for (let i = 0; i < 50 && calls.length < 2; i++) await sleep(50);
    assert.deepEqual(calls, ['start', 'stop']);
    await page.reload();
    await page.waitFor("localStorage.getItem('musikapp.laterReports') === '[]'", 'Nachmeldung bestätigt');
    assert.deepEqual(calls, ['start', 'stop', 'stop']);
  } finally {
    await closePage(page);
  }
});

// Den Download vor dem Speichern abfangen, auch wenn erst noch ein PNG erzeugt wird.
async function savedImage(page, selector) {
  await page.run(() => document.addEventListener('click', function intercept(e) {
    if (!e.target.matches('a[download]')) return;
    e.preventDefault();
    window.savedCard = e.target.href;
    document.removeEventListener('click', intercept, true);
  }, true));
  await page.click(selector);
  await page.waitFor('!!window.savedCard', 'Bild gespeichert');
  return page.run(async () => {
    const blob = await (await fetch(window.savedCard)).blob();
    delete window.savedCard;
    const image = await createImageBitmap(blob);
    return [blob.type, image.width, image.height];
  });
}

async function checkPreview(page, selector, [width, height]) {
  await page.waitFor(`document.querySelector("${selector}")?.naturalWidth > 0`, 'Vorschau geladen');
  assert.deepEqual(await page.run((s) => {
    const img = document.querySelector(s);
    return [img.naturalWidth, img.naturalHeight];
  }, selector), [width, height]);
}

async function swipeAndTestShare(page, selector, expected) {
  const { x, y } = await page.center(selector);
  // Ziehen mit gedrückter Taste: ohne button: 'left' gilt die Bewegung als losgelassen und die Erfassung endet
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: y + 145, button: 'left', buttons: 1, clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: y + 70, button: 'left', buttons: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await checkPreview(page, '.wrapped-share[open] .ws-preview img', expected);
  await page.click('.ws-actions .ws-send');
  await checkPreview(page, '.ws-preview img', [1080, 1920]);
  await page.click('.ws-compose textarea');
  await page.cdp('Input.insertText', { text: 'Unser Song 🔥' });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End' });
  await page.click('.ws-head button[aria-label="Zurück"]');
  await page.click('.ws-actions .ws-send');
  await checkPreview(page, '.ws-preview img', [1080, 1920]);
  assert.equal(await page.eval('document.querySelector(".ws-compose textarea").value'), 'Unser Song 🔥');
  await page.click('.ws-head button[aria-label="Zurück"]');
  await page.waitFor('!!document.querySelector(".ws-actions")', 'Zurück zur Speicheransicht');
  await checkPreview(page, '.ws-preview img', expected);
  assert.deepEqual(await savedImage(page, '.ws-actions button:first-child'), ['image/png', ...expected]);
  await page.waitFor('!document.querySelector(".wrapped-share")', 'Nach Speichern wieder im Rückblick');
  assert.ok(await page.eval(`document.querySelector("${selector}")?.getBoundingClientRect().height > 0`));
}

test('Woche und Monat zeigen nur belegte Karten, gleiche Aufnahmen zählen gemeinsam', UI, async () => {
  const page = await browser.newPage({ width: 1280, height: 720 });
  await fakeLastfm(page);
  const item = { Id: IDS.stronger, Name: 'Ein Song', Artists: ['Eine Band'], AlbumArtist: 'Eine Band', Album: 'Album', AlbumId: IDS.graduation, ArtistItems: [{ Id: IDS.kanye, Name: 'Eine Band' }], AlbumArtists: [{ Id: IDS.kanye, Name: 'Eine Band' }], RunTimeTicks: 2100000000, ImageTags: {} };
  const topTracks = [{ item, plays: 4 }, { item: { ...item, Id: IDS.hellsBells }, plays: 3 }];
  await page.fake('*/api/music/stats*', (url) => ({
    range: new URL(url).searchParams.get('range'), days: 7, seconds: url.includes('range=lastWeek') ? 3600 : 1470, plays: 7, tracks: 1, activeDays: 1,
    perDay: [], heat: [], topTracks, topArtists: [], topAlbums: [{ name: 'Album', artist: 'Eine Band', plays: 7, hasImage: false }],
  }));
  try {
    await openStats(page);
    const result = await page.eval(`import('/src/StatStory.jsx').then(m => m.storyInfo('week', {topTracks: ${JSON.stringify(topTracks)}}).tracks.map(t => t.plays))`);
    assert.deepEqual(result, [7]);
    for (const period of ['Woche', 'Monat']) {
      if (period === 'Monat') await pickRange(page, 'Monat');
      const title = period === 'Monat' ? 'Monatsrückblick' : 'Wochenrückblick';
      await page.waitFor(`document.querySelector(".story-entry strong")?.textContent === "${title}"`, period + ' gezeichnet');
      await page.click('.story-entry');
      await page.waitFor('!!document.querySelector(".story-stage canvas")', period + ' geöffnet');
      // Auftakt, Minuten, Song, Album, Übersicht: Uhr, Künstler und Ranglisten haben hier keine Daten
      assert.equal(await page.eval('document.querySelectorAll(".story-progress li").length'), 5);
      assert.ok(await page.run(() => {
        const stage = document.querySelector('.story-stage').getBoundingClientRect();
        return stage.height > 600 && stage.top >= 0 && stage.bottom <= innerHeight;
      }));
      const label = "document.querySelector('.story-stage canvas')?.getAttribute('aria-label')";
      const key = (name) => page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name });
      if (period === 'Woche') {
        await page.click('.story-period button:first-child');
        await page.waitFor(`document.querySelector(".story-period button")?.ariaPressed === "true" && !!${label}`, 'Laufende Woche');
        const { x, y } = await page.center('.story-stage canvas');
        await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1 });
        await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 85, y, buttons: 1 });
        await page.waitFor('document.querySelector(".story-stage canvas").style.transform.includes("translateX(-")', 'Karte folgt dem Finger');
        await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x - 85, y, button: 'left' });
        await page.waitFor(`${label}?.includes("25 Minuten")`, 'Laufende Woche, Minuten');
        await key('Home');
        await page.click('.story-period button:last-child');
        await page.waitFor(`document.querySelector(".story-period button:last-child")?.ariaPressed === "true" && !!${label}`, 'Letzte volle Woche');
        await key('ArrowRight');
        await page.waitFor(`${label}?.includes("1 Stunde")`, 'Letzte volle Woche, Minuten');
      }
      // Die laufende Szene wechselt das Format, auch im angehaltenen Zustand.
      await page.click('.story-row [aria-label="Anhalten"]');
      const current = await page.eval(label);
      for (const [width, height] of [[1280, 720], [820, 1080], [1024, 700]]) {
        await page.resize(width, height);
        await page.waitFor(`(() => {
          const canvas = document.querySelector('.story-stage canvas');
          return ${width > height ? 'canvas.width > canvas.height' : 'canvas.width < canvas.height'};
        })()`, 'Leinwand nach Größenwechsel');
        const layout = await page.run(() => {
          const stage = document.querySelector('.story-stage');
          const canvas = stage.querySelector('canvas');
          return [stage.clientWidth, stage.clientHeight, canvas.clientWidth, canvas.clientHeight, canvas.width / canvas.height];
        });
        if (width > height) assert.deepEqual(layout.slice(0, 4), [width, height, width, height]);
        else assert.ok(Math.abs(layout[0] / layout[1] - 9 / 16) < 0.002);
        assert.ok(Math.abs(layout[4] - layout[2] / layout[3]) < 0.01);
        assert.equal(await page.eval(label), current);
      }
      await page.resize(1280, 720);
      const beforeShare = await page.eval(label);
      await swipeAndTestShare(page, '.story-stage canvas', [1920, 1080]);
      assert.equal(await page.eval(label), beforeShare);
      await key('End');
      await page.waitFor('!!document.querySelector(".story-foot")', 'Übersicht angesprungen');
      await key('ArrowLeft');
      await page.waitFor(`${label}?.includes("Dein Top-Album, Album, Eine Band, 7 Mal")`, 'Album ohne Cover');
      await key('End');
      await page.waitFor('!!document.querySelector(".story-foot")', 'Zurück zur Übersicht');
      assert.deepEqual(await savedImage(page, '.story-foot button'), ['image/png', 1920, 1080]);
      // Gleiche Aufnahmen zählen zusammen
      assert.match(await page.eval(label), /Ein Song, 7 Mal/);
      // Das gezeichnete Bild ist nicht leer und lässt sich auslesen, also auch speichern
      assert.ok(await page.run(() => {
        const canvas = document.querySelector('.story-stage canvas');
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        return new Set(data.filter((_, i) => i % 400 === 0)).size > 3;
      }));
      await page.click('.stat-story [aria-label="Schließen"]');
      await page.waitFor('!document.querySelector(".stat-story")', 'geschlossen');
    }
  } finally {
    await closePage(page);
  }
});

test('Jahr mit einem langen Songtitel, fehlendem Cover und reduzierter Bewegung', UI, async () => {
  const page = await browser.newPage({ width: 360, height: 640, mobile: true });
  const title = 'One More Night in the City (Extended Edition with a Very Long Unexpected Subtitle)';
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.fake('*/api/lastfm/status*', () => ({ connected: true, username: 'testfm' }));
  await page.fake('*/api/lastfm/overview*', () => ({ artists: [], tracks: [], albums: [], plays: 0, recent: [], totals: {} }));
  await page.fake('*/api/music/stats*', (url) => ({
    range: new URL(url).searchParams.get('range'), plays: 1, seconds: 60, tracks: 1, days: 365, activeDays: 1,
    perDay: [{ date: new Date().toISOString().slice(0, 10), seconds: 60 }], heat: [], topAlbums: [], topArtists: [],
    topTracks: [{ plays: 1, item: { Id: IDS.stronger, Name: title, AlbumArtist: 'Eine Band', Album: 'Album',
      AlbumId: IDS.graduation, Artists: ['Eine Band'], ArtistItems: [], AlbumArtists: [], RunTimeTicks: 600000000, ImageTags: {} } }],
  }));
  try {
    await page.goto(stack.web);
    await settledHome(page);
    await page.click('button[aria-label="Menü öffnen"]');
    await page.click('js:[...document.querySelectorAll(".phone-menu-links button")].find(e => e.innerText.trim() === "Statistik")');
    await page.waitFor('!!document.querySelector(".stats .stats-head")', 'Statistik');
    await pickRange(page, 'Jahr');
    await page.click('.recap-year');
    await page.waitFor('!!document.querySelector(".recap-controls [aria-label=Fortsetzen]")', 'Manuell starten');
    assert.equal(await page.eval('document.querySelectorAll(".recap-progress li").length'), 4);
    await page.click('.recap-tap');
    await page.waitFor('document.querySelector(".recap-dial .recap-name")?.innerText === "Minute"', 'Eine Minute');
    await page.click('.recap-tap');
    await page.waitFor('!!document.querySelector(".recap-ranking .cover-empty")', 'Ersatzbild');
    await swipeAndTestShare(page, '.recap-tap', [1080, 1920]);
    assert.equal(await text(page, '.recap-ranking h2'), title);
    assert.ok(await page.eval('document.querySelector(".recap-content").scrollWidth <= 360'));
    await page.click('.recap-tap');
    await page.waitFor('!!document.querySelector(".recap-export button:enabled")', 'Poster ohne Künstler');
    await page.click('.recap-preview');
    await page.waitFor('!!document.querySelector(".recap-poster[open]")', 'Poster offen');
    await page.run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })));
    assert.equal(await page.eval('document.querySelector(".recap-stage").dataset.slide'), 'summary');
  } finally {
    await closePage(page);
  }
});
