// Handy: Leiste unten klappt beim Scrollen ein, Symbole oben rechts stehen in einer Flucht
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startAll, sleep, UI } from './helpers.mjs';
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

const HIDDEN = `document.querySelector('.shell').classList.contains('nav-hidden')`;
const scroll = async (...tops) => {
  for (const top of tops) {
    await phone.eval(`document.querySelector('.page-wrap').scrollTop = ${top}`);
    await sleep(60);
  }
};

test('Handy: Leiste unten klappt beim Herunterscrollen ein und kommt beim Hochscrollen wieder', UI, async () => {
  await scroll(60, 120, 180);
  await phone.waitFor(HIDDEN, 'Leiste eingeklappt');
  await phone.waitFor(`document.querySelector('.bottom-nav').getBoundingClientRect().top >= innerHeight - 1`, 'Leiste unter dem Bildrand');
  await scroll(150, 120);
  await phone.waitFor(`!${HIDDEN}`, 'Leiste wieder da');
  // Ein Sprung (Zurück an die alte Stelle) ist kein Wischen
  await scroll(0, 3000);
  await sleep(200);
  assert.equal(await phone.eval(HIDDEN), false);
  await scroll(0);
});

test('Handy: Symbole oben rechts sind gleich groß und enden an derselben Kante', UI, async () => {
  const rows = await phone.run(() => ['.music-head', '.lib-bar'].map((row) => [...document.querySelectorAll(`${row} > .icon-btn svg`)].map((icon) => {
    const { width, right } = icon.getBoundingClientRect();
    return { width, right };
  })));
  assert.deepEqual(rows.map((row) => row.length), [2, 1]);
  assert.equal(new Set(rows.flat().map((icon) => icon.width)).size, 1);
  assert.ok(Math.abs(rows[0].at(-1).right - rows[1].at(-1).right) < 1, JSON.stringify(rows));
});

// Was oben stehen bleibt, liegt auf einem Streifen in der Farbe der Seite: kein Kasten, und kein Inhalt scheint durch
const strip = () => phone.run(() => {
  const wrap = document.querySelector('.page-wrap');
  const heads = [...document.querySelectorAll('.music-head, .search-chips')].filter((e) => e.offsetParent);
  const before = getComputedStyle(wrap, '::before');
  return {
    heads: heads.map((e) => { const { backgroundColor, boxShadow } = getComputedStyle(e); return `${backgroundColor} ${boxShadow}`; }),
    bottom: Math.max(...heads.map((e) => e.getBoundingClientRect().bottom)) - wrap.getBoundingClientRect().top,
    solid: parseFloat(before.height) - parseFloat(before.getPropertyValue('--edge-fade')),
    opacity: before.opacity,
    sameTint: before.backgroundImage === getComputedStyle(wrap).backgroundImage && before.backgroundImage !== 'none',
    attachment: getComputedStyle(wrap).backgroundAttachment,
  };
});
const CLEAR = 'rgba(0, 0, 0, 0) none';

test('Handy: Profilbild der Bibliothek und Suchfeld stehen beim Scrollen ohne Kasten auf dem Verlauf', UI, async () => {
  const check = (seen, count) => {
    assert.deepEqual(seen.heads, Array(count).fill(CLEAR));
    assert.ok(Math.abs(seen.solid - seen.bottom) <= 1, JSON.stringify(seen));
    assert.deepEqual([seen.opacity, seen.sameTint, seen.attachment], ['1', true, 'scroll']);
  };
  await scroll(0, 500);
  await sleep(200);
  check(await strip(), 1);
  // In der Bibliothek bleibt nur das Profilbild, Kategorien und Titel sind weg
  const left = () => phone.run(() => {
    const seen = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().bottom > 0).length;
    return [seen('.music-head > .profile-btn'), seen('.music-head > :is(.head-title, .icon-btn)'), seen('.music .tabs.shelf')];
  });
  assert.deepEqual(await left(), [1, 0, 0]);
  await scroll(0);
  await sleep(200);
  assert.deepEqual(await left(), [1, 3, 1]);
  await phone.waitFor(`!${HIDDEN}`, 'Leiste da');
  await phone.tap('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Suche"))');
  await phone.waitFor(`!!document.querySelector('.music-head .search input')`, 'Suchfeld');
  await phone.run(() => {
    const input = document.querySelector('.music-head .search input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'a');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await phone.waitFor(`!!document.querySelector('.search-chips')`, 'Treffer', 15000);
  await scroll(0, 200);
  await sleep(200);
  check(await strip(), 2);
});
