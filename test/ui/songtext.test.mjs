// Songtext läuft mit, ruht beim eigenen Scrollen und kehrt zurück; Warteschlange lässt sich mit dem Griff umsortieren.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { mixesChecked } from './helpers.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
let stack, browser, phone;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Alle zwei Sekunden eine Zeile, ab Sekunde 40 ein Zwischenspiel bis 60
const lines = [...Array.from({ length: 20 }, (_, i) => ({ Start: i * 2e7, Text: `Zeile ${i + 1} mit etwas Text dahinter` })), { Start: 40e7, Text: '' }, { Start: 60e7, Text: 'Danach geht es weiter' }];

const audio = `[...document.querySelectorAll('audio')].find((a) => a.currentSrc && a.duration > 0)`;
const seek = (t) => phone.eval(`${audio}.currentTime = ${t}`);
const now = () => phone.eval(`document.querySelector('.np-lyrics [aria-current="true"]')?.innerText || ''`);
// Mitte der laufenden Zeile als Anteil der Feldhöhe
const where = () =>
  phone.eval(`(() => { const box = document.querySelector('.np-lyrics').getBoundingClientRect(); const r = document.querySelector('.np-lyrics [aria-current="true"]').getBoundingClientRect(); return (r.top + r.height / 2 - box.top) / box.height; })()`);
const touch = (type, x, y) => phone.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });

before(async () => {
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
  phone = await browser.newPage({ width: 390, height: 844, mobile: true, blocked: ['*/api/videos/*'] });
  await phone.fake('*/api/music/lyrics/*', () => ({ Lyrics: lines }));
  await phone.goto(stack.web);
  await mixesChecked(phone);
  await phone.dblclick(`js:[...document.querySelectorAll(".track")].find((e) => e.innerText.split("\\n").includes("Stronger"))`);
  await phone.waitFor('[...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0.3)');
  if (!(await phone.eval('!!document.querySelector("dialog.np[open]")'))) await phone.click('footer.player .player-cover');
  await phone.waitFor('!!document.querySelector(".np-live-hit")');
  await sleep(900);
  await phone.click('.np-live-hit');
  await phone.waitFor('!!document.querySelector(".lyrics-full .np-lyrics.timed")');
  await sleep(700);
});

after(async () => {
  await browser?.close();
  await stack?.stop();
});

test('Songtext: laufende Zeile bleibt auf ihrer Höhe', { skip }, async () => {
  await seek(20.3);
  await phone.waitFor(`document.querySelector('.np-lyrics [aria-current="true"]')?.innerText.startsWith('Zeile 11 ')`);
  await sleep(900);
  assert.ok(Math.abs((await where()) - 0.52) < 0.04, `Höhe ${await where()}`);
});

test('Songtext: eigenes Scrollen hält das Mitlaufen an, danach kehrt es zurück', { skip }, async () => {
  await touch('touchStart', 200, 500);
  for (let y = 490; y >= 250; y -= 20) await touch('touchMove', 200, y);
  await touch('touchEnd');
  await phone.waitFor(`'free' in document.querySelector('.np-lyrics').dataset`);
  const before = await now();
  const top = () => phone.eval(`document.querySelector('.np-lyrics').scrollTop`);
  await sleep(1000);
  const held = await top();
  await phone.waitFor(`document.querySelector('.np-lyrics [aria-current="true"]').innerText !== ${JSON.stringify(before)}`);
  assert.ok(Math.abs((await top()) - held) < 2, 'beim Lesen springt nichts');
  await phone.waitFor(`!('free' in document.querySelector('.np-lyrics').dataset)`, 'Rückkehr', 8000);
  await sleep(800);
  assert.ok(Math.abs((await where()) - 0.52) < 0.05, `Höhe ${await where()}`);
});

test('Songtext: Antippen springt an die Stelle, im Zwischenspiel stehen drei Punkte', { skip }, async () => {
  await phone.eval(`document.querySelectorAll('.np-lyrics .ly-line')[4].click()`);
  await phone.waitFor(`document.querySelector('.np-lyrics [aria-current="true"]')?.innerText.startsWith('Zeile 5 ')`);
  const at = await phone.eval(`${audio}.currentTime`);
  assert.ok(at >= 8 && at < 9.9, `Stelle ${at}`);
  await seek(50.5);
  await phone.waitFor(`!!document.querySelector('.ly-pause[aria-current="true"]')`);
  await sleep(600);
  const dots = await phone.eval(`[...document.querySelectorAll('.ly-pause[aria-current="true"] i')].map((d) => Number(getComputedStyle(d).opacity))`);
  assert.equal(dots.length, 3);
  assert.ok(dots[0] > 0.95 && dots[1] < 0.95 && dots[2] < 0.35, dots.join(' '));
});

test('Warteschlange: am Griff ziehen macht Platz und sortiert um', { skip }, async () => {
  await phone.click('.np-sheet-head .icon-btn');
  await sleep(600);
  await phone.tap('.np-extras-phone [aria-label="Warteschlange"]');
  await sleep(700);
  const names = () => phone.eval(`[...document.querySelectorAll('.np-queue .np-row strong')].map((e) => e.innerText)`);
  const list = await names();
  const grip = await phone.eval(`(() => { const r = document.querySelector('.np-queue .queue-grip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, h: document.querySelector('.np-queue li').offsetHeight }; })()`);
  await touch('touchStart', grip.x, grip.y);
  for (let i = 1; i <= 10; i++) await touch('touchMove', grip.x, grip.y + (grip.h * 2 * i) / 10);
  await phone.waitFor(`[...document.querySelectorAll('.np-queue li:not(.dragging)')].filter((li) => li.style.transform).length === 2`, 'zwei Zeilen machen Platz');
  await touch('touchEnd');
  await phone.waitFor(`document.querySelectorAll('.np-queue .np-row strong')[2].innerText === ${JSON.stringify(list[0])}`);
  assert.deepEqual((await names()).slice(0, 3), [list[1], list[2], list[0]]);
  await phone.waitFor(`!document.querySelector('.np-queue .dragging') && [...document.querySelectorAll('.np-queue li')].every((li) => !li.getAnimations().length)`);
  assert.deepEqual(phone.errors, []);
});
