// Bildschirmfotos für den Bereich Freunde (Liste, Aktivität, Chat, Profil, Teilen), Handy, Tablet und PC.
// Aufruf: SHOTS=/pfad [REPO=/andere/arbeitskopie] [ONLY=handy,chat] node test/ui/freundeShots.mjs
// Zwei Testkonten (Alice sitzt vor der App, Bob schreibt über den Dienst), nur der Wegwerf-Teststand.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPO = process.env.REPO || here;
const { newDevice, shot, startStack, launchBrowser, sleep, IDS } = await import(`${REPO}/test/ui/dnaProbe.mjs`);
const { png } = await import(`${REPO}/test/ui/fakeJellyfin.mjs`);
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const wanted = (...names) => !ONLY.length || names.some((n) => ONLY.includes(n));

const VIEWS = {
  handy: { width: 390, height: 844, mobile: true },
  pc: { width: 1280, height: 800, mobile: false },
  breit: { width: 1920, height: 1080, mobile: false },
  tablet: { width: 1180, height: 820, mobile: true, tablet: true },
};

// ── Cover und Profilbilder: gezeichnet, damit man Tönung und Karten beurteilen kann ──
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.max(0, Math.min(1, t))));
const N = 240;
const art = {
  sonne: png(N, (x, y) => (Math.hypot(x - 120, y - 135) < 58 ? mix([255, 214, 120], [240, 96, 70], (y - 77) / 116) : mix([74, 24, 84], [214, 84, 82], y / N))),
  wellen: png(N, (x, y) => (Math.sin(x / 17 + Math.sin(y / 23) * 2.2) + y / 90 > 1.5 ? mix([18, 96, 130], [8, 40, 74], y / N) : mix([120, 205, 200], [30, 130, 150], y / N))),
  rot: png(N, (x, y) => (Math.abs(x - y) < 26 ? [240, 230, 214] : mix([176, 28, 34], [70, 8, 16], y / N))),
  grau: png(N, (x, y) => (Math.hypot(x - 90, y - 90) < 70 ? [226, 226, 224] : mix([64, 64, 66], [22, 22, 24], y / N))),
};
const byAlbum = { [IDS.graduation]: art.sonne, [IDS.grau]: art.grau, [IDS.hells]: art.rot, [IDS.long]: art.wellen, [IDS.kanye]: art.sonne, [IDS.acdc]: art.rot, [IDS.bonez]: art.wellen };
const face = (skin, shirt, back) => png(128, (x, y) => (Math.hypot(x - 64, y - 52) < 25 ? skin : Math.hypot((x - 64) / 1.1, y - 128) < 44 ? shirt : back));
const faces = { bob: face([222, 178, 146], [36, 70, 110], [150, 176, 196]), alice: face([236, 196, 168], [140, 54, 74], [226, 206, 180]) };
const dataUrl = (buf) => `data:image/png;base64,${buf.toString('base64')}`;

async function dress(page, stack) {
  await page.fake('*/api/music/profile/image*', (url) => ({ data: url.includes(stack.users.carol.id) ? null : dataUrl(url.includes(stack.users.bob.id) ? faces.bob : faces.alice) }));
  await page.fake('*/Images/Primary*', () => ({ raw: true, delay: null }));
  page.on('Fetch.requestPaused', ({ requestId, request }) => {
    const id = /Items\/([0-9a-f]{32})\/Images\/Primary/.exec(request.url)?.[1];
    if (!id) return;
    const body = (byAlbum[id] || art.wellen).toString('base64');
    page.cdp('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body }).catch(() => {});
  });
}

export const stamp = (minutesAgo) => {
  const d = new Date(Date.now() - minutesAgo * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.1234567`;
};

const must = (res) => {
  if (res.status >= 300) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};

export function recapData() {
  const t = (id, albumId, name, artist, plays) => ({ name, artist, plays, item: { Id: id, AlbumId: albumId } });
  return {
    period: '22. Dez. 2025 bis 21. Dez. 2026', seconds: 412000, activeDays: 211, songs: 934, artistCount: 121,
    daily: Array.from({ length: 365 }, (_, i) => ((i * 977) % 9000)), weekdays: [40000, 52000, 61000, 48000, 77000, 82000, 52000],
    best: { date: '2026-07-18', seconds: 21000 }, streak: { length: 23, start: '2026-06-02', end: '2026-06-24' }, weekday: { index: 5, seconds: 82000, start: 0, end: 0 },
    artists: [{ name: 'Kanye West', plays: 420, seconds: 90000, id: IDS.kanye }, { name: 'AC/DC', plays: 210, seconds: 50000, id: IDS.acdc }, { name: 'Bonez MC', plays: 122, seconds: 30000, id: IDS.bonez }],
    albums: [{ name: 'Graduation', artist: 'Kanye West', plays: 200, id: IDS.graduation }],
    tracks: [t(IDS.stronger, IDS.graduation, 'Stronger', 'Kanye West', 88), t(IDS.hellsBells, IDS.hells, 'Hells Bells', 'AC/DC', 61), t(IDS.tagAmMeer, IDS.grau, 'Tag am Meer', 'Bonez MC', 44)],
    genres: [['Hip-Hop', 200], ['Rock', 90]],
  };
}

async function seed(stack) {
  const { alice, bob } = stack.users;
  const s = stack.service;
  await stack.befriend('alice', 'bob');
  await stack.befriend('alice', 'carol');
  stack.mock.addPlaylist(IDS.rap, bob, 'RAP');
  must(await s.put('bob', '/v1/me', { bio: 'Meistens laut, sonntags leise.', showRecent: true, favoriteTrackId: IDS.hellsBells, pinnedPlaylistIds: [IDS.rap] }));
  must(await s.put('alice', '/v1/me', { bio: 'Immer auf der Suche nach dem nächsten Lieblingsalbum.', showRecent: true, favoriteTrackId: IDS.stronger }));
  const { state } = stack.mock;
  const recent = [[IDS.stronger, stamp(5)], [IDS.hellsBells, stamp(48)], [IDS.goodLife, stamp(95)], [IDS.tagAmMeer, stamp(1500)], [IDS.flashing, stamp(1504)]];
  state.recent[bob.id] = recent;
  state.recent[alice.id] = recent.slice(1);
  const top = [[IDS.hellsBells, 41, 9000], [IDS.stronger, 33, 8000], [IDS.tagAmMeer, 18, 4000], [IDS.backInBlack, 12, 2800], [IDS.goodLife, 7, 1600]];
  state.top[bob.id] = top;
  state.top[alice.id] = [...top].reverse();
  state.perItem = [[alice.id, IDS.stronger, 25], [bob.id, IDS.stronger, 33], [alice.id, IDS.hellsBells, 12], [bob.id, IDS.hellsBells, 41], [alice.id, IDS.tagAmMeer, 9], [bob.id, IDS.tagAmMeer, 18], [bob.id, IDS.backInBlack, 12]];
  playing(stack, IDS.stronger);

  const toBob = `/v1/threads/${bob.id}`;
  const toAlice = `/v1/threads/${alice.id}`;
  const say = async (who, body, minutes, extra = 'messages') => {
    const res = must(await s.post(who, `${who === 'alice' ? toBob : toAlice}/${extra}`, body));
    times.push([res.message?.id ?? res.id, minutes]);
    return res.message ?? res;
  };
  const times = [];
  const image = fs.readFileSync(`${REPO}/test/social/wrapped.jpg`, 'base64');
  const text = (t) => ({ type: 'text', text: t });
  await say('bob', text('Hast du das neue Album schon durch?'), 2900);
  await say('alice', text('Noch nicht ganz. Die erste Hälfte ist stark'), 2895);
  await say('alice', text('die zweite muss ich noch mal in Ruhe hören'), 2894);
  await say('bob', { image, recap: recapData(), text: 'Mein Jahr in Musik' }, 1510, 'wrapped');
  await say('alice', text('211 Tage?! Respekt'), 1504);
  const song = await say('bob', { type: 'track', trackId: IDS.stronger }, 190);
  await say('bob', text('Der läuft bei mir seit gestern in Schleife'), 189);
  const share = must(await s.post('bob', '/v1/shares', { playlistId: IDS.rap, friendId: alice.id })).share;
  await say('alice', text('Kenn ich, aber lange nicht gehört. Danke!'), 60);
  await say('bob', { type: 'playlist', shareId: share.id }, 58);
  await say('alice', { type: 'track', trackId: IDS.tagAmMeer }, 34);
  await say('bob', text('Oh, der ist gut'), 12);
  const last = await say('bob', text('Wollen wir am Freitag eine Playlist für die Fahrt bauen? Ich hab schon zwölf Titel gesammelt, die alle zusammenpassen.'), 11);
  await say('alice', text('Ja, bin dabei'), 3);
  await say('alice', text('Ich schick dir heute Abend meine'), 3);
  must(await s.post('alice', `${toBob}/messages`, { type: 'reaction', target: song.id, emoji: '🔥' }));
  must(await s.post('bob', `${toAlice}/messages`, { type: 'reaction', target: last.id + 1, emoji: '👍' }));
  shift(stack, times);
  return times;
}

// Der Dienst stempelt jede Nachricht mit „jetzt“; für echte Tage und Pausen stehen die Zeiten danach in der Datei
function shift(stack, times) {
  const dir = path.join(stack.service.dir, 'chat');
  const file = path.join(dir, fs.readdirSync(dir).find((n) => n.endsWith('.jsonl')));
  const by = new Map(times);
  const out = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
    const m = JSON.parse(line);
    if (by.has(m.id)) m.at = Date.now() - by.get(m.id) * 60000;
    return JSON.stringify(m);
  });
  fs.writeFileSync(file, `${out.join('\n')}\n`);
}

export function playing(stack, id, paused = false) {
  const { bob, carol } = stack.users;
  stack.mock.state.sessions = id ? [{ UserId: bob.id, NowPlayingItem: { Id: id, Type: 'Audio' }, PlayState: { IsPaused: paused } }] : [];
  stack.mock.state.last = [[bob.id, IDS.stronger, 300], [carol.id, IDS.tagAmMeer, 7300]];
}

export { REPO, art, dress, seed, must, VIEWS, openSocial, social };

const social = (page, call) => page.eval(`import('/src/social.js').then((m) => { ${call} })`);
async function openSocial(page) {
  if (await page.eval(`!!document.querySelector('.soc')`)) return;
  // Wie ein Tipp auf „Freunde“ im Menü
  const phone = await page.eval(`!!document.querySelector('button[aria-label="Menü öffnen"]')`);
  await page.click(phone ? 'button[aria-label="Menü öffnen"]' : 'button[aria-label="Konto und Menü"]');
  await sleep(700);
  await page.click(`js:[...document.querySelectorAll('.phone-menu-links button, [role=menuitem], [role=menu] button, .side-link')].find((e) => /^Freunde/.test(e.innerText.trim()))`);
  await page.waitFor(`!!document.querySelector('.soc-list')`, 'Freunde');
}
const closeAll = (page) => page.eval(`(async () => { for (let i = 0; i < 4; i++) { const d = [...document.querySelectorAll('dialog[open]')].at(-1); if (!d) break; d.dispatchEvent(new Event('cancel', { cancelable: true })); await new Promise((r) => setTimeout(r, 450)); } })()`);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const stack = await startStack({ buildDir: process.env.BUILD || null });
  const browser = await launchBrowser();
  const { alice, bob, carol } = stack.users;
  const run = async (page, view, name, fn) => {
    if (!wanted(name, view, `${view}-${name}`)) return;
    try {
      await fn();
      await sleep(900);
      await shot(page, `${view}-${name}`);
    } catch (e) {
      console.error(`${view}-${name}: ${e.message}`);
      await shot(page, `${view}-${name}-FEHLER`).catch(() => {});
    }
  };
  try {
    const views = Object.entries(VIEWS).filter(([v]) => !ONLY.some((o) => VIEWS[o]) || ONLY.includes(v));
    const pages = {};
    for (const [view, size] of views) {
      const page = await newDevice(browser, stack, view, { ...size, cpu: 1 });
      await page.cdp('Network.setCacheDisabled', { cacheDisabled: true });
      await dress(page, stack);
      await page.run((id) => localStorage.setItem(`musikapp.chatNoticeSeen.${id}`, '1'), alice.id);
      await page.reload();
      await page.waitFor('!!document.querySelector(".track, .card")', 'Start', 40000);
      pages[view] = page;
      if (view !== 'tablet') await run(page, view, '00-keine-freunde', () => openSocial(page));
    }
    await seed(stack);
    for (const [view] of views) {
      const page = pages[view];
      page.errors.length = 0;
      const single = view === 'handy';
      await page.goto(stack.web);
      await page.waitFor('!!document.querySelector(".act-person")', 'Freunde-Reihe', 40000).catch((e) => console.error(e.message));
      await run(page, view, '01-start-reihe', () => page.eval(`document.querySelector('.act-row')?.scrollIntoView({ block: 'center' })`));
      await run(page, view, '02-aktivitaet-blatt', async () => {
        await page.click(`js:[...document.querySelectorAll('.act-person')].find((e) => e.innerText.includes('Bob'))`);
        await page.waitFor(`!!document.querySelector('.act-sheet')`, 'Blatt');
      });
      await closeAll(page);
      await run(page, view, '03-liste', () => openSocial(page));
      if (!single) await openSocial(page);
      const chat = (id) => social(page, `m.showChat(${JSON.stringify(id)})`);
      const profile = (id) => social(page, `m.showProfile(${JSON.stringify(id)})`);
      await openSocial(page);
      await chat(bob.id);
      await page.waitFor(`document.querySelectorAll('.msg').length > 5`, 'Nachrichten').catch((e) => console.error(e.message));
      await run(page, view, '04-chat-unten', async () => {});
      await run(page, view, '05-chat-karten', () => page.eval(`[...document.querySelectorAll('.msg.card')][1]?.scrollIntoView({ block: 'center' })`));
      await run(page, view, '06-chat-rueckblick', () => page.eval(`document.querySelector('.msg-wrapped')?.scrollIntoView({ block: 'center' })`));
      await run(page, view, '07-chat-reaktion', async () => {
        await page.eval(`(() => { const l = document.querySelector('.chat-log'); l.scrollTop = l.scrollHeight; })()`);
        await sleep(200);
        await page.eval(`[...document.querySelectorAll('.msg-line:not(.mine) .msg:not(.card)')].at(-1).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
      });
      await run(page, view, '08-chat-anhaengen', async () => {
        await page.click('.chat-compose-row > .icon-btn');
        await sleep(400);
        await page.click('.soc-pick input');
        await page.type('stro');
      });
      await closeAll(page);
      await openSocial(page);
      await chat(carol.id);
      await run(page, view, '09-chat-leer', () => page.waitFor(`!!document.querySelector('.chat-first')`, 'leerer Chat'));
      await closeAll(page);
      await openSocial(page).catch(() => {});
      await profile(bob.id);
      await page.waitFor(`!!document.querySelector('.prof-hero')`, 'Profil').catch((e) => console.error(e.message));
      await sleep(1200);
      await run(page, view, '10-profil-freund', async () => {});
      for (const [i, top] of [[1, 620], [2, 1240]]) await run(page, view, `11-profil-freund-${i}`, () => page.eval(`document.querySelector('.prof-body').scrollTop = ${top}`));
      await closeAll(page);
      await social(page, 'm.wantOwnProfile()');
      await sleep(1200);
      await run(page, view, '12-profil-eigen', () => page.waitFor(`!!document.querySelector('.prof-hero')`, 'eigenes Profil'));
      await run(page, view, '13-profil-eigen-unten', () => page.eval(`document.querySelector('.prof-body').scrollTop = 620`));
      await closeAll(page);
      await run(page, view, '14-teilen-titel', () => page.eval(`window.dispatchEvent(new CustomEvent('app:share', { detail: { type: 'track', id: ${JSON.stringify(IDS.stronger)}, name: 'Stronger', sub: 'Kanye West' } }))`));
      await closeAll(page);
      await run(page, view, '15-teilen-playlist', () => page.eval(`window.dispatchEvent(new CustomEvent('app:share', { detail: { type: 'playlist', id: ${JSON.stringify(IDS.rap2)}, name: 'RAP' } }))`));
      await closeAll(page);
      if (page.errors.length) console.error(view, 'Fehler im Browser:', page.errors.slice(0, 5));
      await page.close();
    }
  } catch (e) {
    console.error(e);
  } finally {
    await browser.close();
    await stack.stop();
    process.exit(0);
  }
}
