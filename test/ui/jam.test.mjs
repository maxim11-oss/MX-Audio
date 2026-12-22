// Jam mit drei Leuten im Browser: Gleichlauf, eigene Pause, zweites Gerät, Umziehen, Neustart des Dienstes, Rauswurf.
// Aufruf: node --test test/ui/jam.test.mjs (eigene freie Ports)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { TRACKS } from './fakeJellyfin.mjs';
import { startJamStack } from './jamStack.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SONGS = TRACKS.filter((t) => t.Name.startsWith('Nachtlied')).map((t) => ({ id: t.Id, name: t.Name, artist: 'AC/DC', durationMs: 240000 }));
const READY = 'Boolean(window.musikapp && document.querySelector("button"))';
let stack;
let browser;
let jamId;
const page = {};

const state = (p) =>
  p.eval(`(() => {
    const deck = [...document.querySelectorAll('audio')].find((a) => !a.paused && !a.ended);
    const s = window.musikapp.state();
    return { name: s.track?.name, playing: s.playing, at: deck ? deck.currentTime : null, clock: Date.now() / 1000, next: s.upcoming[0]?.name };
  })()`);
const jam = (p, call) => p.eval(`import('/src/jam.js').then((m) => m.${call})`);
const jamOf = async (p) => (await jam(p, 'jamState()')).jam;
const command = (p, name, arg) => p.run((n, a) => window.musikapp.command(n, a), name, arg ?? null);
const wish = (p, track) => jam(p, `wishTrack(${JSON.stringify(track)})`);

// Abstand in Sekunden (positiv: b ist weiter); null, wenn nicht beide denselben Titel spielen
async function apart(a, b) {
  const [x, y] = [await state(a), await state(b)];
  return x.at === null || y.at === null || x.name !== y.name ? null : y.at - y.clock - (x.at - x.clock);
}
async function until(check, what, ms = 8000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) assert.fail(what);
    await sleep(200);
  }
}
const together = (a, b, what, ms) =>
  until(async () => {
    const d = await apart(a, b);
    return d !== null && Math.abs(d) < 1.2;
  }, what, ms);
async function open(name) {
  const p = await browser.newPage();
  await p.goto(stack.web[name]);
  await p.waitFor(READY, 'App', 60000);
  await sleep(2000);
  return p;
}

before(async () => {
  stack = await startJamStack(['alice', 'bob', 'carol']);
  await stack.befriend('alice', 'bob');
  await stack.befriend('alice', 'carol');
  browser = await launchBrowser();
  for (const name of ['alice', 'bob', 'carol']) page[name] = await open(name);
  await page.alice.run((d) => window.musikapp.load(d), { queue: SONGS.slice(0, 8), index: 0, position: 60, playing: true });
  await sleep(1000);
  await jam(page.alice, 'startJam()');
  jamId = (await jamOf(page.alice)).id;
  await sleep(1000);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

test('Beitritt mitten im Titel, auch nach einem kleinen Sprung laufen beide gleich', async () => {
  await jam(page.bob, `joinJam('${jamId}')`);
  await jam(page.carol, `joinJam('${jamId}')`);
  await together(page.alice, page.bob, 'Bob hört nicht an derselben Stelle');
  await together(page.alice, page.carol, 'Carol hört nicht an derselben Stelle');
  await sleep(3000);
  await command(page.alice, 'seek', (await state(page.alice)).at + 2.4);
  await sleep(500);
  await together(page.alice, page.bob, 'nach dem Sprung um 2,4 s bleibt Bob zurück');
});

test('Die eigene Pause eines Gastes bleibt, auch wenn jemand etwas wünscht; der Wunsch kommt überall als Nächstes', async () => {
  await page.bob.eval('window.musikapp.toggle()');
  await sleep(2500);
  await wish(page.carol, SONGS[20]);
  await until(async () => (await state(page.carol)).next === SONGS[20].name, 'Carol bekommt den Wunsch nicht als nächsten Titel');
  await sleep(1500);
  assert.equal((await state(page.bob)).playing, false, 'Bobs Pause wurde aufgehoben');
  await page.bob.eval('window.musikapp.toggle()');
  await together(page.alice, page.bob, 'nach „Weiter“ hört Bob nicht wieder mit');
});

test('Ein zweites Gerät des Gastgebers stört nicht; zieht die Musik dorthin um, läuft die Jam von dort weiter', async () => {
  const second = await open('alice');
  await second.eval('window.dispatchEvent(new Event("app:devices"))');
  await sleep(3000);
  assert.ok((await jamOf(page.alice)).now, 'das zweite Gerät hat die Meldung überschrieben');
  assert.equal((await state(second)).playing, false);
  const id = await second.eval("import('/src/devices.js').then((m) => m.deviceId)");
  await page.alice.eval(`import('/src/devices.js').then(async (m) => { await m.refreshDevices(); await m.castTo('${id}'); })`);
  await together(second, page.bob, 'nach dem Umziehen hört Bob nicht mit', 12000);
  await second.eval('window.musikapp.next()');
  await together(second, page.bob, 'Bob folgt dem neuen Gerät nicht', 12000);
  await page.alice.run((d) => window.musikapp.load(d), { queue: SONGS.slice(0, 8), index: 2, position: 10, playing: true });
  await together(page.alice, page.bob, 'zurück auf dem ersten Gerät hört Bob nicht mit', 12000);
  await second.close();
});

test('Nach einem Neustart des Dienstes geht dieselbe Jam weiter', async () => {
  await stack.restartService(3000);
  await until(async () => (await stack.service.get('bob', '/v1/jam')).body.jam?.id === jamId, 'Bob ist nicht wieder in der Jam', 120000);
  await until(async () => (await stack.service.get('alice', '/v1/jam')).body.jam?.now?.playing, 'Alice meldet nichts', 20000);
  await page.alice.eval('window.musikapp.next()');
  await together(page.alice, page.bob, 'Bob folgt nach dem Neustart nicht');
});

test('Endet die Freundschaft, ist der Gast draußen und hört allein weiter', async () => {
  const { id } = (await stack.service.get('bob', '/v1/jam')).body.jam.host;
  assert.equal((await stack.service.del('bob', `/v1/friends/${id}`)).status, 200);
  await until(async () => (await jamOf(page.bob)) === null, 'Bob ist noch in der Jam');
  assert.equal((await state(page.bob)).playing, true);
  assert.ok(await jamOf(page.carol), 'Carol ist noch dabei');
});
