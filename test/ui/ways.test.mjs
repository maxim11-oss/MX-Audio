// Die häufigsten Wege an einem Stück, am PC und am Handy: im Formular anmelden, suchen, ein Album öffnen und abspielen,
// weiter zum nächsten Titel, einen Titel ans Ende der Warteschlange, zurück zur Suche. Die Musik läuft dabei durch.
// Aufruf: node --test test/ui/ways.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDS } from './fakeJellyfin.mjs';
import { audio, closeAll, heading, HOME, openBig, playedFor, startAll, UI } from './helpers.mjs';

const SEARCH = 'input[aria-label="Musik durchsuchen"]';
const RESULT = `document.querySelector('.top-result-main strong')?.innerText === 'Graduation'`;
// Der spielende Titel (Id in der Adresse der Musik) läuft und kommt voran
const plays = (id) => `[...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.3 && decodeURIComponent(a.src).includes('${id}'))`;
const shows = (name) => `document.querySelector('footer.player .player-title')?.innerText.includes(${JSON.stringify(name)})`;
const state = (page) => page.run(() => ({ now: window.musikapp.state().track?.name, next: window.musikapp.state().upcoming.map((t) => t.name) }));

// press: page.click am PC, page.tap am Handy
async function ways({ stack, page, press, goSearch, next, queueNames, back }) {
  await page.goto(stack.web);
  // Ohne „Danach ähnliche Titel spielen“: Hier zählt nur, was von Hand in der Warteschlange steht
  await page.eval(`localStorage.setItem('musikapp.similar', 'false')`);
  await page.goto(stack.web);

  // Anmelden: Die Adresse des Servers steht schon da
  await page.waitFor(`!!document.querySelector('form.connect')`, 'Anmeldung', 30000);
  await press('form.connect input[autocomplete="username"]');
  await page.type('alice');
  await press('form.connect input[type="password"]');
  await page.type('test');
  await press('form.connect .primary');
  await page.waitFor(`${HOME} && !document.querySelector('form.connect')`, 'Startseite nach der Anmeldung', 30000);

  // Suchen und das Album öffnen
  await goSearch();
  await press(SEARCH);
  await page.waitFor(`document.activeElement?.matches(${JSON.stringify(SEARCH)})`, 'Suchfeld hat den Fokus');
  await page.type('graduation');
  await page.waitFor(RESULT, 'Album als bester Treffer');
  await press('.top-result-main');
  await page.waitFor(`${heading('Graduation')} && document.querySelectorAll('.view-album .tracks .track').length === 2`, 'Albumseite');

  // Abspielen: der erste Titel, danach folgt der zweite
  await press('.view-album .actions > .primary');
  await page.waitFor(`${plays(IDS.stronger)} && ${shows('Stronger')}`, 'erster Titel spielt', 20000);
  assert.deepEqual(await state(page), { now: 'Stronger', next: ['Good Life'] });

  // Weiter: der zweite Titel, danach nichts mehr
  await next();
  await page.waitFor(`${plays(IDS.goodLife)} && ${shows('Good Life')}`, 'zweiter Titel spielt', 20000);
  assert.deepEqual(await state(page), { now: 'Good Life', next: [] });

  // Ans Ende der Warteschlange: steht dort, und es spielt derselbe Titel ohne Neustart weiter
  const before = (await audio(page)).time;
  await press('.view-album .tracks button[aria-label="Mehr zu Stronger"]');
  await press(`js:[...document.querySelectorAll('[role=menuitem]')].find((e) => e.innerText.trim() === 'Ans Ende der Warteschlange')`);
  await page.waitFor(`window.musikapp.state().upcoming.length === 1`, 'Titel in der Warteschlange');
  assert.deepEqual(await state(page), { now: 'Good Life', next: ['Stronger'] });
  assert.deepEqual(await queueNames(), ['Stronger'], 'Warteschlange zeigt den Titel');
  const now = await audio(page);
  assert.ok(!now.paused && now.time >= before && now.src.includes(IDS.goodLife), `spielt nicht weiter: ${JSON.stringify({ before, ...now })}`);

  // Zurück: wieder die Suche mit ihrem Ergebnis, und die Musik läuft weiter
  await back();
  await page.waitFor(`${RESULT} && document.querySelector('.top-result-main').offsetParent && document.querySelector(${JSON.stringify(SEARCH)}).value === 'graduation'`, 'wieder in der Suche');
  await page.waitFor(playedFor(now.time + 0.3), 'Musik läuft nach dem Zurück weiter');
  assert.deepEqual(await state(page), { now: 'Good Life', next: ['Stronger'] });
  assert.deepEqual(page.errors, [], 'Fehler in der Seite');
}

test('Die häufigsten Wege am PC: anmelden, suchen, Album abspielen, weiter, in die Warteschlange, zurück', UI, async () => {
  const { stack, browser, stop } = await startAll({ stack: { login: false } });
  try {
    const page = await browser.newPage();
    await ways({
      stack,
      page,
      press: page.click,
      goSearch: async () => {},
      next: () => page.click('footer.player .player-next'),
      queueNames: async () => {
        await page.click('footer.player button[aria-label="Warteschlange"]');
        const rows = `[...document.querySelectorAll('.queue.docked ol')].slice(1).flatMap((ol) => [...ol.querySelectorAll('li strong')].map((e) => e.innerText))`;
        await page.waitFor(`${rows}.length > 0`, 'Warteschlange offen');
        return page.eval(rows);
      },
      back: () => page.click('.music-head button[aria-label="Zurück"]'),
    });
  } finally {
    await stop();
  }
});

test('Die häufigsten Wege am Handy: anmelden, suchen, Album abspielen, weiter, in die Warteschlange, zurück', UI, async () => {
  const { stack, browser, stop } = await startAll({ stack: { login: false } });
  try {
    const page = await browser.newPage({ width: 390, height: 844, mobile: true });
    await ways({
      stack,
      page,
      press: page.tap,
      goSearch: () => page.tap(`js:[...document.querySelectorAll('.bottom-nav button')].find((b) => b.innerText.trim() === 'Suche')`),
      next: async () => {
        await openBig(page);
        await page.tap('dialog[open] button.np-skip[aria-label="Weiter"]');
        await page.waitFor(`document.querySelector('dialog[open]').innerText.includes('Good Life')`, 'großer Player zeigt den zweiten Titel');
        await closeAll(page);
      },
      queueNames: async () => {
        await openBig(page);
        await page.tap('dialog[open] button[aria-label="Warteschlange"]');
        const rows = `[...document.querySelectorAll('.np-queue li .np-row strong')].map((e) => e.innerText)`;
        await page.waitFor(`${rows}.length > 0`, 'Warteschlange offen');
        const names = await page.eval(rows);
        await closeAll(page);
        return names;
      },
      // Am Handy ist Zurück die Taste oder Geste von Android; im Browser entspricht ihr der Verlauf
      back: () => page.eval('history.back()'),
    });
  } finally {
    await stop();
  }
});
