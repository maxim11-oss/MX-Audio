import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mixesChecked, playedFor, sleep, startAll, UI } from './helpers.mjs';


let stack, browser, stopAll, phone;

// Was layout() misst
const PARTS = '.np-cover, .np-title-phone, .np-live-line.in, .np-extras-phone';

before(async () => {
  if (UI.skip) return;
  ({ stack, browser, stop: stopAll } = await startAll());
  phone = await browser.newPage({ width: 360, height: 740, mobile: true, blocked: ['*/api/videos/*'] });
  const texts = ['Erste Zeile', 'Erste Zeile', 'Diese zweite Zeile braucht ein bisschen mehr Platz zum Lesen'];
  await phone.fake('*/api/music/lyrics/*', () => ({ Lyrics: texts.map((Text, i) => ({ Start: i * 10 * 1e7, Text })) }));
  await phone.goto(stack.web);
  await mixesChecked(phone);
  await phone.dblclick(`js:[...document.querySelectorAll(".track")].find((e) => e.innerText.split("\\n").includes("Stronger"))`);
  await phone.waitFor(playedFor(0.3), 'spielt');
  if (!(await phone.eval('!!document.querySelector("dialog.np[open]")'))) await phone.click('footer.player .player-cover');
  await phone.waitFor('!!document.querySelector(".np-live-hit")');
  await phone.eval('document.fonts.ready.then(() => true)');
  await phone.still(PARTS);
});

after(async () => {
  await stopAll?.();
});

function layout() {
  const box = (selector) => document.querySelector(selector).getBoundingClientRect();
  const cover = box('.np-cover');
  const title = box('.np-title-phone');
  const line = box('.np-live-line.in');
  return { square: cover.width - cover.height, width: cover.width, title: title.top, center: line.top + line.bottom - cover.bottom - title.top,
    bottom: box('.np-extras-phone').bottom, height: line.height };
}

test('Liedzeile bleibt bei Wiederholung stehen, wechselt ohne Layoutsprung und öffnet den Songtext', UI, async () => {
  const before = await phone.run(layout);
  await phone.eval('document.querySelector(".np-live-line.in").dataset.original = "yes"');
  const seek = (seconds) => phone.run((t) => {
    [...document.querySelectorAll('audio')].find((a) => !a.paused).currentTime = t;
  }, seconds);
  await seek(11);
  await phone.waitFor('Number(document.querySelector(".np-seek input").value) >= 10');
  assert.equal(await phone.eval('document.querySelector(".np-live-line.in").dataset.original'), 'yes');
  await seek(21);
  await phone.waitFor('document.querySelector(".np-live-hit").textContent.startsWith("Diese")');
  await phone.waitFor('!document.querySelector(".np-live-line.out") && !document.querySelector(".np-live-line.in").getAnimations().length');
  const after = await phone.run(layout);
  assert.equal(after.title, before.title);
  assert.ok(after.height > before.height);
  for (const [width, height] of [[360, 740], [320, 640], [412, 915]]) {
    await phone.resize(width, height);
    await phone.still(PARTS);
    const metrics = await phone.run(layout);
    assert.ok(Math.abs(metrics.center) < 2 && Math.abs(metrics.square) < 1 && metrics.width > 150 && metrics.bottom <= height, JSON.stringify(metrics));
  }
  // Android vergrößert die Schrift (Anzeige-Einstellung): Die zweite Zeile bleibt ganz
  await phone.eval('document.documentElement.style.setProperty("text-size-adjust", "130%")');
  await sleep(300);
  const zoomed = await phone.run(() => {
    const line = document.querySelector('.np-live-line.in');
    return { missing: line.scrollHeight - line.clientHeight, over: line.getBoundingClientRect().height - document.querySelector('.np-live').getBoundingClientRect().height, size: getComputedStyle(line).fontSize };
  });
  assert.ok(zoomed.missing <= 1 && zoomed.over <= 1, JSON.stringify(zoomed));
  await phone.eval('document.documentElement.style.removeProperty("text-size-adjust")');
  await phone.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await seek(11);
  await phone.waitFor('document.querySelector(".np-live-hit").textContent === "Erste Zeile"');
  assert.equal(await phone.eval('document.querySelector(".np-live").dataset.backwards'), 'true');
  assert.equal(await phone.eval('getComputedStyle(document.querySelector(".np-live")).getPropertyValue("--line-step").trim()'), '0px');
  await phone.media([]);
  await seek(21);
  await phone.waitFor('document.querySelector(".np-live-hit").textContent.startsWith("Diese")');
  await phone.click('.np-live-hit');
  await phone.waitFor('!!document.querySelector(".lyrics-full .np-lyrics")');
});
