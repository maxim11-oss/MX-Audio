// Misst Öffnen und Scrollen von Chat, Profil und Freundesliste, gedrosselt wie ein Mittelklasse-Handy.
// Aufruf: REPO=/arbeitskopie BUILD=/fertiger/build CPU=4 node test/ui/freundePerf.mjs
import fs from 'node:fs';
import path from 'node:path';
import { REPO, VIEWS, dress, openSocial, seed } from './freundeShots.mjs';

const { newDevice, startStack, launchBrowser, sleep, measureScroll } = await import(`${REPO}/test/ui/dnaProbe.mjs`);
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
try {
  await seed(stack);
  // 40 weitere Nachrichten davor, direkt in die Datei (der Dienst begrenzt das Senden)
  const dir = path.join(stack.service.dir, 'chat');
  const file = path.join(dir, fs.readdirSync(dir).find((n) => n.endsWith('.jsonl')));
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const { alice, bob } = stack.users;
  let id = lines.at(-1).id;
  for (let i = 0; i < 30; i++) lines.push({ id: ++id, from: i % 3 ? alice.id : bob.id, at: Date.now() - 1000 * (60 - i), type: 'text', text: `Nachricht ${i} `.repeat(1 + (i % 6)) });
  fs.writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  const out = { chatAuf: [], chatFps: [], chatLang: [], profilAuf: [], profilFps: [], profilLang: [] };
  const page = await newDevice(browser, stack, 'handy', { ...VIEWS.handy, cpu: 4, media: [] });
  await dress(page, stack);
  await page.run((key) => localStorage.setItem(`musikapp.chatNoticeSeen.${key}`, '1'), alice.id);
  await page.reload();
  await page.waitFor('!!document.querySelector(".act-person")', 'Start', 60000);
  await openSocial(page);
  await page.waitFor('!!document.querySelector(".soc-friend")', 'Freunde');
  await sleep(1500);
  const timed = (selector, ready) =>
    page.eval(`(async () => { const t = performance.now(); document.querySelector(${JSON.stringify(selector)}).click(); while (!(${ready})) await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); return Math.round(performance.now() - t); })()`);
  const back = async (button) => {
    await page.eval(`document.querySelector(${JSON.stringify(button)}).click()`);
    await page.waitFor(`!document.querySelector('dialog.soc-sheet')`, 'zu');
    await sleep(600);
  };
  for (let i = 0; i < 5; i++) {
    out.chatAuf.push(await timed('.soc-friend', `document.querySelectorAll('.msg').length > 20`));
    await sleep(900);
    const c = await measureScroll(page, '.chat-log', 2000);
    out.chatFps.push(c.fps);
    out.chatLang.push(Math.max(0, ...c.long));
    await back('.chat-head .icon-btn');
    out.profilAuf.push(await timed('.soc-friend-pic', `document.querySelector('.prof-hero h2')`));
    await sleep(1500);
    const p = await measureScroll(page, '.prof-body', 2000);
    out.profilFps.push(p.fps);
    out.profilLang.push(Math.max(0, ...p.long));
    await back('.prof-top .icon-btn');
  }
  console.log(path.basename(REPO), Object.fromEntries(Object.entries(out).map(([k, v]) => [k, `${median(v)} (${v.join(' ')})`])));
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
