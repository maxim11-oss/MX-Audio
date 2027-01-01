// Unterwegs in der echten Oberfläche: umgewandelte Titel im Mobilnetz, Funkloch, Netzwechsel und Start ohne Server.
// Die Seite tut im Entwicklungsmodus so, als liefe sie am Handy (musikapp.forceMobile, unterwegs/network.js).
// Aufruf: node --test test/ui/unterwegs.test.mjs   (braucht Chromium; fehlt es, werden die Tests übersprungen)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS, TRACKS } from './fakeJellyfin.mjs';
import { UI, closeAll, closePage, openBig, sleep } from './helpers.mjs';

let stack;
let browser;
before(async () => {
  if (UI.skip) return;
  [stack, browser] = await Promise.all([startStack(), launchBrowser()]);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

const song = (id) => {
  const t = TRACKS.find((item) => item.Id === id);
  return { id, name: t.Name, artist: t.Artists[0], album: t.Album, albumId: t.AlbumId, imageId: t.AlbumId, durationMs: 240000 };
};
async function open(network = 'mobile') {
  stack.fake.fault.slow = false;
  stack.fake.fault.audio = null;
  const page = await browser.newPage({ width: 420, height: 900, mobile: true });
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.getItem('musikapp.forceNetwork') || localStorage.setItem('musikapp.forceNetwork', '"${network}"'); localStorage.setItem('musikapp.forceMobile', 'true');` });
  // Am Handy gibt es den eingebauten Server nicht, der am PC Titelanfänge (Originaldatei) vorlädt
  await page.fake('*/api/music/prefetch*', () => ({}));
  await page.goto(stack.web);
  await page.waitFor('!!window.musikapp && !!document.querySelector(".track, .card")', 'App bereit', 30000);
  return page;
}
const load = (page, ids, position = 0, playing = true) => page.run((data) => window.musikapp.load(data), { queue: ids.map(song), index: 0, position, playing });
const change = (page, kind) => page.run((next) => {
  localStorage.setItem('musikapp.forceNetwork', JSON.stringify(next));
  window.dispatchEvent(new Event('app:pretend-network'));
}, kind);
const now = (page) => page.run(() => {
  const state = window.musikapp.state();
  const decks = [...document.querySelectorAll('audio')];
  const deck = decks.find((a) => !a.paused) || decks.find((a) => a.src) || decks[0];
  return { name: state.track?.name, playing: state.playing, time: deck.currentTime, duration: deck.duration, src: deck.src, paused: decks.every((a) => a.paused), ready: deck.readyState, ranges: [...Array(deck.buffered.length)].map((_, i) => [deck.buffered.start(i), deck.buffered.end(i)]) };
});
async function until(page, test, what, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const state = await now(page);
    if (test(state)) return state;
    if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(state)}`);
    await sleep(60);
  }
}
const asked = (id, from = 0) => stack.fake.audioRequests().slice(from).filter((line) => line.includes(`${id}/stream`));
const starts = () => stack.fake.log.filter((line) => /^POST \/Sessions\/Playing(\?|$)/.test(line)).length;

test('Mobilnetz: umgewandelt mit 192 kbit/s, richtige Dauer, Springen und lückenloser Übergang', UI, async () => {
  const before = stack.fake.audioRequests().length;
  const page = await open();
  try {
    await load(page, [IDS.stronger, IDS.goodLife]);
    const playing = await until(page, (s) => s.time > 0.3 && !s.paused, 'spielt');
    assert.ok(playing.src.startsWith('blob:'), playing.src);
    assert.ok(Math.abs(playing.duration - 240) < 0.1, `Dauer ${playing.duration}`);
    await openBig(page);
    await page.waitFor('document.body.textContent.includes("Fürs Mobilnetz · MP3 · 192 kbit/s")', 'Anzeige der Qualität');
    if (process.env.SHOTS) await page.screenshot(`${process.env.SHOTS}/player-mobilnetz-handy.png`);
    await closeAll(page);
    await page.run(() => window.musikapp.command('seek', 232));
    await until(page, (s) => s.time > 232.2 && !s.paused, 'nach dem Sprung');
    await until(page, (s) => s.name === song(IDS.goodLife).name && s.time > 0.3 && s.time < 6 && !s.paused, 'nächster Titel', 15000);
    for (const id of [IDS.stronger, IDS.goodLife]) {
      const lines = asked(id, before);
      assert.ok(lines.length > 0 && lines.every((line) => line.includes('/stream.mp3') && line.includes('audioBitRate=192000')), lines.join('\n'));
    }
  } finally {
    await closePage(page, stack);
  }
});

test('Springen über das Geladene hinaus holt den Rest ab dieser Stelle', UI, async () => {
  const page = await open();
  try {
    stack.fake.fault.slow = 6;
    await load(page, [IDS.stronger]);
    await until(page, (s) => s.time > 0.3, 'spielt');
    await page.run(() => window.musikapp.command('seek', 150));
    await until(page, (s) => s.time > 150.3 && !s.paused && s.ready > 2, 'spielt ab 150 s', 6000);
    const line = asked(IDS.stronger).at(-1);
    assert.equal(Number(/startTimeTicks=(\d+)/.exec(line)?.[1]) / 1e7, 149.75);
  } finally {
    await closePage(page, stack);
  }
});

test('Funkloch: Der Titel spielt an derselben Stelle weiter und zählt nur einmal; eine Pause bleibt eine Pause', UI, async () => {
  const page = await open();
  try {
    stack.fake.fault.slow = 5;
    const counted = starts();
    await load(page, [IDS.stronger, IDS.goodLife], 60);
    await until(page, (s) => s.time > 61, 'spielt');
    stack.fake.fault.audio = 'down';
    stack.fake.cutStreams();
    const stuck = await until(page, (s) => s.ready < 3, 'Puffer leer', 15000);
    await sleep(1500);
    stack.fake.fault.audio = null;
    await change(page, 'mobile');
    const back = await until(page, (s) => s.time > stuck.time + 1 && !s.paused, 'spielt weiter', 6000);
    assert.equal(back.name, song(IDS.stronger).name);
    assert.ok(back.time < stuck.time + 4, `${stuck.time} → ${back.time}`);
    assert.equal(starts() - counted, 1, 'eine Wiedergabe');
    // Im nächsten Funkloch von Hand angehalten: Das Netz kommt zurück, die Musik nicht
    stack.fake.fault.audio = 'down';
    stack.fake.cutStreams();
    await until(page, (s) => s.ready < 3, 'Puffer wieder leer', 15000);
    await page.run(() => window.musikapp.toggle());
    stack.fake.fault.audio = null;
    await change(page, 'mobile');
    await sleep(2500);
    const still = await now(page);
    assert.equal(still.paused, true);
    assert.equal(still.playing, false);
  } finally {
    await closePage(page, stack);
  }
});

test('Aus dem WLAN ins Mobilnetz: Der laufende Titel wechselt an seiner Stelle, zurück bleibt er', UI, async () => {
  const page = await open('wifi');
  try {
    stack.fake.fault.slow = 5;
    await load(page, [IDS.stronger], 100);
    const original = await until(page, (s) => s.time > 101, 'spielt das Original');
    assert.match(original.src, /static=true/);
    const counted = starts();
    await change(page, 'mobile');
    const after = await until(page, (s) => s.src.startsWith('blob:') && s.time > 101 && !s.paused && s.ready > 2, 'umgewandelt weiter', 8000);
    assert.ok(after.time < original.time + 6, `${original.time} → ${after.time}`);
    await change(page, 'wifi');
    await sleep(1500);
    assert.ok((await now(page)).src.startsWith('blob:'), 'kein Abriss bei der Rückkehr ins WLAN');
    assert.equal(starts(), counted, 'keine neue Wiedergabe');
  } finally {
    await closePage(page, stack);
  }
});

test('Einstellung „Original“ gilt sofort, im WLAN ist es ohnehin das Original', UI, async () => {
  const page = await open();
  try {
    await page.eval(`import('/src/unterwegs/stream.js').then((m) => m.setMobileQuality('original'))`);
    await load(page, [IDS.stronger]);
    assert.match((await until(page, (s) => s.time > 0.3, 'spielt')).src, /static=true/);
  } finally {
    await closePage(page, stack);
  }
});

test('Kann Jellyfin nicht umwandeln, sagt die App das, statt heimlich das Original zu laden oder alles zu überspringen', UI, async () => {
  const page = await open();
  try {
    await page.fake('*/stream.mp3*', () => ({ raw: true, status: 500 }));
    await load(page, [IDS.stronger, IDS.goodLife]);
    await page.waitFor('document.body.textContent.includes("nicht fürs Mobilnetz umwandeln")', 'Hinweis', 20000);
    const state = await now(page);
    assert.equal(state.name, song(IDS.stronger).name);
    assert.equal(state.playing, false);
    assert.doesNotMatch(state.src, /static=true/);
  } finally {
    await closePage(page, stack);
  }
});

test('Start ohne Server: gleich in der heruntergeladenen Musik, ohne Anmeldung, und danach von selbst zurück', UI, async () => {
  const page = await open();
  try {
    await page.eval(`import('/src/offline.js').then((m) => m.downloadSet({ type: 'album', id: '${IDS.hells}', name: 'Album', imageId: '${IDS.hells}' }))`);
    await page.waitFor(`Boolean(JSON.parse(localStorage.getItem('musikapp.offline') || '{}').tracks?.['${IDS.backInBlack}'])`, 'heruntergeladen');
    stack.fake.fault.all = 'down';
    await page.reload();
    const shown = `[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Heruntergeladen' && h.offsetParent)`;
    await page.waitFor(shown, 'Heruntergeladenes', 6000);
    await page.waitFor('!!document.querySelector(".offline-bar")', 'Hinweis');
    assert.equal(await page.run(() => Boolean(document.querySelector('input[type=password]'))), false);
    if (process.env.SHOTS) await page.screenshot(`${process.env.SHOTS}/start-ohne-server-handy.png`);
    stack.fake.fault.all = null;
    await page.eval(`import('/src/offline.js').then((m) => m.checkServer())`);
    await page.waitFor(`!(${shown}) && !document.querySelector(".offline-bar") && !!document.querySelector(".card")`, 'zurück auf der Startseite');
    // Mit Berührung bleibt jeder, wo er ist
    stack.fake.fault.all = 'down';
    await page.reload();
    await page.waitFor(shown, 'wieder Heruntergeladenes', 6000);
    await page.tap('.offline-bar button');
    stack.fake.fault.all = null;
    await page.eval(`import('/src/offline.js').then((m) => m.checkServer())`);
    await page.waitFor('!document.querySelector(".offline-bar")', 'wieder da');
    await sleep(500);
    assert.equal(await page.eval(shown), true);
  } finally {
    stack.fake.fault.all = null;
    await closePage(page, stack);
  }
});
