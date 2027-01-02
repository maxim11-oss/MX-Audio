// Handy: Ordner nach dem Scrollen, Farben in den Einstellungen, Hinweis, Leiste unten, Kopf des Profils, Anhängen im Chat
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startAll, sleep, UI } from './helpers.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

let stack, browser, stopAll, phone;
const TOP = `document.querySelector('.page-wrap').scrollTop`;
const folder = `[...document.querySelectorAll('.lib-row .card')].find((e) => e.textContent.includes('Unterwegs'))`;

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

test('Handy: Ordner öffnet oben mit vollem Kopf, die Bibliothek steht danach an ihrer alten Stelle', UI, async () => {
  for (let i = 0; i < 3; i += 1) {
    await phone.eval(`${folder}.scrollIntoView({ block: 'center' })`);
    await sleep(200);
  }
  const from = await phone.eval(TOP);
  assert.ok(from > 100, `gescrollt: ${from}`);
  await phone.eval(`${folder}.click()`);
  await phone.waitFor(`!!document.querySelector('.lib-folder-head')`, 'Ordner offen');
  await phone.waitFor(`getComputedStyle(document.querySelector('.music-head .head-title')).opacity > 0.9 && ${TOP} <= 1`, 'Titel sichtbar, Seite oben', 3000);
  await phone.tap('button[aria-label="Zurück zur Bibliothek"]');
  await phone.waitFor(`!document.querySelector('.lib-folder-head') && Math.abs(${TOP} - ${from}) <= 2`, 'alte Stelle', 3000);
  await phone.eval(`${TOP} = 0`);
});

test('Handy: Hinweis ist so breit wie der Mini-Player und steht über der Leiste unten', UI, async () => {
  await phone.eval(`import('/src/toast.js').then((m) => m.notice('Zu „Lieblingstitel“ und „Sommer 2026“ hinzugefügt', 4000))`);
  await sleep(500);
  const box = await phone.run(() => {
    const { left, right, bottom } = document.querySelector('.notice-toast.show').getBoundingClientRect();
    return { left, right: innerWidth - right, gap: document.querySelector('.bottom-nav').getBoundingClientRect().top - bottom };
  });
  assert.deepEqual([box.left, box.right], [8, 8]);
  assert.ok(box.gap >= 0 && box.gap < 24, JSON.stringify(box));
});

test('Handy: hinter Symbolen und Namen der Leiste unten ist der Verlauf deckend', UI, async () => {
  const solid = await phone.run(() => {
    const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
    const label = [...document.querySelectorAll('.bottom-nav button')].at(0).getBoundingClientRect();
    const image = getComputedStyle(document.querySelector('.bottom-nav'), '::before').backgroundImage;
    return { image, height: nav.bottom - label.top };
  });
  assert.match(solid.image, /^linear-gradient\(to top, rgb\(0, 0, 0\) /);
});

test('Handy: Akzentfarben stehen nebeneinander', UI, async () => {
  await phone.tap('.profile-btn');
  await phone.tap(`js:[...document.querySelectorAll('.phone-menu-links button')].find((e) => e.textContent.trim() === 'Einstellungen')`);
  await phone.waitFor(`document.querySelectorAll('dialog.settings .set-accent').length > 3`, 'Farben');
  const tops = await phone.run(() => [...document.querySelectorAll('dialog.settings .set-accent:not(.set-accent-auto)')].map((e) => Math.round(e.getBoundingClientRect().top)));
  assert.equal(new Set(tops).size, 1, JSON.stringify(tops));
});

// Der Stil allein, ohne Chat mit einem Freund: Das Suchfeld darf die freie Höhe nicht nehmen, sie gehört den Treffern
test('Handy: Im Blatt „Anhängen“ bekommen die Treffer die Höhe, nicht das Suchfeld', UI, async () => {
  const size = await phone.run(async () => {
    await import('/src/social.css');
    const host = document.createElement('div');
    host.innerHTML = '<div class="soc-attach-sheet"><div class="soc-pick"><label class="search soc-pick-search"><input class="bare" type="search"></label><div class="soc-pick-list"></div></div></div>';
    document.body.append(host);
    const height = (s) => host.querySelector(s).getBoundingClientRect().height;
    const found = { field: height('.soc-pick-search'), list: height('.soc-pick-list') };
    host.remove();
    return found;
  });
  assert.ok(size.field >= 40 && size.field < 60 && size.list > 300, JSON.stringify(size));
});
