// Lange Listen: Im Dokument stehen nur die Zeilen um das Bild, und trotzdem stimmen Ende, Zurück, Pfeiltasten, Auswahl,
// Suche in der Liste, Entfernen, Buchstabenleiste und das Ziehen in der Warteschlange.
// Aufruf: node --test test/ui/langeListen.test.mjs   (BUILD=/gebaute/oberfläche wahlweise)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PAGE = '.page-wrap';
let stack;
let browser;
let pc;
let phone;

const ready = async (page) => {
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(stack.web);
  await page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 40000);
};
before(async () => {
  if (skip) return;
  const data = installBigLibrary({ albums: 400, longList: 900, songs: 1000 });
  stack = await startStack({ buildDir: process.env.BUILD || null });
  await seedAccount(stack, data);
  browser = await launchBrowser();
  pc = await browser.newPage();
  await ready(pc);
  await pc.waitFor(`document.querySelector('.side-lib')?.scrollHeight > 400 * 40`, 'Bibliothek', 30000);
  phone = await browser.newPage({ width: 390, height: 844, mobile: true });
  await ready(phone);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

// Erste Zeile, die unter dem oberen Rand ganz zu sehen ist, und wie viele Zeilen im Bild fehlen
const view = (page) =>
  page.run((sel) => {
    const box = document.querySelector(sel).getBoundingClientRect();
    const rows = [...document.querySelectorAll('.tracks li')].map((li) => [li, li.getBoundingClientRect()]).filter(([, r]) => r.bottom > box.top + 150 && r.top < box.bottom - 100);
    return { first: Number(rows.find(([li]) => li.dataset.row)?.[0].dataset.row ?? -1), gaps: rows.filter(([li]) => 'gap' in li.dataset).length, top: Math.round(document.querySelector(sel).scrollTop), rows: document.querySelectorAll('.tracks .track').length };
  }, PAGE);
const scrollTo = async (page, top, sel = PAGE) => {
  await page.run((s, t) => { document.querySelector(s).scrollTop = t; }, sel, top);
  await sleep(250);
};
const openList = async (page) => {
  await page.click(`js:[...document.querySelectorAll('.lib-row .card')].find((e) => e.offsetParent && e.textContent.includes('Nachtfahrt') && e.textContent.includes('Playlist'))`);
  await page.waitFor(`document.querySelectorAll('.view-playlist .tracks .track').length >= 20`, 'Playlist', 20000);
  await sleep(600);
};
const key = async (page, name, code, modifiers = 0) => {
  for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code, modifiers });
  await sleep(120);
};
const focusedRow = (page) => page.run(() => Number(document.activeElement.closest('li')?.dataset.row ?? -1));

test('PC: nur ein Ausschnitt steht im Dokument, jede Stelle ist sofort da', { skip }, async () => {
  await openList(pc);
  const start = await view(pc);
  assert.ok(start.rows < 80, `${start.rows} Zeilen`);
  for (const top of [20000, 45000, 5000, 1e9, 0]) {
    await scrollTo(pc, top);
    const now = await view(pc);
    assert.equal(now.gaps, 0, `Lücke im Bild bei ${top}`);
    assert.ok(now.rows < 130, `${now.rows} Zeilen bei ${top}`);
  }
  // Der Sprung zeichnet noch im selben Bild
  const missing = await pc.eval(`new Promise((done) => { const el = document.querySelector('${PAGE}'); el.scrollTop = 30000; requestAnimationFrame(() => { const y = el.getBoundingClientRect(); done([...document.querySelectorAll('.tracks li[data-gap]')].filter((li) => { const r = li.getBoundingClientRect(); return r.bottom > y.top && r.top < y.bottom; }).length); }); })`);
  assert.equal(missing, 0);
});

test('PC: Zurück führt an dieselbe Zeile', { skip }, async () => {
  await scrollTo(pc, 31000);
  const before = await view(pc);
  assert.ok(before.first > 300);
  await pc.run((row) => document.querySelector(`.tracks li[data-row="${row}"] .track-album .row-link`).dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'mouse' })), before.first + 2);
  await pc.waitFor(`!!document.querySelector('.view-album h1')`, 'Album', 15000);
  await sleep(500);
  await pc.eval('history.back()');
  await pc.waitFor(`!!document.querySelector('.view-playlist .tracks .track')`, 'Playlist', 15000);
  await sleep(1200);
  const now = await view(pc);
  assert.equal(now.first, before.first);
  assert.ok(Math.abs(now.top - before.top) < 3, `${before.top} → ${now.top}`);
  assert.equal(now.gaps, 0);
});

test('PC: Pfeiltasten, Pos1, Ende und Mehrfachauswahl über das Fenster hinaus', { skip }, async () => {
  await scrollTo(pc, 0);
  await pc.run(() => document.querySelector('.tracks li[data-row="0"] button.track').focus());
  for (let i = 0; i < 3; i++) await key(pc, 'ArrowDown', 40);
  assert.equal(await focusedRow(pc), 3);
  await key(pc, 'End', 35);
  assert.equal(await focusedRow(pc), 899);
  assert.equal((await view(pc)).gaps, 0);
  await key(pc, 'ArrowUp', 38);
  assert.equal(await focusedRow(pc), 898);
  await key(pc, 'Home', 36);
  assert.equal(await focusedRow(pc), 0);
  // Der Fokus übersteht Scrollen mit dem Rad
  await scrollTo(pc, 30000);
  assert.equal(await focusedRow(pc), 0);
  await key(pc, 'ArrowDown', 40);
  assert.equal(await focusedRow(pc), 1);
  await sleep(200);
  assert.equal((await view(pc)).gaps, 0);
  // Umschalt+Ende wählt bis zum Schluss, die Leiste zählt alle
  await key(pc, 'End', 35, 8);
  assert.match(await pc.eval(`document.querySelector('.selection-bar').innerText`), /899 Titel/);
  await key(pc, 'Escape', 27);
  assert.equal(await pc.eval(`!!document.querySelector('.selection-bar')`), false);
  // Klick, weit scrollen, Umschalt+Klick
  await scrollTo(pc, 0);
  const click = (row, shiftKey) => pc.run((n, shift) => document.querySelector(`.tracks li[data-row="${n}"] button.track`).dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'mouse', shiftKey: shift })), row, shiftKey);
  await click(2, false);
  await scrollTo(pc, 30000);
  const to = (await view(pc)).first;
  await click(to, true);
  await sleep(200);
  assert.match(await pc.eval(`document.querySelector('.selection-bar').innerText`), new RegExp(`${to - 1} Titel`));
  await key(pc, 'Escape', 27);
});

test('PC: Suche in der Liste und Entfernen lassen die Stelle in Ruhe', { skip }, async () => {
  await pc.eval('document.activeElement.blur()');
  await scrollTo(pc, 30000);
  const before = await view(pc);
  await pc.run((row) => document.querySelector(`.tracks li[data-row="${row}"] button[popovertarget]`).click(), before.first + 1);
  await pc.click(`js:[...document.querySelectorAll('.tracks [role=menuitem]')].find((b) => b.textContent.includes('Aus dieser Playlist entfernen'))`);
  await pc.waitFor(`document.querySelector('.view-playlist .dd-meta').textContent.includes('899 Titel')`, 'entfernt', 10000);
  await sleep(400);
  const now = await view(pc);
  assert.ok(Math.abs(now.first - before.first) <= 1, `${before.first} → ${now.first}`);
  assert.equal(now.gaps, 0);
  // Suche: Treffer aus der ganzen Liste, danach wieder alles
  await scrollTo(pc, 0);
  const typed = (text) => pc.run((value) => { const input = document.querySelector('.view-playlist .bib-tools input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  if (!(await pc.eval(`!!document.querySelector('.view-playlist .bib-tools input')`))) await pc.click('.view-playlist .bib-tools button');
  await pc.waitFor(`!!document.querySelector('.view-playlist .bib-tools input')`, 'Suchfeld');
  await typed('Atlas');
  await sleep(400);
  const hits = await pc.eval(`[...document.querySelectorAll('.tracks .track')].slice(0, 20).map((t) => t.innerText)`);
  assert.ok(hits.length && hits.every((text) => text.includes('Atlas')));
  await typed('');
  await sleep(400);
  assert.equal((await view(pc)).gaps, 0);
  assert.ok(await pc.eval(`document.querySelector('${PAGE}').scrollHeight > 899 * 40`));
});

test('PC: Bibliothek in der Seitenleiste springt überallhin', { skip }, async () => {
  for (const top of [9000, 1e9, 0]) {
    await scrollTo(pc, top, '.side-lib');
    const state = await pc.eval(`(() => { const list = document.querySelector('.side-lib'); const box = list.getBoundingClientRect(); return { rows: list.querySelectorAll('.lib-row').length, gaps: [...list.children].filter((n) => 'gap' in n.dataset).filter((n) => { const r = n.getBoundingClientRect(); return r.bottom > box.top + 1 && r.top < box.bottom - 1; }).length }; })()`);
    assert.equal(state.gaps, 0, `Lücke bei ${top}`);
    assert.ok(state.rows < 140, `${state.rows} Zeilen`);
  }
});

test('PC: Warteschlange zeigt einen Ausschnitt, Ziehen und Entfernen treffen den richtigen Titel', { skip }, async () => {
  await scrollTo(pc, 0);
  await pc.dblclick('.tracks li[data-row="0"] .track-index');
  await pc.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`, 'spielt', 30000);
  await pc.eval(`[...document.querySelectorAll('audio')].forEach((a) => a.pause())`);
  await pc.click('footer.player button[aria-label*="arteschlange"]');
  await pc.waitFor(`document.querySelectorAll('.queue li').length > 20`, 'Schlange');
  await sleep(500);
  assert.ok((await pc.eval(`document.querySelectorAll('.queue li').length`)) < 100);
  await scrollTo(pc, 20000, '.queue-body');
  const names = () => pc.eval(`[...document.querySelectorAll('.queue li[data-q]')].filter((li) => li.getBoundingClientRect().top > 200).slice(0, 4).map((li) => [Number(li.dataset.q), li.querySelector('strong').textContent, li.querySelector('small').textContent].join('|'))`);
  const before = await names();
  assert.equal(before.length, 4);
  const [first, second, third] = before.map((row) => row.split('|'));
  // Den ersten auf den dritten ziehen: Er steht danach an dessen Platz
  await pc.run((a, b) => {
    const [from, to] = [a, b].map((q) => document.querySelector(`.queue li[data-q="${q}"]`));
    const data = new DataTransfer();
    for (const [node, type] of [[from, 'dragstart'], [to, 'dragover'], [to, 'drop'], [from, 'dragend']]) node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, first[0], third[0]);
  await sleep(400);
  const moved = (await names()).map((row) => row.split('|').slice(1).join('|'));
  assert.deepEqual(moved.slice(0, 3), [second, third, first].map((row) => row.slice(1).join('|')));
  await pc.run((q) => document.querySelector(`.queue li[data-q="${q}"] button[aria-label$="entfernen"]`).click(), first[0]);
  await sleep(400);
  assert.equal((await names())[0].split('|').slice(1).join('|'), third.slice(1).join('|'));
});

test('Handy: Bibliothek, Buchstabenleiste, Playlist und Zurück', { skip }, async () => {
  await phone.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
  await phone.waitFor(`document.querySelector('${PAGE}').scrollHeight > 400 * 60`, 'Bibliothek', 30000);
  assert.ok((await phone.eval(`document.querySelectorAll('.lib-row').length`)) < 100);
  await phone.tap('.lib-sort-btn');
  await phone.tap(`js:[...document.querySelectorAll('.view-choice')].find((b) => b.textContent.includes('Alphabetisch'))`);
  await phone.waitFor(`document.querySelectorAll('.alpha-rail span').length > 5`, 'Buchstabenleiste');
  await sleep(600);
  // Antippen springt genau auf den ersten Eintrag mit diesem Buchstaben
  await phone.tap(`js:[...document.querySelectorAll('.alpha-rail span')].find((s) => s.textContent === 'R')`);
  await sleep(500);
  const names = await phone.eval(`(() => { const rail = document.querySelector('${PAGE}').getBoundingClientRect().top; return [...document.querySelectorAll('.lib-row[data-row]')].map((r) => [r.getBoundingClientRect(), r.querySelector('strong').textContent]).filter(([r]) => r.bottom > rail + 4).slice(0, 3).map(([, t]) => t); })()`);
  assert.ok(names.some((name) => name.startsWith('R')), names.join(', '));
  await scrollTo(phone, 0);
  await phone.tap(`js:[...document.querySelectorAll('.lib-row .card')].find((e) => e.offsetParent && e.textContent.includes('Nachtfahrt') && e.textContent.includes('Playlist'))`);
  await phone.waitFor(`document.querySelectorAll('.view-playlist .tracks .track').length >= 20`, 'Playlist', 20000);
  await sleep(600);
  await scrollTo(phone, 25000);
  const before = await view(phone);
  assert.equal(before.gaps, 0);
  assert.ok(before.rows < 130);
  await phone.run((row) => document.querySelector(`.tracks li[data-row="${row}"] .row-link:last-of-type`).dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'mouse' })), before.first + 2);
  await phone.waitFor(`!document.querySelector('.view-playlist')`, 'andere Seite', 15000);
  await sleep(600);
  await phone.eval('history.back()');
  await phone.waitFor(`!!document.querySelector('.view-playlist .tracks .track')`, 'Playlist', 15000);
  await sleep(1200);
  const now = await view(phone);
  assert.equal(now.first, before.first);
  assert.ok(Math.abs(now.top - before.top) < 3, `${before.top} → ${now.top}`);
  assert.deepEqual([pc.errors, phone.errors], [[], []]);
});

// Kacheln im Raster: Jede steht in ihrer Spalte, auch wenn darüber nur ein Platzhalter liegt
const GRID = 'main .grid:not(.rows):has(> .lib-row)';
const tiles = (page) => page.run((sel, root) => {
  const box = document.querySelector(sel).getBoundingClientRect();
  const list = document.querySelector(root);
  const kids = [...list.children];
  const place = (n) => n.getBoundingClientRect();
  const cells = kids.filter((n) => 'row' in n.dataset);
  const lead = kids.findIndex((n) => 'row' in n.dataset || 'gap' in n.dataset);
  const css = getComputedStyle(list);
  const cols = css.gridTemplateColumns.split(' ').filter((t) => parseFloat(t) > 0).length;
  const step = parseFloat(css.gridTemplateColumns) + (parseFloat(css.columnGap) || 0);
  const left = Math.min(...cells.map((n) => place(n).left));
  return {
    cols,
    lead,
    dom: cells.length,
    wrong: cells.filter((n) => Math.round((place(n).left - left) / step) !== (lead + Number(n.dataset.row)) % cols).length,
    gaps: kids.filter((n) => 'gap' in n.dataset && place(n).bottom > box.top + 1 && place(n).top < box.bottom - 1).length,
    first: Number(cells.find((n) => place(n).bottom > box.top + 130)?.dataset.row ?? -1),
    top: Math.round(document.querySelector(sel).scrollTop)
  };
}, PAGE, GRID);

test('Handy: Bibliothek als Raster', { skip }, async () => {
  await phone.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
  await phone.waitFor(`!!document.querySelector('button[aria-label="Als Raster zeigen"]')`, 'Bibliothek', 15000);
  await phone.tap('button[aria-label="Als Raster zeigen"]');
  await phone.waitFor(`!!document.querySelector('${GRID}')`, 'Raster', 15000);
  await sleep(700);
  for (const top of [0, 6000, 15000, 1e9, 3000]) {
    await scrollTo(phone, top);
    const now = await tiles(phone);
    assert.ok(now.cols > 1, `${now.cols} Spalten`);
    assert.deepEqual([now.gaps, now.wrong], [0, 0], `Lücken und falsche Spalten bei ${top}`);
    assert.ok(now.dom >= 20 && now.dom < 130, `${now.dom} Kacheln bei ${top}`);
  }
  // Buchstabenleiste (der Test davor hat alphabetisch sortiert)
  await phone.tap(`js:[...document.querySelectorAll('.alpha-rail span')].find((s) => s.textContent === 'R')`);
  await sleep(500);
  const names = await phone.run((sel, root) => {
    const { top, bottom } = document.querySelector(sel).getBoundingClientRect();
    return [...document.querySelectorAll(`${root} > .lib-row[data-row]`)].filter((n) => n.getBoundingClientRect().bottom > top + 4 && n.getBoundingClientRect().top < bottom).slice(0, 6).map((n) => n.querySelector('strong').textContent);
  }, PAGE, GRID);
  assert.ok(names.some((name) => name.startsWith('R')), names.join(', '));
  assert.equal((await tiles(phone)).gaps, 0);
  // Zurück führt an dieselbe Kachel
  await scrollTo(phone, 9000);
  const before = await tiles(phone);
  await phone.run((sel) => document.querySelector(sel).click(), `${GRID} > [data-row="${before.first + 4}"] .card`);
  await phone.waitFor(`!!document.querySelector('.dd-head h1, .view-artist h1')`, 'Detailseite', 15000);
  await sleep(900);
  await phone.eval('history.back()');
  await phone.waitFor(`!!document.querySelector('${GRID}')`, 'Raster', 15000);
  await sleep(1500);
  const now = await tiles(phone);
  assert.equal(now.first, before.first);
  assert.ok(Math.abs(now.top - before.top) < 4, `${before.top} → ${now.top}`);
  // Eins mehr angeheftet: Alle folgenden Kacheln rücken eine Spalte weiter
  await scrollTo(phone, 0);
  const { lead } = await tiles(phone);
  await phone.run((sel) => document.querySelector(sel).click(), `${GRID} > [data-row="1"] .lib-row-menu`);
  await sleep(300);
  await phone.eval(`[...document.querySelectorAll('[role=menuitem]')].find((b) => b.offsetParent && b.textContent.trim() === 'Anheften').click()`);
  await sleep(900);
  for (const top of [0, 12000]) {
    await scrollTo(phone, top);
    const pinned = await tiles(phone);
    assert.deepEqual([pinned.lead, pinned.gaps, pinned.wrong], [lead + 1, 0, 0], `angeheftet, bei ${top}`);
  }
  assert.deepEqual(phone.errors, []);
});

// Nach dem Filtern gleiten die Einträge an ihren Platz. Wer währenddessen misst, bekam eine falsche Zeilenhöhe, und die
// Bibliothek war danach nur noch halb so lang. Nur mit Bewegung zu sehen, darum ist sie hier an.
test('Handy: Filtern und zurück lässt die Bibliothek gleich lang, als Raster und als Liste', { skip }, async () => {
  const chip = (text) => phone.run((t) => [...document.querySelectorAll('button[aria-pressed]')].find((b) => b.offsetParent && b.textContent.trim() === t).click(), text);
  const length = () => phone.eval(`document.querySelector('${PAGE}').scrollHeight`);
  await phone.media([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  for (const name of ['Raster', 'Liste']) {
    if (await phone.eval(`!!document.querySelector('button[aria-label="Als ${name} zeigen"]')`)) await phone.tap(`button[aria-label="Als ${name} zeigen"]`);
    await sleep(900);
    for (const top of [0, 7000]) {
      await scrollTo(phone, top);
      const before = await length();
      assert.ok(before > 10000, `${name}: ${before} px`);
      await chip('Künstler');
      await sleep(700);
      assert.ok((await length()) < 5000, `${name}: gefiltert`);
      await chip('Künstler');
      await sleep(700);
      const now = await length();
      assert.ok(Math.abs(now - before) < 5, `${name} bei ${top}: ${before} → ${now} px`);
    }
  }
  await phone.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  assert.deepEqual(phone.errors, []);
});
