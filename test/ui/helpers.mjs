// Gemeinsames der Oberflächentests: Zustände, auf die gewartet wird, und die Handgriffe, die viele Tests brauchen.
// Grundsatz: auf den echten Zustand warten statt eine feste Zeit. page.click/tap warten selbst, bis das Element steht und
// nichts darüber liegt (browser.mjs); eine feste Pause vor einem Klick ist also nie nötig. Feste Zeiten bleiben nur, wo
// geprüft wird, dass etwas NICHT passiert.
import assert from 'node:assert/strict';
import { findChromium, launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Zweites Argument von test(): ohne Chromium überspringen, und kein Test darf den Lauf für immer anhalten
export const UI = { skip: findChromium() ? false : 'Kein Chromium gefunden', timeout: 240_000 };

// Im Browser: Der Player hat zwei Decks (Überblenden); es zählt das, das gerade spielt
export const PLAYING = `[...document.querySelectorAll('audio')].some((a) => !a.paused)`;
export const PAUSED = `[...document.querySelectorAll('audio')].every((a) => a.paused)`;
export const playedFor = (seconds) => `[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > ${seconds})`;
// Seite mit dieser Überschrift ist zu sehen
export const heading = (name) => `[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === ${JSON.stringify(name)} && h.offsetParent)`;
// Karte (Album, Playlist) nach ihrer ersten Zeile
export const card = (name) => `[...document.querySelectorAll(".card")].find((e) => e.innerText.split("\\n")[0] === ${JSON.stringify(name)})`;
export const HOME = '!!document.querySelector(".track, .card")';

// Teststand und Browser für eine Datei oder einen Test; stop() räumt beides weg, auch wenn eins davon scheitert
export async function startAll({ stack: stackOptions, browser: browserOptions } = {}) {
  const [stack, browser] = await Promise.allSettled([startStack(stackOptions), launchBrowser(browserOptions)]);
  const stop = async () => {
    await Promise.allSettled([browser.value?.close(), stack.value?.stop()]);
  };
  const failed = [stack, browser].find((r) => r.status === 'rejected');
  if (failed) {
    await stop();
    throw failed.reason;
  }
  return { stack: stack.value, browser: browser.value, stop };
}

export const text = (page, selector = 'body') => page.run((s) => document.querySelector(s)?.innerText || '', selector);

// Das Deck, das spielt, sonst das mit der weitesten Stelle
export const audio = (page) => page.run(() => {
  const decks = [...document.querySelectorAll('audio')];
  const a = decks.find((x) => !x.paused) || decks.sort((x, y) => y.currentTime - x.currentTime)[0];
  return { paused: decks.every((x) => x.paused), time: a.currentTime, src: a.src };
});

// Startseite, deren erster Bildschirm steht (startGate.js): Ab da frischt sie ihre Listen auf und meldet sich bei MX Connect
export async function settledHome(page) {
  await page.waitFor('document.querySelectorAll(".card").length > 0', 'Startseite', 30000);
  await page.waitFor(`import('/src/startGate.js').then((m) => m.firstScreenReached())`, 'erster Bildschirm');
}

// Beim allerersten Start (leerer Speicher, also in jedem Test) nimmt die Startseite leere Mixe erst nach einer Prüfung weg.
// Dabei werden die übrigen größer und alles darunter rutscht: Ein Klick auf eine Karte oder Zeile ginge daneben.
export async function mixesChecked(page) {
  // „Quer durch“ wird als letzter geprüft (MIXES in Home.jsx)
  await page.waitFor(`'random' in JSON.parse(localStorage.getItem('musikapp.mixesFilled') || '{}')`, 'Mixe geprüft', 30000);
}

export async function openAlbum(page, web, name) {
  await page.goto(web);
  await mixesChecked(page);
  await page.click(`js:${card(name)}`);
  await page.waitFor(`${heading(name)} && document.querySelectorAll('.tracks .track').length > 0`, `Albumseite ${name}`);
}

// Großen Player öffnen
export async function openBig(page) {
  if (!(await page.run(() => Boolean(document.querySelector('dialog[open] .play-btn.big'))))) await page.click('footer.player .player-cover');
  await page.waitFor(`!!document.querySelector('dialog[open] .play-btn.big')`, 'großer Player offen');
  await page.still('dialog[open] .play-btn.big');
}

// Offene Fenster wie ein Mensch schließen (Esc), damit die Oberfläche es mitbekommt
export async function closeAll(page) {
  const open = () => page.run(() => document.querySelectorAll('dialog[open]').length);
  for (let i = 0, n = await open(); i < 5 && n > 0; i++) {
    await page.press('Escape');
    // Esc kann auch nur eine Seite im Fenster schließen (Warteschlange im großen Player): dann der nächste Druck
    await page.waitFor(`document.querySelectorAll('dialog[open]').length < ${n}`, 'Fenster zu', 1000).catch(() => {});
    n = await open();
  }
  assert.equal(await open(), 0, 'Fenster lässt sich mit Esc nicht schließen');
}

// Seite schließen: vorher anhalten und warten, bis der Dienst sie nicht mehr als spielend führt. Sonst steht sie dort noch
// eine Weile, und andere Seiten zeigen sie in der Leiste (MX Connect)
export async function closePage(page, stack) {
  if (await page.run(() => [...document.querySelectorAll('audio')].some((a) => !a.paused)).catch(() => false)) {
    await page.click('footer.player .play-btn').catch(() => {});
    await page.waitFor(PAUSED, 'angehalten', 5000).catch(() => {});
    const id = await page.eval(`import('/src/devices.js').then((m) => m.deviceId)`).catch(() => null);
    const end = Date.now() + 5000;
    while (id && Date.now() < end && (await stack.service.get('alice', '/devices?self=aufraeumen')).body.devices?.some((d) => d.id === id && d.playing)) await sleep(50);
  }
  await page.close();
}
