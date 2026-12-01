// Prüfliste am echten Gerät (Status-Notiz, „für 0.9.68“): alles, was sich ohne echtes Gerät nachstellen lässt, als
// Oberflächentest. Läuft gegen den Wegwerf-Teststand (checklistStack.mjs: nachgebautes Jellyfin, Dienst, App-Server,
// Vite) mit kopflosem Chromium. Nie das echte Konto, nie der echte Server.
//
// Aufruf: npm run test:ui   (braucht Chromium; fehlt es, werden die Tests übersprungen)
// Dauer: rund drei Minuten. Die Tests bauen aufeinander auf (ein PC und später ein Handy und ein Tablet als Geräte).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Im Browser: Der Player hat zwei Decks (Überblenden); es zählt das, das gerade spielt
const PLAYING = `[...document.querySelectorAll('audio')].some((a) => !a.paused)`;
const PAUSED = `[...document.querySelectorAll('audio')].every((a) => a.paused)`;

let stack;
let browser;
let pc;

// Neues Gerät (eigener Browser-Kontext) mit festem Namen für MX Connect
async function device(name, options) {
  const page = await browser.newPage(options);
  await page.goto(stack.web);
  await page.run((n) => localStorage.setItem('musikapp.deviceName', n), name);
  await page.reload();
  await page.waitFor('!!document.querySelector(".track, .card")', `${name}: Startseite`, 30000);
  return page;
}

// Zur Startseite und einen Titel aus „Am häufigsten gehört“ abspielen (Doppelklick wie am PC)
async function playFromHome(page, title) {
  await page.goto(stack.web);
  const row = `js:[...document.querySelectorAll(".track")].find((e) => e.querySelector("strong, .track-title, span")?.closest(".track") && e.innerText.split("\\n").includes(${JSON.stringify(title)}))`;
  await page.dblclick(row);
  await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.3)`, `${title} spielt`);
}

// Das Deck, das spielt, sonst das mit der weitesten Stelle
const audio = (page) => page.run(() => {
  const decks = [...document.querySelectorAll('audio')];
  const a = decks.find((x) => !x.paused) || decks.sort((x, y) => y.currentTime - x.currentTime)[0];
  return { paused: decks.every((x) => x.paused), time: a.currentTime, src: a.src };
});
const text = (page, selector = 'body') => page.run((s) => document.querySelector(s)?.innerText || '', selector);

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
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
  pc = await device('PC');
});

after(async () => {
  await browser?.close();
  await stack?.stop();
});

test('Suche „kanye“: eigene Titel unter Songs, Chip „Alben“ da', { skip }, async () => {
  await pc.goto(stack.web);
  await pc.click('input[aria-label="Musik durchsuchen"]');
  await pc.type('kanye');
  await pc.waitFor(`[...document.querySelectorAll('h2')].some((h) => h.innerText === 'Songs')`, 'Abschnitt Songs');
  const result = await pc.run(() => {
    const songs = [...document.querySelectorAll('h2')].find((h) => h.innerText === 'Songs');
    const section = songs.closest('section') || songs.parentElement;
    return {
      songs: [...section.querySelectorAll('.track')].map((t) => t.innerText),
      chips: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()),
      top: document.querySelector('main')?.innerText.split('Top-Ergebnis')[1]?.slice(0, 40),
    };
  });
  // Jellyfin findet mit „kanye“ nur den Gasttitel; die eigenen Titel von Kanye West müssen trotzdem unter Songs stehen
  assert.ok(result.songs.some((s) => s.includes('Stronger')), `Songs: ${result.songs.join(' | ')}`);
  assert.ok(result.songs.some((s) => s.includes('Good Life')), `Songs: ${result.songs.join(' | ')}`);
  assert.ok(result.chips.includes('Alben'), `Chips: ${result.chips.slice(0, 12).join(', ')}`);
  assert.match(result.top, /Kanye West/);
});

test('PC: Leertaste pausiert auch nach Klick auf einen Knopf, im Suchfeld tippt sie ein Leerzeichen', { skip }, async () => {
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

test('Künstler nicht doppelt, jeder Name öffnet die richtige Seite', { skip }, async () => {
  await pc.goto(stack.web);
  await pc.waitFor('!!document.querySelector(".track")', 'Startseite');
  const line = await pc.run(() => [...document.querySelectorAll('.track')].find((t) => t.innerText.includes('Tag am Meer'))?.innerText);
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

// Album von der Startseite öffnen
async function openAlbum(page, name) {
  await page.goto(stack.web);
  await page.click(`js:[...document.querySelectorAll(".card")].find((e) => e.innerText.split("\\n")[0] === ${JSON.stringify(name)})`);
  await page.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === ${JSON.stringify(name)}) && document.querySelectorAll('.tracks .track').length > 0`, `Albumseite ${name}`);
  // Cover und Farbe kommen nach; erst klicken, wenn nichts mehr verrutscht
  await sleep(1000);
}

test('Warteschlange rechts beginnt mit „Aktueller Titel“, auch mitten in einem langen Album', { skip }, async () => {
  await openAlbum(pc, 'Lange Nacht');
  await pc.dblclick('js:[...document.querySelectorAll(".track")].find((e) => e.innerText.split("\\n").includes("Nachtlied 20"))');
  await pc.waitFor(`${PLAYING} && document.querySelector('footer.player')?.innerText.includes('Nachtlied 20')`, 'Nachtlied 20 spielt');
  await pc.click('footer.player button[aria-label="Warteschlange"]');
  await pc.waitFor(`[...document.querySelectorAll('h3')].some((h) => h.innerText === 'Aktueller Titel')`, 'Warteschlange offen');
  await sleep(800);
  const state = await pc.run(() => {
    const head = [...document.querySelectorAll('h3')].find((h) => h.innerText === 'Aktueller Titel');
    let box = head.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    const panel = box || head.closest('aside');
    const top = panel.getBoundingClientRect().top;
    return { scrollTop: box ? box.scrollTop : 0, headTop: head.getBoundingClientRect().top - top, first: panel.innerText.split('\n').filter(Boolean)[0], current: head.parentElement.innerText };
  });
  assert.equal(state.scrollTop, 0, 'Die Spalte darf nicht zum laufenden Titel weggescrollt sein');
  assert.ok(state.headTop >= 0, `„Aktueller Titel“ liegt oberhalb des sichtbaren Bereichs (${state.headTop})`);
  assert.match(state.current, /Nachtlied 20/);
});

test('PC, rechte Spalte: Künstlerkarte mit Bild, Name und drei Zeilen; Spalte scrollt bis „Als Nächstes“ (Fenster nicht maximiert)', { skip }, async () => {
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

test('Coverfarben: Schwarz-Weiß-Cover gibt grauen Kopf, helles Cover bleibt mit weißer Schrift lesbar', { skip }, async () => {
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
async function openStats(page) {
  await page.goto(stack.web);
  await page.click('button[aria-label="Konto und Menü"]');
  await page.click('js:[...document.querySelectorAll("[role=menuitem], [role=menu] button")].find((e) => e.innerText.trim() === "Statistik")');
  await page.waitFor('!!document.querySelector(".stat-chip-fm")', 'Statistik mit Last.fm-Schalter');
  await sleep(1500);
}

test('Statistik: Schalter „Last.fm“ wechselt die Ranglisten und bleibt nach Neustart; Kacheln gleich hoch, Minuten in einer Zeile', { skip }, async () => {
  const page = await browser.newPage();
  await fakeLastfm(page);
  await openStats(page);
  const chip = () => page.run(() => document.querySelector('.stat-chip-fm').getAttribute('aria-pressed'));
  const lastfmShown = () => page.run(() => document.querySelector('main').innerText.includes('Nur Bei Lastfm'));
  assert.equal(await chip(), 'true');
  assert.ok(await lastfmShown(), 'Mit Last.fm fehlt der Künstler, den nur Last.fm kennt');

  const tiles = await page.run(() => {
    // Je Reihe (.stat-tiles) alle Kacheln gleich hoch; die Minuten (.stat-big) in einer Zeile
    const rows = [...document.querySelectorAll('.stat-tiles')].map((row) => [...row.querySelectorAll('.stat-tile')].map((t) => Math.round(t.getBoundingClientRect().height)));
    const big = document.querySelector('.stat-tile .stat-big');
    return { rows, minutesLines: big ? Math.round(big.getBoundingClientRect().height / parseFloat(getComputedStyle(big).lineHeight)) : null };
  });
  assert.ok(tiles.rows.length > 0, 'keine Kacheln');
  for (const row of tiles.rows) assert.ok(row.every((h) => Math.abs(h - row[0]) <= 1), `Kacheln ungleich hoch: ${row.join(', ')}`);
  assert.equal(tiles.minutesLines, 1, 'Minuten brechen um');

  await page.click('.stat-chip-fm');
  await page.waitFor(`document.querySelector('.stat-chip-fm').getAttribute('aria-pressed') === 'false'`, 'Schalter aus');
  await page.waitFor(`!document.querySelector('main').innerText.includes('Nur Bei Lastfm')`, 'Ranglisten ohne Last.fm');

  // „Neustart“: Seite neu laden, die Wahl bleibt
  await openStats(page);
  assert.equal(await chip(), 'false');
  assert.equal(await lastfmShown(), false);
  await page.click('.stat-chip-fm');
  await page.waitFor(`document.querySelector('main').innerText.includes('Nur Bei Lastfm')`, 'wieder mit Last.fm');
  await openStats(page);
  assert.equal(await chip(), 'true');
  await page.close();
});

test('Profil eines Freundes: „Zuletzt gehört“ mit „vor …“ (nicht in der Zukunft), „Diesen Monat“ gefüllt', { skip }, async () => {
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
  await page.waitFor(`document.querySelector('section[aria-label="Diesen Monat"]')?.innerText.includes('Kanye West')`, 'Diesen Monat gefüllt');
  const recent = await text(page, 'section[aria-label="Zuletzt gehört"]');
  assert.match(recent, /Stronger[\s\S]*vor 5 Minuten/);
  assert.match(recent, /vor 2 Stunden/);
  assert.doesNotMatch(recent, /\bin \d/, 'Zeitangabe in der Zukunft');
  await page.close();
});

// Funkloch: Die Musik kommt nur tröpfchenweise (wie über Mobilfunk), dann reißt die Verbindung ab und Jellyfin ist für
// ein paar Sekunden nicht erreichbar
async function dropConnection(page, seconds) {
  stack.fake.fault.audio = 'down';
  stack.fake.cutStreams();
  // Erst läuft der Puffer leer, dann erkennt der Player nach 20 s den Hänger (STALL_MS in playTrouble.js)
  await page.waitFor(`document.body.innerText.includes('Neuer Versuch')`, '„Neuer Versuch …“ erscheint', 60000);
  if (seconds) setTimeout(() => (stack.fake.fault.audio = null), seconds * 1000);
}

test('Störung: nach kurzem Ausfall läuft die Musik an derselben Stelle weiter', { skip }, async () => {
  const page = await browser.newPage();
  stack.fake.fault.slow = 4;
  try {
    await playFromHome(page, 'Hells Bells');
    await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 3)`, '3 Sekunden gespielt', 20000);
    const before = (await audio(page)).time;
    await dropConnection(page, 4);
    const stalled = (await audio(page)).time;
    // Weiter geht es von selbst, an der Stelle des Abrisses, nicht von vorn
    await page.waitFor(`${PLAYING} && !document.body.innerText.includes('Neuer Versuch')`, 'spielt wieder', 45000);
    await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > ${stalled + 1})`, 'läuft weiter', 15000);
    const after = await audio(page);
    assert.ok(after.time >= before && after.time < stalled + 20, `Stelle vorher ${before.toFixed(1)} s, Abriss ${stalled.toFixed(1)} s, danach ${after.time.toFixed(1)} s`);
    assert.match(decodeURIComponent(after.src), new RegExp(IDS.hellsBells));
  } finally {
    stack.fake.fault.slow = false;
    stack.fake.fault.audio = null;
    await page.close();
  }
});

test('Störung: Pause während „Neuer Versuch …“ hält wirklich an', { skip }, async () => {
  const page = await browser.newPage();
  stack.fake.fault.slow = 4;
  try {
    await playFromHome(page, 'Back in Black');
    await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 4)`, '4 Sekunden gespielt', 20000);
    await dropConnection(page, 0);
    // Der Knopf zeigt während des Wartens „Pause“; ein Druck darauf muss den nächsten Versuch abbestellen
    await page.click('footer.player .play-btn');
    await page.waitFor(`document.querySelector('footer.player .play-btn').getAttribute('aria-label') === 'Abspielen'`, 'Knopf zeigt Abspielen');
    stack.fake.fault.audio = null;
    // Die Versuche kommen nach 1, 3 und 8 Sekunden: lange genug warten, dass einer hätte zuschlagen können
    await sleep(14000);
    const now = await audio(page);
    assert.equal(now.paused, true, 'Nach der Pause spielt die Musik von selbst wieder');
    assert.equal(await page.run(() => document.querySelector('footer.player .play-btn').getAttribute('aria-label')), 'Abspielen');
  } finally {
    stack.fake.fault.slow = false;
    stack.fake.fault.audio = null;
    await page.close();
  }
});
