// Bibliothek in Bewegung: Leiste beim Scrollen, Liste zu Raster, Ziehen, Bestätigung. Prüft dabei, dass Ziehen, Ablegen
// und Tippen danach wirklich greifen, dazu Ränder und Tippflächen (kein Teil von npm test).
// Aufruf: SHOTS=/ordner [NUR=handy,pc,tablet] node test/ui/bibliothekBewegung.mjs
import { newDevice, shot, startStack, launchBrowser, sleep, layoutCheck, SCROLLER } from './dnaProbe.mjs';
import { installBigLibrary, seedAccount } from './bibliothekDaten.mjs';

const data = installBigLibrary();
const stack = await startStack({ buildDir: process.env.BUILD || null });
await seedAccount(stack, data);
const browser = await launchBrowser();
const VIEWS = { handy: { width: 390, height: 844, mobile: true }, schmal: { width: 360, height: 780, mobile: true }, tablet: { width: 1180, height: 820, mobile: true, tablet: true }, pc: { width: 1280, height: 800, mobile: false } };
const only = process.env.NUR?.split(',');
const say = (ok, what, more = '') => console.log(ok ? 'ok   ' : 'FEHLT', what, more);
const card = (name) => `js:[...document.querySelectorAll('.lib-row .card')].find((e) => e.offsetParent && e.textContent.includes(${JSON.stringify(name)}))`;
const names = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => (e.querySelector('strong') || e).textContent.trim())`;
const box = (page, js) => page.eval(`(() => { const r = (${js}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`);

try {
  for (const [device, view] of Object.entries(VIEWS)) {
    if (only && !only.includes(device)) continue;
    const page = await newDevice(browser, stack, device, { ...view, cpu: 1, media: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const phone = view.mobile && !view.tablet;
    const press = (t) => (view.mobile ? page.tap(t) : page.click(t));
    const touch = (type, x, y) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const mouse = (type, x, y) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const down = (x, y) => (view.mobile ? touch('touchStart', x, y) : mouse('mousePressed', x, y));
    const to = (x, y) => (view.mobile ? touch('touchMove', x, y) : mouse('mouseMoved', x, y));
    const up = (x, y) => (view.mobile ? touch('touchEnd', x, y) : mouse('mouseReleased', x, y));
    const glide = async (a, b, n = 14) => {
      for (let i = 1; i <= n; i++) {
        await to(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n);
        await sleep(16);
      }
    };
    const layout = async (name) => {
      const found = await layoutCheck(page);
      console.log('     Ränder', device, name, JSON.stringify(found).slice(0, 700));
    };
    const home = async () => {
      await page.goto(stack.web);
      await page.waitFor('!!document.querySelector(".track, .card")', 'Start', 30000);
      if (phone) await press('js:[...document.querySelectorAll(".bottom-nav button")].find((b) => b.innerText.includes("Bibliothek"))');
      await page.waitFor(`document.querySelectorAll('.lib-row').length > 5`, 'Bibliothek', 30000);
      await sleep(900);
    };
    const part = async (name, fn) => {
      try {
        await fn();
      } catch (e) {
        say(false, `${device} ${name}`, e.message.slice(0, 300));
        await shot(page, `${device}-${name}-fehler`).catch(() => {});
      }
    };

    await part('ziehen', async () => {
      await home();
      await layout('Bibliothek');
      const pins = `[...document.querySelectorAll('[data-pin-id]')]`;
      const before = await page.eval(names('[data-pin-id]'));
      const a = await box(page, `${pins}[0]`);
      const b = await box(page, `${pins}[2]`);
      await down(a.x, a.y);
      if (view.mobile) await sleep(700);
      await glide(a, { x: b.x, y: b.y + 6 });
      await sleep(260);
      await shot(page, `${device}-ziehen`);
      await up(b.x, b.y + 6);
      await sleep(80);
      await shot(page, `${device}-ziehen-ablegen`);
      await sleep(700);
      const after = await page.eval(names('[data-pin-id]'));
      say(after[2] === before[0] && after[0] === before[1], `${device} Angeheftetes umsortieren`, `${before.join(', ')} → ${after.join(', ')}`);
      say(await page.eval(`!document.querySelector('.reordering, .dragging, dialog[open], [data-pin-id][style*="transform"]')`), `${device} nach dem Ziehen aufgeräumt`);
      await press(card('Sommer 2026'));
      await page.waitFor(`document.querySelector('.dd-head h1')?.textContent.includes('Sommer')`, 'Tippen nach dem Ziehen', 6000);
      say(true, `${device} Tippen nach dem Ziehen öffnet`);
    });
    if (view.mobile)
      await part('langes-druecken', async () => {
        await home();
        const a = await box(page, card('Sommer 2026').slice(3));
        await down(a.x, a.y);
        await sleep(600);
        // Android meldet langes Drücken als contextmenu; der nachgestellte Finger tut das nicht zuverlässig
        await page.eval(`document.elementFromPoint(${a.x}, ${a.y}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${a.x}, clientY: ${a.y} }))`);
        await sleep(200);
        await up(a.x, a.y);
        await sleep(600);
        say(await page.eval(`!!document.querySelector('dialog[open], [popover]:popover-open') && !document.querySelector('.dragging')`), `${device} langes Drücken ohne Ziehen öffnet das Menü`);
        await shot(page, `${device}-menue`);
      });
    await part('leiste', async () => {
      await home();
      await press(card('Autobahn').replace('Autobahn', phone ? 'Sommer 2026' : 'Sommer 2026'));
      await page.waitFor(`!!document.querySelector('.dd-head h1') && document.querySelectorAll('.track').length > 5`, 'Playlist', 15000);
      await sleep(900);
      await layout('Playlist');
      for (const y of [0, 90, 180, 270, 360, 450]) {
        await page.eval(`document.querySelector('${SCROLLER}').scrollTop = ${y}`);
        await sleep(phone ? 320 : 200);
        if (phone) await shot(page, `${device}-leiste-${String(y).padStart(3, '0')}`);
      }
      const on = await page.eval(`!!document.querySelector('.dd-bar.on')`);
      say(on, `${device} Leiste mit Titel und Play steht`);
    });
    if (phone)
      await part('raster', async () => {
        await home();
        await press('button[aria-label="Als Raster zeigen"]');
        for (const t of [0, 1, 2]) {
          await shot(page, `${device}-raster-${t}`);
          await sleep(30);
        }
        await sleep(600);
        await layout('Raster');
        await press('button[aria-label="Als Liste zeigen"]');
        await sleep(600);
      });
    await part('hinzufuegen', async () => {
      await home();
      await page.eval(`window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: ${JSON.stringify(data.lists[2].items[0].Id)}, name: 'Fernlicht' }] }))`);
      await page.waitFor(`document.querySelectorAll('.atp-row').length > 3`, 'Auswahl');
      await sleep(900);
      const row = `js:[...document.querySelectorAll('.atp-row')].find((e) => e.textContent.includes('Regentage'))`;
      const count = data.lists[3].items.length;
      await press(row);
      await sleep(60);
      await shot(page, `${device}-haken`);
      await sleep(400);
      await press('.atp-done');
      await sleep(350);
      await shot(page, `${device}-bestaetigt`);
      say(await page.eval(`document.querySelector('.notice-toast.show')?.textContent || ''`).then((t) => { console.log('     Hinweis:', t); return t.includes('Regentage'); }), `${device} Bestätigung steht nach 350 ms`);
      await sleep(900);
      say(data.lists[3].items.length !== count, `${device} am Server gespeichert`);
    });
    await part('bearbeiten', async () => {
      await home();
      const list = data.lists[5];
      await page.eval(`window.dispatchEvent(new CustomEvent('app:playlist-edit', { detail: { id: ${JSON.stringify(list.Id)}, name: ${JSON.stringify(list.Name)}, imageId: null } }))`);
      await page.waitFor(`document.querySelectorAll('.pl-list li').length > 5`, 'Bearbeiten');
      await sleep(700);
      const before = await page.eval(names('.pl-list li'));
      if (!phone) await page.eval(`document.querySelector('.pl-body').scrollTop = 330`);
      await sleep(200);
      const grip = `[...document.querySelectorAll('.pl-grip')]`;
      const a = await box(page, `${grip}[0]`);
      const b = await box(page, `${grip}[3]`);
      say(a.w >= 44 && a.h >= 44 || !view.mobile, `${device} Griff ${Math.round(a.w)}×${Math.round(a.h)}`);
      if (process.env.DIAG) await page.eval(`window.__log = []; for (const t of ['pointerdown', 'pointermove', 'pointercancel', 'pointerup']) window.addEventListener(t, (e) => window.__log.push(t + ' ' + e.target.className + ' ' + Math.round(e.clientX) + ',' + Math.round(e.clientY)), true)`);
      await down(a.x, a.y);
      await glide(a, b);
      if (process.env.DIAG) console.log(JSON.stringify({ a, b }), await page.eval(`JSON.stringify([window.__log.slice(0, 6), document.querySelector('.pl-body').scrollTop, document.elementFromPoint(${a.x}, ${a.y})?.outerHTML.slice(0, 120)])`));
      await sleep(220);
      await shot(page, `${device}-bearbeiten-ziehen`);
      await up(b.x, b.y);
      await sleep(500);
      const after = await page.eval(names('.pl-list li'));
      say(after[3] === before[0] && after[0] === before[1], `${device} Titel in „Bearbeiten“ umsortieren`, `${before.slice(0, 4).join(', ')} → ${after.slice(0, 4).join(', ')}`);
      await press(`js:[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Speichern')`);
      await sleep(1500);
      say(list.items[3].Name === before[0], `${device} Reihenfolge am Server`, list.items.slice(0, 4).map((i) => i.Name).join(', '));
    });
    if (page.errors.length) console.log(device, 'Fehler im Browser:', page.errors.slice(0, 5));
    await page.close();
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
