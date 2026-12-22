// Messstand für MX Connect (kein Teil von npm test): PC, Handy und Tablet als drei Browser-Geräte im Wegwerf-Teststand.
// Misst, wie schnell Befehle und Änderungen ankommen, wie lange beim Umziehen beide spielen und wie schnell ein neuer
// Gerätename erscheint. Aufruf: RUNS=8 node test/ui/connectProbe.mjs
import { launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';

const RUNS = Number(process.env.RUNS || 8);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PLAYING = `[...document.querySelectorAll('audio')].some((a) => !a.paused)`;
const M = `import('/src/devices.js')`;
const stats = {};
const note = (what, ms) => (stats[what] ??= []).push(Math.round(ms));

const stack = await startStack();
const browser = await launchBrowser();
try {
  const open = async (name, options) => {
    const page = await browser.newPage(options);
    await page.goto(stack.web);
    await page.run((n) => localStorage.setItem('musikapp.deviceName', n), name);
    await page.reload();
    await page.waitFor('!!document.querySelector(".track, .card") && !!window.musikapp', `${name}: Startseite`, 40000);
    return Object.assign(page, { id: await page.eval(`${M}.then((m) => m.deviceId)`), title: name });
  };
  const pc = await open('PC');
  const phone = await open('Handy', { width: 390, height: 844, mobile: true });
  const tablet = await open('Tablet', { width: 1180, height: 820, mobile: true });
  await pc.dblclick('.track');
  await pc.waitFor(PLAYING, 'PC spielt');
  // Zeitpunkt (Uhr des Rechners, für alle Seiten dieselbe), an dem ein Ausdruck auf einer Seite wahr wird
  const when = (page, expression, ms = 12000) =>
    page.eval(`new Promise((done, fail) => { const end = Date.now() + ${ms}; const t = setInterval(() => { if (${expression}) { clearInterval(t); done(Date.now()); } else if (Date.now() > end) { clearInterval(t); fail(new Error('nie: ' + ${JSON.stringify(expression)})); } }, 5); })`);
  // Was die Leiste am Handy zeigt
  await phone.waitFor(`document.querySelector('footer.player .player-device')?.innerText.trim() === 'PC'`, 'Handy zeigt den PC', 30000);
  await sleep(2500);
  const label = (text) => `document.querySelector('footer.player .play-btn')?.getAttribute('aria-label') === '${text}'`;
  const cmd = (page, id, name, arg) => page.eval(`${M}.then((m) => { const t = Date.now(); m.sendToDevice(${JSON.stringify(id)}, ${JSON.stringify(name)}, ${arg === undefined ? 'undefined' : JSON.stringify(arg)}); return t; })`);
  for (let i = 0; i < RUNS; i++) {
    let hit = when(pc, `!(${PLAYING})`);
    note('Handy → PC Pause', (await Promise.all([cmd(phone, pc.id, 'pause'), hit])).reduce((a, b) => b - a));
    await sleep(700);
    hit = when(pc, PLAYING);
    note('Handy → PC Abspielen', (await Promise.all([cmd(phone, pc.id, 'play'), hit])).reduce((a, b) => b - a));
    await sleep(700);
    // Zwei Befehle kurz hintereinander: der zweite 60 ms nach dem ersten
    hit = when(pc, `Math.abs((window.musikapp.state()?.volume ?? 0) - ${0.3 + i / 100}) < 0.001`);
    await cmd(phone, pc.id, 'setVolume', 0.9);
    await sleep(60);
    note('Zweiter Befehl gleich danach', (await Promise.all([cmd(phone, pc.id, 'setVolume', 0.3 + i / 100), hit])).reduce((a, b) => b - a));
    await sleep(700);
    // Änderung am PC, zu sehen am Handy
    hit = when(phone, label('Abspielen'));
    note('PC-Pause am Handy sichtbar', (await Promise.all([pc.eval(`(() => { const t = Date.now(); window.musikapp.toggle(); return t; })()`), hit])).reduce((a, b) => b - a));
    await sleep(700);
    hit = when(phone, label('Pause'));
    note('PC-Abspielen am Handy sichtbar', (await Promise.all([pc.eval(`(() => { const t = Date.now(); window.musikapp.toggle(); return t; })()`), hit])).reduce((a, b) => b - a));
    await sleep(3600);
  }
  // Umziehen reihum: PC → Handy → Tablet → PC
  const ring = [pc, phone, tablet];
  for (let i = 0; i < Math.max(2, Math.round(RUNS / 2)) * 3; i++) {
    const from = ring[i % 3];
    const to = ring[(i + 1) % 3];
    const [t, starts, stops] = await Promise.all([from.eval(`${M}.then((m) => { const t = Date.now(); m.castTo(${JSON.stringify(to.id)}).then(() => m.connectDevice(${JSON.stringify(to.id)})); return t; })`), when(to, PLAYING), when(from, `!(${PLAYING})`)]);
    note('Umziehen: Ziel spielt nach', starts - t);
    note('Umziehen: beide spielen', stops - starts);
    await sleep(4500);
    const on = await Promise.all(ring.map((page) => page.eval(PLAYING)));
    if (on.filter(Boolean).length !== 1 || !on[(i + 1) % 3]) console.log(`Runde ${i + 1}: spielt auf ${ring.filter((_, n) => on[n]).map((page) => page.title).join(', ') || 'keinem'}`);
  }
  // Zufall und Wiederholen ziehen mit um, und am Ziel stellt „Zufall aus“ die alte Reihenfolge wieder her
  const modes = (page) => page.eval(`(() => { const s = window.musikapp.state(); return { shuffle: s.shuffle, repeat: s.repeat, next: s.upcoming.map((t) => t.id).join() }; })()`);
  await pc.eval(`(() => { const s = window.musikapp.snapshot(); const queue = [...new Map(s.queue.map((t) => [t.id, t])).values()].slice(0, 8); window.musikapp.load({ queue, index: 0, position: 0, playing: true, shuffle: false, repeat: 'off' }); })()`);
  await sleep(1500);
  const plain = await modes(pc);
  await pc.eval(`(() => { window.musikapp.command('shuffle'); window.musikapp.command('setRepeat', 'all'); })()`);
  await sleep(1500);
  const mixed = await modes(pc);
  await pc.eval(`${M}.then((m) => m.castTo(${JSON.stringify(phone.id)}))`);
  await sleep(1500);
  const there = await modes(phone);
  await phone.eval(`window.musikapp.command('shuffle')`);
  await sleep(500);
  const back = await modes(phone);
  console.log(`Zufall: ${there.shuffle && there.next === mixed.next ? 'zieht mit' : 'FEHLT'}, Wiederholen: ${there.repeat === 'all' ? 'zieht mit' : 'FEHLT'}, Zufall aus am Ziel: ${back.next === plain.next ? 'alte Reihenfolge' : 'ANDERE Reihenfolge'} (${plain.next.split(',').length} Titel)`);
  // Umbenennen: bis der neue Name am Handy steht
  await phone.eval(`window.musikapp.pauseHere()`);
  await sleep(500);
  await pc.eval(`window.musikapp.playing() || window.musikapp.toggle()`);
  await pc.waitFor(PLAYING, 'PC spielt wieder');
  await sleep(3000);
  await phone.eval(`${M}.then((m) => { m.connectDevice(${JSON.stringify(pc.id)}); m.watchDevicesClosely(true); })`);
  await phone.waitFor(`document.querySelector('footer.player .player-device')?.innerText.trim() === 'PC'`, 'Handy zeigt wieder den PC', 15000);
  for (let i = 0; i < 4; i++) {
    await sleep(900 + i * 230);
    const name = `Schreibtisch ${i}`;
    const [t, seen] = await Promise.all([
      pc.eval(`${M}.then((m) => { const t = Date.now(); m.setDeviceName(${JSON.stringify(name)}); return t; })`),
      phone.eval(`${M}.then((m) => new Promise((done, fail) => { const end = Date.now() + 12000; const t = setInterval(() => { if (document.body.innerText.includes(${JSON.stringify(name)})) { clearInterval(t); done(Date.now()); } else if (Date.now() > end) { clearInterval(t); fail(new Error('Name kommt nicht an')); } }, 5); }))`),
    ]);
    note('Neuer Gerätename am Handy', seen - t);
  }
  for (const page of ring) if (page.errors.length) console.log(page.title, page.errors.slice(0, 3));
} catch (err) {
  // Was bis hierher gemessen ist, soll trotzdem unten stehen
  console.log(`ABGEBROCHEN: ${err.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  await stack.stop();
}
for (const [what, list] of Object.entries(stats)) {
  const sorted = [...list].sort((a, b) => a - b);
  console.log(`${what}: Mitte ${sorted[Math.floor(sorted.length / 2)]} ms, ${sorted[0]} bis ${sorted.at(-1)} ms (${list.length}×)`);
}
process.exit();
