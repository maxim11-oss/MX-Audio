// Spalte „Wiedergaben“ bei Aussetzern des Vergleichsdienstes (Maxim 8.12.: „manchmal werden die Wiedergaben nicht
// angezeigt“). Teststand wie checklist.test.mjs. Aufruf: node --test test/ui/plays.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let stack;
let browser;
let pc;

before(async () => {
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
  pc = await browser.newPage();
  await pc.goto(stack.web);
  await pc.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 30000);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

// Nur Zellen mit Zahl (title steht nur dann), davon die Zahl selbst
const SHOWN = `[...document.querySelectorAll('.tracks.dd-table .track-plays[title]')].map((e) => e.innerText.trim().split(/\\s/)[0].replace(/\\D/g, ''))`;

test('Wiedergaben: erst zwei Fehler, dann Zahlen; ein leerer Nachtrag wischt sie nicht weg', { skip }, async () => {
  let calls = 0;
  let mode = 'fail';
  let ids = [];
  await pc.fake('*/api/music/plays*', (url) => {
    calls++;
    ids = (new URL(url).searchParams.get('ids') || '').split(',').filter(Boolean);
    if (mode === 'fail' && calls <= 2) return { raw: true, status: 502, body: { error: 'Der Vergleichsdienst antwortet nicht.' } };
    if (mode === 'null') return { raw: true, status: 200, body: null };
    return Object.fromEntries(ids.map((id, i) => [id, 10 + i]));
  });
  // Breites Fenster: Tabellen-Ansicht wie bei Maxim (nur dort zeigt die Spalte ausschließlich die Zahlen des Dienstes)
  await pc.resize(1400, 900, false);
  await pc.goto(stack.web);
  await pc.click(`js:[...document.querySelectorAll(".card")].find((e) => e.innerText.split("\\n")[0] === "Graduation")`);
  // Auf die Tabelle selbst warten: Beim Seitenwechsel steht die Titelliste der Startseite noch kurz da
  await pc.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Graduation') && document.querySelectorAll('.tracks.dd-table .track').length > 0`, 'Albumseite mit Tabellen-Ansicht');
  // Ohne weitere Versuche bliebe die Spalte nach zwei Fehlern leer
  // Die Zahlen 10, 11, … liefert erst der dritte Versuch (vorher evtl. Gemerktes aus api.js)
  await pc.waitFor(`${SHOWN}[0] === '10'`, 'Zahlen nach zwei Fehlern', 15000);
  assert.ok(calls >= 3, `Versuche: ${calls}`);
  const before = await pc.run(new Function(`return ${SHOWN}`));
  // Ein Titel der Seite wurde gehört, der Dienst liefert danach nichts
  mode = 'null';
  await pc.run((id) => window.dispatchEvent(new CustomEvent('app:heard', { detail: { id } })), ids[0]);
  await sleep(9000);
  const after = await pc.run(new Function(`return ${SHOWN}`));
  assert.equal(after.length, before.length, 'Zahlen bleiben stehen: ' + JSON.stringify({ before, after }));
  assert.equal(after[0], String(Number(before[0]) + 1), 'gehörter Titel zeigt eins mehr');
  await pc.unfake('*/api/music/plays*');
});

// Maxim 9.12.: das Wer-wie-oft-Feld „geht schnell weg, obwohl man noch drauf ist“. Kleine Scroll- und
// Größen-Ereignisse (Finger zuckt, Systemleiste am Handy) lassen es stehen; erst wenn die Zahl wegrutscht, geht es zu.
test('Wer wie oft: bleibt bei kleinem Scrollen offen, schließt erst, wenn die Stelle wegrutscht', { skip }, async () => {
  await pc.fake('*/api/music/plays?*', (url) => {
    const ids = (new URL(url).searchParams.get('ids') || '').split(',').filter(Boolean);
    return Object.fromEntries(ids.map((id, i) => [id, 10 + i]));
  });
  await pc.fake('*/api/music/plays/who*', () => ({ total: 12, people: [{ id: 'a'.repeat(32), name: 'maxim', plays: 9, me: true }, { id: 'b'.repeat(32), name: 'Konstantin', plays: 3 }] }));
  await pc.resize(1400, 420, false);
  await pc.goto(stack.web);
  await pc.click(`js:[...document.querySelectorAll(".card")].find((e) => e.innerText.split("\\n")[0] === "Graduation")`);
  await pc.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Graduation') && [...document.querySelectorAll('.tracks.dd-table .track-plays[data-who]')].some((e) => e.getClientRects().length && e.getBoundingClientRect().top > 0)`, 'Zahlen in der Albumliste', 15000);
  // Die Zahl der dritten Zeile antippen; scrollbaren Vorfahren merken
  await pc.run(() => {
    const cell = [...document.querySelectorAll('.tracks.dd-table .track-plays[data-who]')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().top > 0)[0];
    if (!cell) throw new Error('Keine sichtbare Zahl gefunden');
    window.__cell = cell;
    let box = cell.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    window.__scroller = box || document.scrollingElement;
    cell.click();
  });
  await pc.waitFor(`!!document.querySelector('.plays-who') && document.querySelector('.plays-who').innerText.includes('Konstantin')`, 'Feld offen');
  // Kleines Zucken und eine Größenänderung ohne andere Breite (Systemleiste)
  await pc.run(() => { window.__scroller.scrollTop += 4; window.dispatchEvent(new Event('resize')); });
  await sleep(300);
  assert.ok(await pc.eval(`!!document.querySelector('.plays-who')`), 'nach 4 px Scrollen noch offen');
  // Richtig scrollen: die Zahl rutscht weg, das Feld geht zu
  const moved = await pc.run(() => { const t0 = window.__cell.getBoundingClientRect().top; window.__scroller.scrollTop += 200; return t0 - window.__cell.getBoundingClientRect().top; });
  assert.ok(moved >= 24, `Zahl ist um ${moved} px gerutscht`);
  await pc.waitFor(`!document.querySelector('.plays-who')`, 'Feld nach Wegscrollen zu', 3000);
  await pc.unfake('*/api/music/plays/who*');
  await pc.unfake('*/api/music/plays?*');
});
