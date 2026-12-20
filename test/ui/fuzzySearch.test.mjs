import test from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, findChromium } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';

test('Suche am Handy findet vertauschte Buchstaben, fehlende Zeichen und Tippfehler in Titeln und Alben', { skip }, async () => {
  const stack = await startStack();
  const browser = await launchBrowser();
  try {
    const phone = await browser.newPage({ width: 412, height: 890, mobile: true });
    await phone.goto(stack.web);
    await phone.tap(`js:[...document.querySelectorAll('.bottom-nav button')].find(b => b.textContent.trim() === 'Suche')`);
    const field = '.music-head input[type="search"]';
    const search = (term) => phone.run((selector, value) => {
      const input = document.querySelector(selector);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, field, term);
    for (const [term, expected] of [['Kayne West', 'Kanye West'], ['ACDC', 'AC/DC'], ['Stronnger', 'Stronger'], ['Graduaton', 'Graduation'], ['RAPP', 'RAP']]) {
      await search(term);
      await phone.waitFor(`document.querySelector('.top-result-main strong')?.textContent === ${JSON.stringify(expected)}`, `${term} findet ${expected}`);
      if (term === 'Kayne West') {
        assert.match(await phone.eval(`document.querySelector('.search-top .tracks')?.textContent || ''`), /Stronger/);
      }
    }
    await phone.eval('performance.clearResourceTimings()');
    await search('kanye');
    await phone.waitFor(`document.querySelector('.top-result-main strong')?.textContent === 'Kanye West'`);
    assert.equal(await phone.eval(`performance.getEntriesByType('resource').filter(entry => entry.name.includes('/music/search/fallback')).length`), 0);
  } finally {
    await browser.close();
    await stack.stop();
  }
});
