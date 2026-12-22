// Prüft Chat, Liste und Profil im Bereich Freunde mit zwei Testkonten (Alice vor der App, Bob über den Dienst).
// Kein Teil von test:ui. Aufruf: SHOTS=/pfad node test/ui/freundeCheck.mjs
import assert from 'node:assert/strict';
import { REPO, VIEWS, dress, must, openSocial, playing, seed, social } from './freundeShots.mjs';

const { newDevice, shot, startStack, launchBrowser, sleep, layoutCheck, IDS } = await import(`${REPO}/test/ui/dnaProbe.mjs`);
const stack = await startStack();
const browser = await launchBrowser();
const { alice, bob } = stack.users;
let bad = 0;
const step = async (name, fn) => {
  try {
    const out = await fn();
    console.log('ok   ', name, out === undefined ? '' : JSON.stringify(out));
  } catch (e) {
    bad += 1;
    console.log('FEHLT', name, e.message);
  }
};
try {
  await seed(stack);
  const page = await newDevice(browser, stack, 'handy', { ...VIEWS.handy, cpu: 1, media: [] });
  await page.cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await dress(page, stack);
  await page.run((id) => localStorage.setItem(`musikapp.chatNoticeSeen.${id}`, '1'), alice.id);
  let answer = { pass: true };
  await page.fake(`*/api/music/social/threads/${bob.id}/messages`, () => answer);
  await page.reload();
  await page.waitFor('!!document.querySelector(".act-person")', 'Start', 40000);
  await openSocial(page);
  await step('Liste: Layout', () => layoutCheck(page, '.soc'));
  await social(page, `m.showChat(${JSON.stringify(bob.id)})`);
  await page.waitFor(`document.querySelectorAll('.msg').length > 5`, 'Nachrichten');
  await sleep(800);
  await step('Chat: Layout', () => layoutCheck(page, '.chat'));
  const texts = () => page.eval(`[...document.querySelectorAll('.msg-line')].slice(-4).map((e) => e.className + ' | ' + e.innerText.replace(/\\n+/g, ' / '))`);
  const write = async (t) => {
    await page.click('.chat-compose textarea');
    await page.type(t);
  };
  const press = () => page.tap('.chat-send');
  await step('Senden: steht sofort da, Feld leer, Fokus bleibt', async () => {
    answer = { raw: true, status: 500, body: {}, delay: 1500 };
    await write('Sofort da');
    await press();
    await sleep(60);
    const now = await page.eval(`({ last: [...document.querySelectorAll('.msg-text')].at(-1).innerText, value: document.querySelector('.chat-compose textarea').value, focus: document.activeElement.tagName })`);
    assert.deepEqual(now, { last: 'Sofort da', value: '', focus: 'TEXTAREA' });
  });
  await step('Fehler: „Nicht gesendet“, erneut senden klappt, nicht doppelt', async () => {
    await page.waitFor(`!!document.querySelector('.chat-failed')`, 'Nicht gesendet');
    await sleep(500);
    await shot(page, 'handy-16-nicht-gesendet');
    answer = { pass: true };
    await page.tap('.chat-failed button');
    await page.waitFor(`!document.querySelector('.chat-failed') && !document.querySelector('.msg-line.sending')`, 'gesendet');
    await sleep(500);
    assert.equal(await page.eval(`[...document.querySelectorAll('.msg-text')].filter((e) => e.innerText === 'Sofort da').length`), 1);
  });
  await step('Schnell hintereinander: Reihenfolge stimmt, nichts doppelt, Zeile bleibt dieselbe', async () => {
    const seen = [];
    for (const t of ['eins', 'zwei', 'drei']) {
      await write(t);
      await press();
    }
    await page.eval(`(() => { window.__row = [...document.querySelectorAll('.chat-row')].at(-1); })()`);
    for (let i = 0; i < 20; i++) {
      seen.push(await page.eval(`[...document.querySelectorAll('.msg-text')].map((e) => e.innerText).filter((t) => ['eins', 'zwei', 'drei'].includes(t)).join()`));
      await sleep(50);
    }
    assert.deepEqual([...new Set(seen)], ['eins,zwei,drei']);
    assert.equal(await page.eval(`window.__row.isConnected`), true);
    return texts();
  });
  await step('Bob schreibt: kommt an und die Ansicht bleibt unten', async () => {
    must(await stack.service.post('bob', `/v1/threads/${alice.id}/messages`, { type: 'text', text: 'Hallo von Bob' }));
    await page.waitFor(`[...document.querySelectorAll('.msg-text')].at(-1).innerText === 'Hallo von Bob'`, 'Nachricht von Bob');
    assert.equal(await page.eval(`[...document.querySelectorAll('.chat-row')].at(-1).className`), 'chat-row fresh');
    await sleep(500);
    assert.ok(await page.eval(`(() => { const l = document.querySelector('.chat-log'); return l.scrollHeight - l.scrollTop - l.clientHeight < 4; })()`));
  });
  await step('Tastatur auf: letzte Nachricht und Feld bleiben sichtbar', async () => {
    await page.resize(390, 460);
    await sleep(600);
    const box = await page.eval(`(() => { const c = document.querySelector('.chat-compose').getBoundingClientRect(); const m = [...document.querySelectorAll('.msg')].at(-1).getBoundingClientRect(); return { h: innerHeight, compose: Math.round(c.bottom), msg: Math.round(m.bottom), top: Math.round(c.top) }; })()`);
    await shot(page, 'handy-17-tastatur');
    await page.resize(390, 844);
    await sleep(400);
    assert.ok(box.compose <= box.h && box.msg <= box.top, JSON.stringify(box));
    return box;
  });
  await step('Reaktion steht sofort und wird zurückgenommen', async () => {
    const pick = async () => {
      await page.eval(`[...document.querySelectorAll('.msg')].at(-1).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
      await page.waitFor(`!!document.querySelector('.msg-react-bar')`, 'Leiste');
      await sleep(300);
      await page.tap('.msg-react-bar button');
    };
    await pick();
    await page.waitFor(`!!document.querySelector('.chat-row:last-of-type .msg-reacts')`, 'Herz');
    await sleep(700);
    await pick();
    await page.waitFor(`![...document.querySelectorAll('.chat-row')].at(-1).querySelector('.msg-reacts')`, 'Herz weg');
  });
  await step('Reaktionsleiste ganz oben bleibt im Bild', async () => {
    await page.eval(`document.querySelector('.chat-log').scrollTop = 0`);
    await page.eval(`document.querySelector('.msg').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
    await sleep(500);
    const b = await page.eval(`(() => { const r = document.querySelector('.msg-react-bar').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right)]; })()`);
    await page.press('Escape');
    assert.ok(b[0] >= 0 && b[1] >= 60 && b[2] <= 390, String(b));
    return b;
  });
  // Zurück-Taste wie in native/android.js: erst cancel am obersten Fenster, sonst app:close-panel
  await step('Zurück-Taste schließt nur die Reaktionsleiste', async () => {
    await page.eval(`document.querySelector('.msg').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
    await page.waitFor(`!!document.querySelector('.msg-react-bar')`, 'Leiste');
    await sleep(200);
    const goOn = await page.eval(`(() => { const top = [...document.querySelectorAll('dialog[open]')].at(-1); return top ? top.dispatchEvent(new Event('cancel', { cancelable: true })) : window.dispatchEvent(new CustomEvent('app:close-panel', { cancelable: true })); })()`);
    await sleep(400);
    const now = await page.eval(`({ bar: !!document.querySelector('.msg-react-bar'), chat: !!document.querySelector('.chat') })`);
    assert.deepEqual({ goOn, ...now }, { goOn: false, bar: false, chat: true });
    return page.eval(`document.querySelectorAll('dialog[open]').length + ' Fenster offen'`);
  });
  if (!(await page.eval(`!!document.querySelector('.chat')`))) await social(page, `m.showChat(${JSON.stringify(bob.id)})`);
  await step('Neuer Titel bei Bob: Kopf wechselt', async () => {
    await page.waitFor(`document.querySelector('.chat-head')?.innerText.includes('Stronger')`, 'Stronger');
    playing(stack, IDS.hellsBells);
    await sleep(11000);
    await page.eval(`window.dispatchEvent(new Event('focus'))`);
    await page.waitFor(`document.querySelector('.chat-head').innerText.includes('Hells Bells')`, 'Hells Bells');
  });
  await step('Karte: Abspielen wird zu Anhalten', async () => {
    await page.tap('.chat-play[aria-label="Stronger abspielen"]');
    await page.waitFor(`!!document.querySelector('.chat-play[aria-label="Stronger anhalten"]')`, 'Anhalten');
    await page.tap('.chat-play[aria-label="Stronger anhalten"]');
    await page.waitFor(`!!document.querySelector('.chat-play[aria-label="Stronger abspielen"]')`, 'Abspielen');
  });
  await step('Rückblick ansehen spielt den ganzen Rückblick', async () => {
    await page.eval(`document.querySelector('.msg-wrapped').scrollIntoView({ block: 'center' })`);
    await page.waitFor(`!!document.querySelector('.msg-wrapped-play')`, 'Knopf');
    await page.tap('.msg-wrapped');
    await page.waitFor(`document.querySelectorAll('dialog[open]').length > 1`, 'Rückblick offen');
    await sleep(2500);
    await shot(page, 'handy-18-rueckblick-offen');
    const label = await page.eval(`[...document.querySelectorAll('dialog[open]')].at(-1).getAttribute('aria-label')`);
    await page.press('Escape');
    await page.waitFor(`document.querySelectorAll('dialog[open]').length === 1`, 'wieder zu');
    return label;
  });
  await step('Karte öffnet das Album', async () => {
    await page.tap('.chat-card-open[aria-label="Album zu Stronger öffnen"]');
    await page.waitFor(`!!document.querySelector('.view-album')`, 'Album');
  });
  await page.goto(stack.web);
  await page.waitFor('!!document.querySelector(".act-person")', 'Start', 40000);
  await openSocial(page);
  await social(page, `m.showProfile(${JSON.stringify(bob.id)})`);
  await page.waitFor(`!!document.querySelector('.prof-common')`, 'Profil');
  await sleep(900);
  await step('Profil: Layout', () => layoutCheck(page, '.prof'));
  await step('Browser ohne Fehler', () => assert.deepEqual(page.errors, []));
  await page.close();

  // Laden und Offline: Antworten festhalten bzw. scheitern lassen
  const p2 = await newDevice(browser, stack, 'handy2', { ...VIEWS.handy, cpu: 1, media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await dress(p2, stack);
  await p2.run((id) => localStorage.setItem(`musikapp.chatNoticeSeen.${id}`, '1'), alice.id);
  await openSocial(p2);
  await p2.waitFor(`!!document.querySelector('.soc-friend')`, 'Freunde');
  await p2.fake('*/api/music/social/profiles/*', () => ({ raw: true, delay: null }));
  await p2.fake('*/api/music/social/threads/*/messages*', () => ({ raw: true, delay: null }));
  await social(p2, `m.showProfile(${JSON.stringify(bob.id)})`);
  await sleep(900);
  await shot(p2, 'handy-19-profil-laedt');
  await social(p2, `m.showChat(${JSON.stringify(bob.id)})`);
  await sleep(900);
  await shot(p2, 'handy-20-chat-laedt');
  await step('Bewegung reduzieren: nichts bewegt sich im Chat', async () => {
    const n = await p2.eval(`document.getAnimations().filter((a) => a.effect?.target?.closest?.('.chat, .soc') && a.playState === 'running').map((a) => a.animationName || a.transitionProperty)`);
    assert.deepEqual(n, []);
  });
  await p2.close();
} catch (e) {
  bad += 1;
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  console.log(bad ? `${bad} fehlgeschlagen` : 'alles grün');
  process.exit(bad ? 1 : 0);
}
