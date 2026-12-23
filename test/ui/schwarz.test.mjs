// Der Grund der App ist reines Schwarz, auch wenn ein Titel eine Coverfarbe setzt (0.10.24 machte ihn grau)
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { launchBrowser, newDevice, sleep, startStack } from './dnaProbe.mjs';

const stack = await startStack({ buildDir: process.env.BUILD || null });
let browser;
after(async () => {
  try {
    await browser?.close();
  } finally {
    await stack.stop();
  }
});

test('Grund, Seitenleiste, Inhalt und Player-Leiste bleiben am PC mit Coverfarbe schwarz', async () => {
  browser = await launchBrowser();
  const page = await newDevice(browser, stack, 'pc', { width: 1280, height: 800, mobile: false, cpu: 1 });
  await page.waitFor('!!document.querySelector(".track")', 'Start', 30000);
  await page.dblclick('js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Hells Bells"))');
  await sleep(1500);
  const seen = await page.eval(`(() => ({
    cover: getComputedStyle(document.documentElement).getPropertyValue('--cover-ambient').trim(),
    colors: Object.fromEntries(['body', '.side', '.stage', 'footer.player'].map((s) => [s, getComputedStyle(document.querySelector(s)).backgroundColor])),
  }))()`);
  assert.ok(seen.cover, 'Ohne Coverfarbe sagt der Test nichts aus');
  for (const [name, color] of Object.entries(seen.colors)) assert.equal(color, 'rgb(0, 0, 0)', name);
});
