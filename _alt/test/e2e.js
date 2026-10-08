const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const path = require('path');
const fs = require('fs');
const { start } = require('./mock-jellyfin');
const assert = require('assert');

(async () => {
  const { srv, log, playlists } = await start(18096);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-web-security'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push('console: ' + m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../src/index.html'));

  // Login falsch
  await page.fill('#lgServer', 'http://127.0.0.1:18096');
  await page.fill('#lgUser', 'mamix');
  await page.fill('#lgPass', 'falsch');
  await page.click('#lgBtn');
  await page.waitForFunction(() => document.querySelector('#lgErr').textContent.includes('falsch'));
  // Login richtig
  await page.fill('#lgPass', 'pw');
  await page.click('#lgBtn');
  await page.waitForSelector('.album');
  assert.strictEqual(await page.locator('.album').count(), 4);
  assert((await page.textContent('#plList')).includes('Fokus'));
  await page.screenshot({ path: 'shot-library.png' });

  // Album oeffnen und zurueck
  await page.click('.album >> nth=0');
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 1);
  await page.click('[data-a=goAll] >> nth=0');
  await page.waitForSelector('.album');

  // Ganze Bibliothek abspielen, dann weiter zu Paper Moons (synced lyrics)
  await page.click('[data-a=playView]');
  await page.waitForFunction(() => document.querySelector('#npTitle').textContent === 'Glasshouse Summer');
  await page.click('[data-a=next]');
  await page.waitForFunction(() => window.__app.engine.el.currentTime > 0.5, null, { timeout: 8000 });
  assert.strictEqual(await page.textContent('#npTitle'), 'Paper Moons');
  assert(await page.evaluate(() => window.__app.engine.ctx && window.__app.engine.ctx.state === 'running'), 'AudioContext laeuft');
  const hue1 = await page.evaluate(() => document.documentElement.style.getPropertyValue('--h'));
  console.log('hue paper moons', hue1);
  assert(+hue1 > 10 && +hue1 < 40, 'Farbe aus Cover: ' + hue1);

  // Warteschlange
  assert((await page.textContent('#rightp')).includes('Slow Orbit'));
  await page.click('[data-a=qremove] >> nth=0');

  // Lyrics
  await page.click('#btnLyrics');
  await page.waitForSelector('.lyr-track .ly');
  assert.strictEqual(await page.locator('.lyr-track .ly').count(), 4);
  await page.click('.ly >> nth=2'); // seek to 60s? track is 20s long -> clamps
  await page.click('[data-a=openBig]');
  await page.waitForSelector('#big .ly');
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'shot-lyrics-big.png' });
  await page.click('[data-a=closeBig]');

  // Unsynced + naechster Titel
  await page.fill('#q', 'glasshouse');
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 1);
  await page.click('.row:nth-of-type(1)');
  await page.waitForFunction(() => document.querySelector('#npTitle').textContent === 'Glasshouse Summer');
  await page.waitForSelector('.lyr-plain');
  // Keine Lyrics
  await page.fill('#q', 'static bloom');
  await page.waitForFunction(() => document.querySelector('.row .rt').textContent === 'Static Bloom');
  await page.click('.row:nth-of-type(1)');
  await page.waitForFunction(() => document.querySelector('#rightp').textContent.includes('Keine Songtexte'));

  // EQ
  await page.click('#btnEq');
  await page.waitForSelector('input.v');
  await page.click('[data-a=preset][data-n=Bass]');
  const g0 = await page.evaluate(() => window.__app.engine.filters[0].gain.value);
  assert.strictEqual(g0, 8);
  await page.locator('input.v').nth(5).evaluate((el) => { el.value = 10; el.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.strictEqual(await page.evaluate(() => window.__app.engine.filters[5].gain.value), 10);
  await page.screenshot({ path: 'shot-eq.png' });

  // Suche
  await page.fill('#q', 'orbit');
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 1);

  // Playlist oeffnen
  await page.click('[data-a=openList][data-id=p1]');
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 2);

  // CSV-Import
  await page.click('[data-a=openImport]');
  const csv = '"Track Name","Album Name","Artist Name(s)"\n"Paper Moons","Seven Windows","Kiri Vale"\n"Slow Orbit (Remastered)","Small Gravity","Eli Rowan"\n"Midnight Receipts","X","Orchid Lane"\n';
  fs.writeFileSync('imp.csv', csv);
  await page.setInputFiles('#impFile', 'imp.csv');
  await page.waitForSelector('#impName');
  assert((await page.textContent('#modal')).includes('2 gefunden · 1 nicht vorhanden'));
  await page.screenshot({ path: 'shot-import.png' });
  await page.click('[data-a=impCreate]');
  await page.waitForFunction(() => document.querySelector('#modal').hidden);
  await page.waitForFunction(() => document.querySelector('#plList').textContent.includes('imp'));
  assert.deepStrictEqual(playlists[1].ids.sort(), ['t2', 't4']);
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 2);

  await page.screenshot({ path: 'shot-final.png' });
  console.log('errors:', errors);
  await browser.close();
  srv.close();
  if (errors.length) process.exit(1);
  console.log('e2e ok');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
