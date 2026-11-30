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
