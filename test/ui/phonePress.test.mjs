import test from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';

test('Handy-Menü blendet Zeigerfokus aus, zeigt Tastaturfokus und gleitet vor der Navigation hinaus', { skip }, async () => {
  const stack = await startStack();
  const browser = await launchBrowser();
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
    await phone.click(`js:${settingsButton}`);
    assert.ok(await phone.eval(`!!document.querySelector('${menu}[data-dismissing]') && !document.querySelector('dialog.settings[open]')`));
    await phone.waitFor(`!document.querySelector('${menu}') && !!document.querySelector('dialog.settings[open]')`);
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
    await android.tap(`${sheet} .prof-top button`);
    assert.ok(await android.eval(`!!document.querySelector('${sheet}[data-dismissing]')`));
    await android.waitFor(`!document.querySelector('${sheet}')`);
  } finally {
    await browser.close();
    await stack.stop();
  }
});
