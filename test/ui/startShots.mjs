// Bildschirmfotos von Startseite, Suche und Album im Licht verschiedener Cover (dunkel, bunt, fast weiß), Handy, PC und Tablet.
// Zeigt, was kein Bereich allein zeigt: Seiten aller Teile, während ein Titel mit anderer Farbe läuft.
// Aufruf: SHOTS=/ordner [BUILD=/gebaute/oberflaeche] [NUR=handy|pc|tablet] [PRUEFEN=1] [REDUCE=1] node test/ui/startShots.mjs
import { newDevice, shot, startStack, launchBrowser, sleep, closePage, SCROLLER } from './dnaProbe.mjs';
import { png } from './fakeJellyfin.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const data = installBigLibrary();
const stack = await startStack({ buildDir: process.env.BUILD || null });
await seedAccount(stack, data);
const browser = await launchBrowser();
const VIEWS = { handy: { width: 390, height: 844, mobile: true }, pc: { width: 1280, height: 800, mobile: false }, tablet: { width: 1180, height: 820, mobile: true, tablet: true } };
const only = process.env.NUR?.split(',');
// Der schlimmste Fall für weiße Schrift: jedes Cover fast weiß. Der Teststand liefert es statt aller Bilder
const white = png(120, (x, y) => (Math.hypot(x - 60, y - 60) < 26 ? [225, 228, 235] : [250, 250, 250]));

try {
  for (const [device, view] of Object.entries(VIEWS)) {
    if (only && !only.includes(device)) continue;
    const page = await newDevice(browser, stack, device, { ...view, cpu: 1 });
    const scroll = (y) => page.eval(`document.querySelector(${JSON.stringify(SCROLLER)}).scrollTop = ${y}`);
    const press = (target) => (view.mobile ? page.tap(target) : page.click(target));
    const step = async (name, fn) => {
      try {
        await fn();
        await sleep(1600);
        await shot(page, `${device}-${name}`);
      } catch (e) {
        console.error(`${device}-${name}: ${e.message}`);
        await shot(page, `${device}-${name}-FEHLER`).catch(() => {});
      }
    };
    const home = async () => {
      await page.goto(stack.web);
      // Die App merkt sich den Bereich: nach Suche oder Album wieder auf Start
      await page.waitFor(`!!document.querySelector('.bottom-nav button, .top-home')`, 'Leiste', 30000);
      await sleep(500);
      if (!(await page.eval('!!document.querySelector(".track")'))) await press(view.mobile && !view.tablet ? '.bottom-nav button' : '.top-home');
      await page.waitFor('!!document.querySelector(".track")', 'Start', 30000);
    };
    const search = async (text) => {
      await home();
      if (view.mobile && !view.tablet) await press('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Suche"))');
      await sleep(600);
      await press('js:[...document.querySelectorAll(".music-head input, .search input, input[type=search]")].find((e) => e.offsetParent)');
      if (text) await page.type(text);
    };
    const play = async () => {
      const row = 'js:document.querySelectorAll(".track")[1]';
      if (view.mobile) await press(row);
      else await page.dblclick(row);
      await page.waitFor(`!!document.querySelector('footer.player')`, 'Leiste', 15000);
    };
    await step('01-start-ohne-titel', async () => {});
    await step('02-start', play);
    await step('03-start-mitte', () => scroll(620));
    await step('04-start-unten', () => scroll(1500));
    await step('05-suche', () => search(''));
    await step('06-treffer', () => search('glas'));
    await step('07-album', async () => {
      await home();
      await page.center('.album-card .card');
      await press('.album-card .card');
      await page.waitFor(`!!document.querySelector('.view-album h1')`, 'Album', 15000);
    });
    await step('08-album-mitte', () => scroll(260));
    await step('09-player', async () => {
      await home();
      await press('footer.player .player-cover');
    });
    // Ab hier sind alle Cover fast weiß
    data.flags.white = white;
    await page.cdp('Network.clearBrowserCache');
    await step('11-hell-start', home);
    await step('12-hell-start-mitte', () => scroll(620));
    await step('13-hell-treffer', () => search('glas'));
    await step('14-hell-album', async () => {
      await home();
      await page.center('.album-card .card');
      await press('.album-card .card');
      await page.waitFor(`!!document.querySelector('.view-album h1')`, 'Album', 15000);
    });
    await step('15-hell-player', async () => {
      await home();
      await press('footer.player .player-cover');
    });
    data.flags.white = null;
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
