// MX Connect: Wie schnell kommt eine Änderung an? Gemessen wird gegen den Dienst selbst, ein zweites Gerät spielt dieses
// Skript. Mediane in ms über RUNDEN. Kein Teil von npm test.
//   Pause → Dienst       hier pausiert, bis der Dienst es den anderen zeigt
//   Dienst → Anzeige     anderes Gerät pausiert oder spielt weiter, bis die Leiste hier umspringt
//   neues Gerät → Liste  ein Gerät meldet sich, bis es im offenen Fenster steht
//   Start → Pause dort   hier beginnt die Wiedergabe, bis das andere Gerät den Befehl „pause“ bekommt
// Aufruf: BUILD=/gebaute/oberfläche RUNDEN=8 node test/ui/connectTakt.mjs
import { launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

const ROUNDS = Number(process.env.RUNDEN || 8);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const all = {};
const note = (name, ms) => (all[name] ||= []).push(ms);
const service = async (method, path, body) => {
  const res = await fetch(stack.service.base + path, { method, headers: { Authorization: `Bearer ${stack.users.alice.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return res.json();
};
const report = (id, name, playing) => service('PUT', `/devices/${id}`, { name, kind: 'computer', state: { track: { id: IDS.stronger, name: 'Stronger', artist: 'Kanye West' }, playing, position: 10, duration: 240, volume: 0.5 } });
async function until(check, what, ms = 20000) {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > ms) throw new Error(`Zeitüberschreitung: ${what}`);
    await sleep(8);
  }
}
try {
  const page = await browser.newPage();
  await page.goto(stack.web);
  await page.waitFor('!!document.querySelector(".track")', 'Startseite', 60000);
  await sleep(6000);
  const label = () => page.eval(`document.querySelector('footer.player .player-device') ? document.querySelector('footer.player .play-btn')?.getAttribute('aria-label') : ''`);

  await report('messgeraet1', 'Anlage', true);
  await until(async () => /Pause|anhalten/i.test(await label()), 'fremdes Gerät in der Leiste');
  for (let i = 0; i < ROUNDS; i++) {
    for (const playing of [false, true]) {
      await sleep(1500 + Math.random() * 1500);
      const before = await label();
      const at = Date.now();
      await report('messgeraet1', 'Anlage', playing);
      await until(async () => (await label()) !== before, 'Leiste springt um');
      note('Dienst → Anzeige', Date.now() - at);
    }
  }
  await service('PUT', '/devices/messgeraet1', { leave: true });
  await sleep(4000);

  const mine = async () => (await service('GET', '/devices?self=messgeraet9')).devices.find((d) => !d.id.startsWith('messgeraet'));
  await page.dblclick(`js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("Hells Bells"))`);
  await until(async () => (await mine())?.playing, 'spielt hier');
  for (let i = 0; i < ROUNDS; i++) {
    await sleep(1000 + Math.random() * 1500);
    let at = Date.now();
    await page.eval(`window.musikapp.command('toggle')`);
    await until(async () => !(await mine()).playing, 'Pause beim Dienst');
    note('Pause → Dienst', Date.now() - at);
    // Länger als GAP pausiert, inzwischen spielt das andere Gerät
    await report('messgeraet2', 'Radio', true);
    await sleep(3800 + Math.random() * 1000);
    const waiting = service('GET', '/devices/messgeraet2/wait');
    await sleep(50);
    at = Date.now();
    await page.eval(`window.musikapp.command('toggle')`);
    let got = await waiting;
    while (!got.commands?.some((c) => c.name === 'pause')) got = await service('GET', '/devices/messgeraet2/wait');
    note('Start → Pause dort', Date.now() - at);
    await report('messgeraet2', 'Radio', false);
  }

  await page.click('footer.player .player-cover').catch(() => {});
  await page.eval(`window.musikapp.command('toggle')`);
  await sleep(1500);
  const opened = await page.eval(`(() => { const b = document.querySelector('.dev-btn'); b?.click(); return Boolean(b); })()`);
  if (opened) {
    await page.waitFor(`!!document.querySelector('.dev-sheet')`, 'Fenster offen');
    for (let i = 0; i < ROUNDS; i++) {
      await sleep(800 + Math.random() * 1500);
      const at = Date.now();
      await report('messgeraet3', `Neu ${i}`, false);
      await until(() => page.eval(`document.querySelector('.dev-sheet').innerText.includes('Neu ${i}')`), 'neues Gerät in der Liste');
      note('neues Gerät → Liste', Date.now() - at);
      await service('PUT', '/devices/messgeraet3', { leave: true });
      await until(() => page.eval(`!document.querySelector('.dev-sheet').innerText.includes('Neu ${i}')`), 'Gerät wieder weg');
    }
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  for (const [name, list] of Object.entries(all)) {
    const sorted = list.slice().sort((a, b) => a - b);
    console.log(name.padEnd(22), `Median ${sorted[Math.floor(sorted.length / 2)]} ms`, `(${sorted[0]} bis ${sorted.at(-1)}, n=${sorted.length})`);
  }
  await browser.close();
  await stack.stop();
}
process.exit();
