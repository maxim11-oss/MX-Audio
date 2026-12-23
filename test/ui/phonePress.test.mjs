import test from 'node:test';
import assert from 'node:assert/strict';
import { sleep, startAll, UI } from './helpers.mjs';

// Warten, bis am window jemand dauerhaft auf dieses Ereignis hört
async function listening(page, type, ms = 15000) {
  const end = Date.now() + ms;
  const objectGroup = 'listener-probe';
  const { result } = await page.cdp('Runtime.evaluate', { expression: 'window', objectGroup });
  try {
    for (;;) {
      const { listeners } = await page.cdp('DOMDebugger.getEventListeners', { objectId: result.objectId });
      if (listeners.some((l) => l.type === type && l.once === false)) return;
      if (Date.now() > end) throw new Error(`Zeitüberschreitung: kein dauerhafter Listener für ${type}`);
      await sleep(50);
    }
  } finally {
    await page.cdp('Runtime.releaseObjectGroup', { objectGroup });
  }
}

// Vor dem Tippen einhängen, danach auswerten: Hat sich das Fenster gleitend geschlossen (data-dismissing), und stand das
// nächste (other) dabei noch nicht offen? Das Gleiten dauert nur Sekundenbruchteile, ein Blick danach käme unter Last zu spät
const watchLeaving = (page, selector, other = null) => page.run((s, o) => {
  window.__left = null;
  const look = () => {
    if (window.__left === null && document.querySelector(`${s}[data-dismissing]`)) window.__left = !(o && document.querySelector(o));
  };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-dismissing', 'open'] });
}, selector, other);

test('Handy-Menü blendet Zeigerfokus aus, zeigt Tastaturfokus und gleitet vor der Navigation hinaus', UI, async () => {
  const { stack, browser, stop } = await startAll();
  try {
    const phone = await browser.newPage({ width: 412, height: 890, mobile: false });
    await phone.goto(stack.web);
    await phone.click('.profile-btn');
    const menu = 'dialog.phone-menu[open]';
    await phone.waitFor(`getComputedStyle(document.querySelector('${menu}')).transform === "matrix(1, 0, 0, 1, 0, 0)"`);
    assert.equal(await phone.eval('getComputedStyle(document.activeElement).outlineStyle'), 'none');

    const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
    await phone.cdp('Input.dispatchKeyEvent', { ...tab, type: 'rawKeyDown' });
    await phone.cdp('Input.dispatchKeyEvent', { ...tab, type: 'keyUp' });
    assert.ok(await phone.eval(`document.activeElement.closest('${menu}') && getComputedStyle(document.activeElement).outlineStyle === 'solid'`));

    const settingsButton = `[...document.querySelectorAll('.phone-menu-links button')].find(e => e.textContent.trim() === 'Einstellungen')`;
    await phone.hover(`js:${settingsButton}`);
    await phone.mouseDown();
    await phone.waitFor(`${settingsButton}.matches(':active')`);
    await phone.waitFor(`getComputedStyle(${settingsButton}).backgroundColor !== 'rgba(0, 0, 0, 0)'`);
    await phone.mouseUp();
    await watchLeaving(phone, menu, 'dialog.settings[open]');
    await phone.click(`js:${settingsButton}`);
    await phone.waitFor(`!document.querySelector('${menu}') && !!document.querySelector('dialog.settings[open]')`);
    assert.equal(await phone.eval('window.__left'), true, 'Menü gleitet hinaus, bevor die Einstellungen aufgehen');
    assert.equal(await phone.eval('getComputedStyle(document.activeElement).outlineStyle'), 'none');
    await phone.press('Escape');
    await phone.waitFor('!document.querySelector("dialog.settings[open]")');
    const android = await browser.newPage({ width: 412, height: 890, mobile: true });
    await android.goto(stack.web);
    await android.tap('.profile-btn');
    await android.waitFor(`getComputedStyle(document.querySelector('${menu}')).transform === "matrix(1, 0, 0, 1, 0, 0)"`);
    assert.equal(await android.eval('getComputedStyle(document.activeElement).outlineStyle'), 'none');
    await android.tap('.phone-menu-profile');
    await android.waitFor(`!document.querySelector('${menu}')`);
    const sheet = 'dialog.soc-sheet[open]';
    await android.waitFor(`!!document.querySelector('${sheet} .prof-top button')`);
    await android.waitFor(`getComputedStyle(document.querySelector('${sheet}')).transform === 'none'`);
    await watchLeaving(android, sheet);
    await android.tap(`${sheet} .prof-top button`);
    await android.waitFor(`!document.querySelector('${sheet}')`);
    assert.equal(await android.eval('window.__left'), true, 'Profil gleitet hinaus');
  } finally {
    await stop();
  }
});

test('Playlist-Suche hat nach einem Tipp keinen Rahmen und per Tab genau einen', UI, async () => {
  const { stack, browser, stop } = await startAll();
  try {
    const phone = await browser.newPage({ width: 412, height: 890, mobile: true });
    await phone.goto(stack.web);
    await phone.tap(`js:[...document.querySelectorAll('.quick-tile')].find(tile => tile.textContent.trim() === 'RAP')`);
    await phone.waitFor(`getComputedStyle(document.querySelector('.view-playlist')).opacity === "1"`);
    // Erst tippen, wenn AddSongs selbst zuhört. Deferred hört vorher nur einmal und lädt den Dialog nach.
    await listening(phone, 'app:playlist-add-songs');
    // Am Handy steht „Titel hinzufügen“ im Menü der Playlist
    await phone.tap('.view-playlist .actions button[aria-label="Weitere Aktionen"]');
    await phone.tap(`js:[...document.querySelectorAll('.sheet [role="menuitem"]')].find((row) => row.textContent === 'Titel hinzufügen')`);
    const field = 'dialog.pl-add[open] .pl-search input[type="search"]';
    await phone.tap(field);
    await phone.waitFor(`document.activeElement === document.querySelector('${field}')`, 'Suchfeld hat den Fokus');
    const focusStyle = () => phone.run((selector) => {
      const field = document.querySelector(selector);
      const inner = getComputedStyle(field);
      return {
        focused: document.activeElement === field,
        inner: inner.outlineStyle,
        border: inner.borderTopWidth,
        outer: getComputedStyle(field.parentElement).outlineStyle,
      };
    }, field);
    assert.deepEqual(await focusStyle(), { focused: true, inner: 'none', border: '0px', outer: 'none' });
    await phone.press('Space');
    assert.deepEqual(await focusStyle(), { focused: true, inner: 'none', border: '0px', outer: 'none' });

    for (const modifiers of [8, 0]) {
      const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers };
      await phone.cdp('Input.dispatchKeyEvent', { ...tab, type: 'rawKeyDown' });
      await phone.cdp('Input.dispatchKeyEvent', { ...tab, type: 'keyUp' });
    }
    assert.deepEqual(await focusStyle(), { focused: true, inner: 'none', border: '0px', outer: 'solid' });
  } finally {
    await stop();
  }
});
