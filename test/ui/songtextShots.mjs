// Bildschirmfotos und Bewegungsfolgen für Songtext und Warteschlange (kein Teil von npm test).
// Aufruf: SHOTS=/ordner [ONLY=handy,pc] node test/ui/songtextShots.mjs
// Alle Zeilen sind erfunden; nur der Wegwerf-Teststand, nie das echte Konto.
import { newDevice, shot, startStack, launchBrowser, sleep, closePage } from './dnaProbe.mjs';

const T = [
  [8, 'Der Morgen liegt noch leise auf dem Dach'],
  [11.5, 'und irgendwo wird eine Straße wach'],
  [15, 'Ich zähle Lichter bis zum letzten Haus'],
  [18.5, 'und keiner geht vor mir hinaus'],
  [22, ''],
  [23, 'Bleib noch ein bisschen hier'],
  [26, 'Wir haben Zeit, wir haben diese ganze lange Nacht und niemanden, der auf uns wartet'],
  [31, 'Bleib noch ein bisschen hier'],
  [34, ''],
  [50, 'Am Fenster zieht der Regen einen Strich'],
  [54, 'und jeder Tropfen meint nur dich'],
  [58, 'Ich schreib dir auf, was keiner sagt'],
  [62, 'bis jemand nach dem Ende fragt'],
  [66, 'Bleib noch ein bisschen hier'],
  [69, 'Bleib noch'],
];
export const synced = { Lyrics: T.map(([at, Text]) => ({ Start: at * 1e7, Text })) };
export const plain = { Lyrics: T.map(([, Text]) => ({ Text })) };
export let answer = synced;
export const setAnswer = (value) => (answer = value);

export const VIEWS = {
  handy: { width: 390, height: 844, mobile: true },
  pc: { width: 1280, height: 800, mobile: false },
  tablet: { width: 1180, height: 820, mobile: true, tablet: true },
};
export const seek = (page, t, pause = true) =>
  page.eval(`(async () => { const a = [...document.querySelectorAll('audio')].find((x) => x.currentSrc && x.duration > 0); if (${pause}) a.pause(); a.currentTime = ${t}; await new Promise((r) => setTimeout(r, 900)); return a.currentTime; })()`);

export async function open(page, title = 'Hells Bells') {
  await page.goto(await page.eval('location.origin'));
  await page.waitFor('!!document.querySelector(".track")', 'Start', 40000);
  const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes(${JSON.stringify(title)}))`;
  await page.dblclick(row);
  await page.waitFor('[...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0.2)', 'spielt', 20000);
  await sleep(700);
}
export async function openPlayer(page) {
  if (!(await page.eval('!!document.querySelector("dialog.np[open]")'))) await page.click('footer.player .player-cover');
  await page.waitFor('!!document.querySelector("dialog.np[open]")', 'Player');
  await sleep(1300);
}
const tab = (page, name) => page.click(`js:[...document.querySelectorAll('.np-side .tabs button')].find((b) => b.innerText.trim() === ${JSON.stringify(name)})`);

async function run() {
  const only = (process.env.ONLY || 'handy,pc,tablet').split(',');
  const stack = await startStack({ buildDir: process.env.BUILD || null });
  const browser = await launchBrowser();
  const step = async (page, name, fn) => {
    try {
      await fn();
      await sleep(700);
      await shot(page, name);
    } catch (e) {
      console.error(`${name}: ${e.message.slice(0, 200)}`);
      await shot(page, `${name}-fehler`).catch(() => {});
    }
  };
  try {
    for (const name of only) {
      const page = await newDevice(browser, stack, name, { ...VIEWS[name], cpu: 1 });
      await page.cdp('Network.setBlockedURLs', { urls: ['*/api/videos/*'] });
      await page.fake('*/api/music/lyrics*', () => answer);
      await page.goto(stack.web);
      const queueOnly = process.env.QUEUE === '1';
      const lyricStates = async (prefix, reopen) => {
        if (queueOnly) return;
        await step(page, `${prefix}-mitte`, () => seek(page, 24));
        await step(page, `${prefix}-lang`, () => seek(page, 27));
        await step(page, `${prefix}-pause`, () => seek(page, 41));
        await step(page, `${prefix}-anfang`, () => seek(page, 3));
        answer = plain;
        await step(page, `${prefix}-ohne-zeiten`, reopen);
        answer = { Lyrics: [] };
        await step(page, `${prefix}-kein-text`, reopen);
        answer = { raw: true, delay: null };
        await step(page, `${prefix}-laedt`, reopen);
        answer = synced;
      };
      if (name === 'handy') {
        const inline = async (on) => {
          await open(page);
          await openPlayer(page);
          if ((await page.eval('!!document.querySelector(".np-inline-lyrics")')) !== on) await page.tap('.np-extras-phone [aria-label="Songtext"]');
          await sleep(900);
        };
        if (!queueOnly) {
        await inline(true);
        await step(page, 'handy-klein-mitte', () => seek(page, 24));
        await step(page, 'handy-klein-pause', () => seek(page, 41));
        answer = { Lyrics: [] };
        await step(page, 'handy-klein-kein-text', () => inline(true));
        answer = synced;
        await inline(false);
        await seek(page, 24);
        await page.click('.np-live-hit');
        await sleep(900);
        // Vollbild bleibt über Titelwechsel hinweg offen: die anderen Zustände kommen über den nächsten Titel
        await lyricStates('handy-voll', async () => {
          const wanted = answer;
          answer = synced;
          await inline(false);
          await page.click('.np-live-hit').catch(async () => {
            await seek(page, 24);
            await page.click('.np-live-hit');
          });
          await sleep(700);
          answer = wanted;
          await page.click('.np-sheet-controls [aria-label="Weiter"]');
          await sleep(1500);
        });
        }
        await open(page, 'Stronger');
        await openPlayer(page);
        await step(page, 'handy-schlange-halb', () => page.tap('.np-extras-phone [aria-label="Warteschlange"]'));
        await step(page, 'handy-schlange-voll', () => page.click('.queue-handle'));
      } else {
        await open(page);
        await openPlayer(page);
        await lyricStates(`${name}-player`, async () => {
          await open(page);
          await openPlayer(page);
        });
        await open(page, 'Stronger');
        await openPlayer(page);
        await step(page, `${name}-player-schlange`, () => tab(page, 'Als Nächstes'));
        await open(page, 'Stronger');
        await page.press('Escape');
        await sleep(500);
        await step(page, `${name}-spalte-schlange`, async () => {
          if (!(await page.eval('!!document.querySelector(".queue.docked")'))) await page.click('footer.player [aria-label="Warteschlange"]');
        });
        await page.click('footer.player [aria-label="Songtext"]').catch((e) => console.error(e.message));
        await sleep(800);
        await step(page, `${name}-spalte-mitte`, () => seek(page, 24));
        await step(page, `${name}-spalte-pause`, () => seek(page, 41));
      }
      if (page.errors.length) console.error(name, page.errors.slice(0, 3));
      await closePage(page);
    }
  } catch (e) {
    console.error(e);
  } finally {
    await browser.close();
    await stack.stop();
    process.exit(0);
  }
}
if (process.argv[1]?.endsWith('songtextShots.mjs')) await run();
