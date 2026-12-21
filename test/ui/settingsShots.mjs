// Bildschirmfotos der Einstellungen am PC: jeder Bereich einmal, dazu die Suche.
// Aufruf: SHOTS=/pfad/zum/ordner node test/ui/settingsShots.mjs
import { newDevice, shot, startStack, launchBrowser, sleep, closePage } from './dnaProbe.mjs';

const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
try {
  const page = await newDevice(browser, stack, 'pc', { width: 1440, height: 900, mobile: false, cpu: 1 });
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.waitFor('!!document.querySelector(".track")', 'Start', 30000);
  // FAKE_UPDATE=ready|downloading: tut so, als liefe das Programmfenster mit einem Update (nur für die Bilder)
  if (process.env.FAKE_UPDATE) {
    const fake = {
      available: true, version: '0.10.21', platform: 'linux', canAutostart: true, autostart: true, background: true, icon: 'standard',
      discord: { enabled: false, clientId: '', status: 'off' }, remote: { enabled: false, link: null, qr: null },
      update: { state: process.env.FAKE_UPDATE, version: '1.0.0', percent: 64, error: null, notes: ['Einstellungen am PC neu: Bereiche mit kurzer Beschreibung, Gruppen statt langer Liste.', 'Playlist-Ordner: Playlists in Ordnern sortieren.', 'Jam: mit Freunden gemeinsam hören.', 'Android Auto: Bibliothek und Steuerung im Auto.'] },
    };
    await page.eval(`(() => { const real = window.fetch; const fake = ${JSON.stringify(JSON.stringify(fake))}; window.fetch = (url, opts) => String(url).includes('/api/desktop') && !String(url).includes('presence') ? Promise.resolve(new Response(fake, { headers: { 'Content-Type': 'application/json' } })) : real(url, opts); })()`);
  }
  await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, bubbles: true }))`);
  await page.waitFor(`!!document.querySelector('dialog.settings .set-nav button')`, 'Einstellungen', 30000);
  await sleep(800);
  const count = await page.eval(`document.querySelectorAll('dialog.settings .set-nav button').length`);
  for (let at = 0; at < count; at += 1) {
    const name = await page.eval(`document.querySelectorAll('dialog.settings .set-nav button')[${at}].innerText.trim().split('\\n')[0]`);
    await page.click(`js:document.querySelectorAll('dialog.settings .set-nav button')[${at}]`);
    await sleep(700);
    await shot(page, `pc-${String(at + 1).padStart(2, '0')}-${name.replace(/[^\wäöüÄÖÜß]+/g, '-')}`);
  }
  const input = `document.querySelector('dialog.settings input[type=search]')`;
  if (await page.eval(`!!${input}`)) {
    await page.eval(`(() => { const i = ${input}; i.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'farbe'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(700);
    await shot(page, 'pc-99-suche');
  }
  await closePage(page);
  // Handy: Einstellungen ganz unten (dort steht „Updates und Neues“ als letzter Bereich)
  const phone = await newDevice(browser, stack, 'handy', { width: 390, height: 844, mobile: true, cpu: 1 });
  await phone.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await phone.waitFor('!!document.querySelector(".track")', 'Start', 30000);
  await phone.click('.profile-btn');
  await sleep(1200);
  await phone.click(`js:[...document.querySelectorAll('.phone-menu-links button')].find(e => e.textContent.trim() === 'Einstellungen')`);
  await sleep(1500);
  if (await phone.eval(`!!document.querySelector('dialog.settings')`)) {
    await shot(phone, 'handy-1-oben');
    await phone.eval(`(() => { const b = [...document.querySelectorAll('dialog.settings .set-jump button')].pop(); b && b.click(); })()`);
    await sleep(1200);
    await shot(phone, 'handy-2-updates');
  } else console.error('Handy: Einstellungen nicht offen');
  await closePage(phone);
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
