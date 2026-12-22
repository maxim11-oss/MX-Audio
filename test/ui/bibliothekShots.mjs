// Bildschirmfotos von Bibliothek, Ordnern, Playlists und „Zu Playlist hinzufügen“ für den Vorher/Nachher-Vergleich.
// Aufruf: SHOTS=/ordner [BUILD=/gebaute/oberflaeche] [NUR=handy|pc|tablet] [TEIL=regex] node test/ui/bibliothekShots.mjs
import { newDevice, shot, startStack, launchBrowser, sleep, SCROLLER } from './dnaProbe.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const data = installBigLibrary();
const stack = await startStack({ buildDir: process.env.BUILD || null });
await seedAccount(stack, data);
const browser = await launchBrowser();
const only = process.env.NUR?.split(',');
const part = process.env.TEIL ? new RegExp(process.env.TEIL) : null;
const VIEWS = { handy: { width: 390, height: 844, mobile: true }, pc: { width: 1280, height: 800, mobile: false }, tablet: { width: 1180, height: 820, mobile: true, tablet: true } };
const byText = (sel, text) => `js:[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.offsetParent && e.textContent.includes(${JSON.stringify(text)}))`;

try {
  for (const [device, view] of Object.entries(VIEWS)) {
    if (only && !only.includes(device)) continue;
    const page = await newDevice(browser, stack, device, { ...view, cpu: 1, media: [{ name: 'prefers-reduced-motion', value: process.env.BEWEGT ? 'no-preference' : 'reduce' }] });
    if (device === 'handy') await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    // Erst hinscrollen und zeichnen lassen: Zeilen außerhalb des Bildes haben nur eine geschätzte Höhe
    const press = async (target) => {
      await page.center(target);
      await sleep(150);
      return view.mobile ? page.tap(target) : page.click(target);
    };
    const scroll = (y) => page.eval(`document.querySelector(${JSON.stringify(SCROLLER)}).scrollTop = ${y}`);
    const step = async (name, fn) => {
      try {
        await fn();
        await sleep(1100);
        if (!part || part.test(name)) await shot(page, `${device}-${name}`);
      } catch (e) {
        console.error(`${device}-${name}: ${e.message.slice(0, 300)}`);
        await shot(page, `${device}-${name}-fehler`).catch(() => {});
      }
    };
    const home = async () => {
      await page.goto(stack.web);
      await page.waitFor('!!document.querySelector(".track, .card")', 'Start', 30000);
      if (device === 'handy') await press('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
      await page.waitFor(`document.querySelectorAll('.lib-row').length > 5`, 'Bibliothek', 30000);
      await sleep(600);
    };
    const list = async (name) => {
      await home();
      await press(byText('.lib-row .card', name));
      await page.waitFor(`!!document.querySelector('.dd-head h1')`, 'Playlistseite', 15000);
      await sleep(700);
    };
    await step('01-bibliothek', home);
    await step('02-bibliothek-unten', () => (device === 'handy' ? scroll(420) : page.eval(`document.querySelector('.side-lib').scrollTop = 420`)));
    if (device === 'handy') {
      await step('03-raster', async () => {
        await scroll(0);
        await press('button[aria-label="Als Raster zeigen"]');
      });
      await step('04-raster-unten', () => scroll(520));
      await scroll(0);
      await press('button[aria-label="Als Liste zeigen"]').catch(() => {});
    } else if (device === 'pc') {
      await step('03-raster', async () => {
        await page.eval(`localStorage.setItem('musikapp.sideView', 'grid')`);
        await home();
      });
      await page.eval(`localStorage.setItem('musikapp.sideView', 'list')`);
    }
    await step('05-ordner', async () => {
      await home();
      await press(byText('.lib-row .card', 'Unterwegs'));
    });
    await step('08-ordner-in-der-liste', async () => {
      await home();
      await page.center(byText('.lib-row .card', 'Unterwegs'));
    });
    await step('06-ordner-leer', async () => {
      await home();
      await press(byText('.lib-row .card', 'Leerer Ordner'));
    });
    await step('07-suche-nichts', async () => {
      await home();
      if (device === 'handy') await page.eval(`window.dispatchEvent(new Event('app:lib-search'))`);
      else await press('.side-library button[aria-label="In Bibliothek suchen"]');
      await sleep(300);
      await page.type('xyzq');
    });
    await step('10-playlist', () => list('Nachtfahrt'));
    await step('11-playlist-mitte', () => scroll(device === 'handy' ? 230 : 200));
    await step('12-playlist-unten', () => scroll(900));
    await step('13-playlist-eigenes-bild', () => list('Sommer 2026'));
    await step('14-playlist-ein-album', () => list('Ein Album am Stück'));
    await step('15-playlist-leer', () => list('Neue Ideen'));
    await step('16-favoriten', () => list('Favoriten'));
    await step('17-vorschlaege', async () => {
      await list('Regentage');
      await scroll(99999);
    });
    await step('20-hinzufuegen', async () => {
      await list('Regentage');
      await page.eval(`window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: ${JSON.stringify(data.lists[2].items[0].Id)}, name: 'Fernlicht' }] }))`);
      await page.waitFor(`document.querySelectorAll('.atp-row').length > 3`, 'Auswahl');
      await sleep(900);
    });
    await step('21-hinzufuegen-gewaehlt', async () => {
      await press('.atp-virt > div:nth-child(5) .atp-row');
      await press('.atp-virt > div:nth-child(6) .atp-row');
    });
    await step('22-bestaetigt', async () => {
      await press('.atp-done');
      await sleep(1);
    });
    await step('23-bearbeiten', async () => {
      await list('Regentage');
      await page.eval(`window.dispatchEvent(new CustomEvent('app:playlist-edit', { detail: { id: ${JSON.stringify(data.lists[3].Id)}, name: 'Regentage', imageId: null } }))`);
      await page.waitFor(`document.querySelectorAll('.pl-list li').length > 3`, 'Bearbeiten');
    });
    await step('24-verschieben', async () => {
      await home();
      await page.eval(`window.dispatchEvent(new CustomEvent('app:folder-move', { detail: { playlist: { id: ${JSON.stringify(data.lists[6].Id)}, name: 'Laufen' } } }))`);
    });
    await step('30-laden', async () => {
      // Ohne Speicher auf langsamem Server: Platzhalter statt leerer Seite
      await home();
      data.flags.slow = 4000;
      await page.eval(`(${byText('.lib-row .card', 'Party').slice(3)}).click()`);
      await sleep(300);
    });
    await sleep(3500);
    data.flags.slow = 0;
    await step('31-offline', async () => {
      await home();
      data.flags.down = true;
      await page.eval(`(${byText('.lib-row .card', 'Einschlafen').slice(3)}).click()`);
      await sleep(3500);
    });
    data.flags.down = false;
    if (page.errors.length) console.error(device, 'Fehler im Browser:', page.errors.slice(0, 5));
    await page.close();
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
