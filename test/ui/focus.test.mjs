// Fokus beim Öffnen und Verlassen einer Detailseite (Befund 4): Per Tastatur geöffnetes Album legt den Fokus auf
// seine Überschrift, Zurück bringt ihn auf die Karte; mit der Maus bleibt der Fokus unangetastet.
// Teststand wie checklist.test.mjs. Aufruf: node --test test/ui/focus.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
let stack;
let browser;
let pc;

before(async () => {
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
  pc = await browser.newPage();
  await pc.resize(1400, 900, false);
  await pc.goto(stack.web);
  await pc.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 30000);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

const CARD = `[...document.querySelectorAll(".card")].find((e) => e.innerText.split("\\n")[0] === "Graduation")`;
const ACTIVE = `(() => { const a = document.activeElement; return { tag: a.tagName, text: a.innerText?.split('\\n')[0] || '' }; })()`;

test('Album per Tastatur öffnen: Fokus auf der Überschrift, Zurück: Fokus auf der Karte', { skip }, async () => {
  // Eine Taste vorweg, damit der Browser die Bedienung als Tastatur wertet (:focus-visible)
  await pc.waitFor(`!!(${CARD})`, 'Karte Graduation', 30000);
  await pc.press('Shift');
  await pc.eval(`(${CARD}).focus()`);
  await pc.press('Enter');
  await pc.waitFor(`document.activeElement.tagName === 'H1' && document.activeElement.innerText.trim() === 'Graduation'`, 'Fokus auf der Überschrift');
  assert.equal(await pc.eval(`document.activeElement.tabIndex`), -1);
  await pc.eval('history.back()');
  await pc.waitFor(`(${CARD}) === document.activeElement`, 'Fokus zurück auf der Karte');
});

test('Album mit der Maus öffnen: Fokus wandert nicht auf die Überschrift', { skip }, async () => {
  await new Promise((resolve) => setTimeout(resolve, 600));
  await pc.eval('document.activeElement.blur()');
  await pc.click(`js:${CARD}`);
  await pc.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Graduation')`, 'Albumseite');
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.notEqual((await pc.eval(ACTIVE)).tag, 'H1');
  await pc.eval('history.back()');
  await pc.waitFor(`(${CARD}) === document.activeElement`, 'Fokus zurück auf der Karte');
});

// Schalter per Tastatur (Gutachten Design H1): Die Leertaste legt einen fokussierten Schalter um und startet nicht
// die Wiedergabe; nach einem Mausklick bliebe sie Play/Pause (dafür gibt es den Leertasten-Test in checklist).
test('Einstellungen: Leertaste legt einen Schalter mit Tastaturfokus um', { skip }, async () => {
  await pc.goto(`${stack.web}#settings`);
  await pc.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, bubbles: true }))`);
  // Seit „Einstellungen neu“ (0.10.18) öffnet zuerst „Konto und Server“ ohne Schalter: Wiedergabe wählen
  const PLAYBACK = `[...document.querySelectorAll('.set-nav button')].find((b) => b.innerText.trim() === 'Wiedergabe und Klang')`;
  await pc.waitFor(`!!(${PLAYBACK})`, 'Bereich Wiedergabe', 30000);
  await pc.eval(`(${PLAYBACK}).click()`);
  const SWITCH = `document.querySelector('input.switch[type=checkbox]')`;
  await pc.waitFor(`!!${SWITCH}`, 'Schalter in den Einstellungen', 30000);
  await pc.press('Shift');
  await pc.eval(`${SWITCH}.focus()`);
  const before = await pc.eval(`${SWITCH}.checked`);
  await pc.press('Space');
  await pc.waitFor(`${SWITCH}.checked === ${!before}`, 'Schalter umgelegt');
  assert.equal(await pc.eval(`document.activeElement === ${SWITCH}`), true);
});
