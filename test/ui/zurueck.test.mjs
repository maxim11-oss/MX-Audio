// Handy: Beim Zurückwischen folgt die Seite dem Finger (backMotion.js). Die Geste kommt hier direkt statt von Android.
// BILDER=/ordner legt Bilder der einzelnen Schritte ab.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startAll, sleep, openBig, UI } from './helpers.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

let stack, browser, stopAll, phone;

before(async () => {
  if (UI.skip) return;
  const data = installBigLibrary();
  ({ stack, browser, stop: stopAll } = await startAll());
  await seedAccount(stack, data);
  phone = await browser.newPage({ width: 393, height: 873, mobile: true });
  await phone.goto(stack.web);
  await phone.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
  await phone.waitFor(`document.querySelectorAll('.lib-row').length > 5`, 'Bibliothek', 30000);
});
after(async () => { await stopAll?.(); });

const motion = (call) => phone.eval(`import('/src/backMotion.js').then((m) => { m.${call}; })`);
const shot = (name) => process.env.BILDER && phone.screenshot(`${process.env.BILDER}/${name}.png`);
const stand = () => phone.run(() => ({
  top: Math.round(document.querySelector('.page-wrap').scrollTop),
  depth: history.state?.musicDepth || 0,
  view: document.querySelector(".music > [class^='view-']")?.className || '',
  heading: document.querySelector(".music > [class^='view-'] h1")?.innerText || '',
}));
const CLEAN = `!document.querySelector('.back-page, .back-shade, .platte, .back-head') && !document.documentElement.classList.contains('going-back')`;
const atDepth = (n) => phone.waitFor(`(history.state?.musicDepth || 0) === ${n} && ${CLEAN}`, `Ebene ${n}, aufgeräumt`);
const row = (sub) => `[...document.querySelectorAll('.lib-row')].find((r) => r.innerText.includes(${JSON.stringify(sub)}) && r.getBoundingClientRect().top > 150 && r.getBoundingClientRect().bottom < 650)`;
// Eine Zeile der gescrollten Bibliothek öffnen; liefert die Scrollstelle davor
async function openRow(sub, at = 300) {
  await phone.eval(`document.querySelector('.page-wrap').scrollTop = ${at}`);
  await phone.waitFor(`!!${row(sub)}`, `Zeile ${sub}`);
  await sleep(150);
  const { top } = await stand();
  await phone.eval(`(() => { const r = ${row(sub)}; const b = r.matches('button') ? r : r.querySelector('button'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.click(); })()`);
  await phone.waitFor(`history.state?.musicDepth === 1 && !!document.querySelector(".music > [class^='view-'] h1") && !document.querySelector('.platte')`, 'Seite offen');
  await sleep(300);
  return top;
}

test('Abbrechen legt die Seite zurück, samt Element und Scrollstelle', UI, async () => {
  await openRow('Album');
  await phone.eval(`document.querySelector('.page-wrap').scrollTop = 120; document.querySelector(".music > [class^='view-']").merker = 1`);
  await sleep(150);
  const before = await stand();
  await shot('1-album');
  const head = await phone.eval(`document.querySelector(".music > [class^='view-'] h1").getBoundingClientRect().top`);
  await motion(`dragBack(0.0001, 'left')`);
  const pinned = await phone.eval(`document.querySelector(".back-page h1").getBoundingClientRect().top`);
  assert.ok(Math.abs(pinned - head) < 1.5, `Seite springt beim Greifen: ${head} → ${pinned}`);
  await motion(`dragBack(0.7, 'left')`);
  await sleep(100);
  await shot('2-ziehen');
  assert.ok(await phone.eval(`!!document.querySelector('.lib-row').offsetParent`), 'Bibliothek liegt dahinter');
  assert.equal(await phone.eval(`getComputedStyle(document.querySelector('.back-page .dd-bar')).visibility`), 'hidden', 'Titelleiste erscheint beim Ziehen');
  await motion('cancelBack()');
  await atDepth(1);
  assert.deepEqual(await stand(), before);
  assert.equal(await phone.eval(`document.querySelector(".music > [class^='view-']").merker`), 1);
  await phone.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
  await motion(`slideBack() || history.back()`);
  await atDepth(0);
});

for (const [kind, top] of [['Künstler', 60], ['Künstler', 700], ['Album', 500], ['Playlist', 0]]) test(`Beim Greifen springt nichts: ${kind}, ${top} px gescrollt`, UI, async () => {
  await openRow(kind, kind === 'Playlist' ? 0 : 300);
  await phone.eval(`document.querySelector('.page-wrap').scrollTop = ${top}`);
  await sleep(400);
  const places = (root) => phone.run((r) => [...document.querySelectorAll(`${r} h1, ${r} .track, ${r} .dd-bar.on strong`)].filter((e) => getComputedStyle(e).visibility !== 'hidden').slice(0, 12).map((e) => Math.round(e.getBoundingClientRect().top)), root);
  const before = await places(".music > [class^='view-']");
  const arrow = (root) => phone.eval(`document.querySelector('${root} > .music-head button').getBoundingClientRect().top`);
  const arrowBefore = await arrow('.music');
  await motion(`dragBack(0.0001, 'left')`);
  await sleep(120);
  const held = await places('.back-page');
  assert.equal(held.length, before.length);
  assert.ok(Math.abs((await arrow('.back-page')) - arrowBefore) <= 1, 'Pfeil springt');
  held.forEach((y, i) => assert.ok(Math.abs(y - before[i]) <= 1, `${before} → ${held}`));
  await motion(`dragBack(0.5, 'left')`);
  await sleep(80);
  await shot(`6-${kind}-${top}`);
  await motion('commitBack(() => {})');
  await atDepth(0);
});

test('Loslassen führt an die alte Stelle, das Cover fliegt heim', UI, async () => {
  const top = await openRow('Album');
  await motion(`dragBack(0.7, 'right')`);
  await motion('commitBack(() => {})');
  assert.ok(await phone.eval(`!!document.querySelector('.platte')`), 'Cover fliegt');
  await sleep(110);
  await shot('3-heimflug');
  await atDepth(0);
  const now = await stand();
  assert.equal(now.view, '');
  assert.ok(Math.abs(now.top - top) <= 2, `${top} → ${now.top}`);
  assert.equal(await phone.eval(`[...document.querySelectorAll('.lib-row *')].filter((e) => e.style.visibility === 'hidden').length`), 0);
});

test('Zwei Ebenen: Taste gleitet je eine zurück, zweimal schnell geht zwei zurück', UI, async () => {
  const top = await openRow('Künstler');
  const deeper = async () => {
    await phone.waitFor(`!!document.querySelector('.view-artist .card')`, 'Album beim Künstler');
    await phone.eval(`document.querySelector('.view-artist .card').click()`);
    await phone.waitFor(`history.state?.musicDepth === 2 && !document.querySelector('.view-artist') && !document.querySelector('.platte')`, 'zweite Ebene');
    await sleep(300);
  };
  const artist = (await stand()).heading;
  await deeper();
  await motion(`dragBack(0.6, 'left')`);
  await sleep(300);
  await shot('4-zwei-ebenen');
  await motion('commitBack(() => {})');
  await atDepth(1);
  assert.equal((await stand()).heading, artist);
  await deeper();
  await motion(`dragBack(0.6, 'left')`);
  await motion('commitBack(() => {})');
  await motion('commitBack(() => m.slideBack() || history.back())');
  await atDepth(0);
  assert.ok(Math.abs((await stand()).top - top) <= 2);
});

test('Pfeil oben lässt die Künstlerseite weggleiten', UI, async () => {
  await openRow('Künstler');
  await phone.eval(`document.querySelector('.music-head [aria-label="Zurück"]').click()`);
  assert.ok(await phone.eval(`!!document.querySelector('.back-page')`), 'gleitet');
  await atDepth(0);
});

test('Kommt beim Weggleiten etwas dazwischen, steht die Seite wieder sichtbar da', UI, async () => {
  await openRow('Künstler');
  await motion('slideBack()');
  await sleep(60);
  await motion('stopBack()');
  await sleep(400);
  assert.equal((await stand()).depth, 1);
  assert.deepEqual(await phone.run(() => { const s = getComputedStyle(document.querySelector('.view-artist')); return [s.opacity, s.transform, s.position]; }), ['1', 'none', 'relative']);
  await motion('slideBack()');
  await atDepth(0);
});

test('Großer Player folgt dem Finger, federt zurück und schließt', UI, async () => {
  await openRow('Album');
  await phone.waitFor(`!!document.querySelector('.tracks .track')`, 'Titel');
  await phone.eval(`document.querySelector('.tracks .track').click()`);
  await phone.waitFor(`!!document.querySelector('footer.player .player-cover')`, 'Leiste');
  await openBig(phone);
  await motion(`dragBack(0.7, 'left')`);
  await sleep(100);
  await shot('5-player');
  assert.ok(await phone.eval(`Number(document.querySelector('dialog.np').style.scale) < 0.95`));
  await motion('cancelBack()');
  await sleep(350);
  assert.equal(await phone.eval(`document.querySelector('dialog.np').style.scale`), '');
  await motion(`dragBack(0.7, 'left')`);
  await phone.eval(`import('/src/backMotion.js').then((m) => m.commitBack(() => document.querySelector('dialog.np').dispatchEvent(new Event('cancel', { cancelable: true }))))`);
  await phone.waitFor(`!document.querySelector('dialog.np[open]')`, 'Player zu');
  assert.equal((await stand()).depth, 1);
});
