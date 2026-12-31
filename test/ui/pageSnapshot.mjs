// Stil-Schnappschuss der Seiten (Geschwister von styleSnapshot.mjs, der den großen Player abdeckt): nimmt für Startseite,
// Suche, Bibliothek, Album, Playlist, Künstler, Statistik (Ich/Freunde), Zuletzt gehört, Freunde, Profil (eigenes und das eines Freundes),
// Chat und Einstellungen auf Handy 390, Tablet 1024 (forceTablet) und PC 1400 von jedem Element im Dokument die
// berechneten Stile auf (alle Eigenschaften, dazu ::before, ::after, ::placeholder und die Box). Dazu je Seite für bis zu
// 24 bedienbare Elemente :hover und :focus-visible (Taste gedrückt, dann focus()), jeweils mit dem Element und seinen Kindern.
// Zweck: Umbauten an den Stylesheets beweisbar ohne sichtbare Änderung. Vergleichen: styleSnapshot.mjs compare / noise
// (gleiches Dateiformat). Aufruf:
//   node test/ui/pageSnapshot.mjs record <Ordner>      (ONLY=pc-1400x900 beschränkt auf Geräte, SCENES=home,album auf Seiten)
// Nie das echte Konto: nur startStack() aus checklistStack.mjs.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS } from './fakeJellyfin.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const DEVICES = [
  { name: 'handy-390x844', width: 390, height: 844, mobile: true },
  { name: 'tablet-1024x768', width: 1024, height: 768, mobile: true, tablet: true },
  { name: 'pc-1400x900', width: 1400, height: 900 },
];

// Läuft im Browser: alle Elemente im Dokument mit allen berechneten Eigenschaften
const COLLECT = `(() => {
  const keyOf = (el, parentKey, counts) => {
    const base = el.tagName.toLowerCase() + [...el.classList].sort().map((c) => '.' + c).join('');
    const n = (counts[base] = (counts[base] || 0) + 1);
    return parentKey + '>' + base + (n > 1 ? '#' + n : '');
  };
  const read = (cs) => {
    const out = {};
    for (let i = 0; i < cs.length; i++) {
      const name = cs[i];
      if (name.startsWith('--')) continue;
      out[name] = cs.getPropertyValue(name);
    }
    return out;
  };
  const pseudo = (el, which) => {
    const cs = getComputedStyle(el, which);
    if (which === '::placeholder') return el.matches('input, textarea') ? read(cs) : null;
    const content = cs.content;
    if (content === 'none' || content === 'normal') return null;
    return read(cs);
  };
  const result = {};
  const walk = (el, parentKey, counts) => {
    if (['SCRIPT', 'STYLE', 'LINK', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) return;
    const key = keyOf(el, parentKey, counts);
    const r = el.getBoundingClientRect();
    const entry = { style: read(getComputedStyle(el)), box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10) };
    for (const which of ['::before', '::after', '::placeholder']) {
      const p = pseudo(el, which);
      if (p) entry[which] = p;
    }
    result[key] = entry;
    const mine = {};
    for (const child of el.children) walk(child, key, mine);
  };
  walk(document.body, '', {});
  return result;
})()`;

const FREEZE = `(() => {
  for (const a of document.getAnimations({ subtree: true })) {
    try {
      const t = a.effect?.getComputedTiming?.();
      if (t && Number.isFinite(t.endTime)) a.finish();
      else { a.pause(); a.currentTime = 0; }
    } catch {}
  }
  return true;
})()`;

// Bedienbare, sichtbare Elemente (Dokumentreihenfolge), gleichmäßig auf höchstens 24 verteilt
const PICK = `(() => {
  const all = [...document.querySelectorAll('button, a[href], input, textarea, select, [role="tab"], [role="menuitem"], [role="radio"], [role="switch"], .card, .track')]
    .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.disabled && !e.closest('[inert]'));
  const step = Math.max(1, all.length / 24);
  const out = [];
  for (let i = 0; i < all.length && out.length < 24; i += step) out.push(all[Math.floor(i)]);
  return out;
})()`;
const COLLECT_ONE = (index) => `(() => {
  const el = ${PICK}[${index}];
  if (!el) return null;
  const read = (cs) => { const out = {}; for (let i = 0; i < cs.length; i++) { const n = cs[i]; if (!n.startsWith('--')) out[n] = cs.getPropertyValue(n); } return out; };
  const label = (e) => e.tagName.toLowerCase() + [...e.classList].sort().map((c) => '.' + c).join('');
  const out = {};
  const walk = (e, key) => { out[key] = { style: read(getComputedStyle(e)), box: [0, 0, 0, 0] }; let n = 0; for (const c of e.children) walk(c, key + '>' + label(c) + '#' + n++); };
  walk(el, ${index} + ':' + label(el));
  return out;
})()`;

async function states(page, dir, name) {
  const count = await page.eval(`${PICK}.length`);
  const result = {};
  for (let i = 0; i < count; i++) {
    const box = await page.eval(`(() => { const el = ${PICK}[${i}]; el.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await page.hoverAt(box.x, box.y);
    await sleep(40);
    await page.eval(FREEZE);
    for (const [k, v] of Object.entries((await page.eval(COLLECT_ONE(i))) || {})) result[`hover:${k}`] = v;
    await page.hoverAt(1, 1);
    // Tastatur-Fokus: nach einer Tastenhandlung gilt focus() als :focus-visible
    await page.press('Shift');
    await page.eval(`(() => { ${PICK}[${i}].focus(); return true; })()`);
    await sleep(40);
    await page.eval(FREEZE);
    for (const [k, v] of Object.entries((await page.eval(COLLECT_ONE(i))) || {})) result[`focus:${k}`] = v;
    await page.eval(`document.activeElement?.blur?.()`);
  }
  await page.eval(`(() => { for (const e of [document.scrollingElement, ...document.querySelectorAll('*')]) if (e && (e.scrollTop || e.scrollLeft)) { e.scrollTop = 0; e.scrollLeft = 0; } return true; })()`);
  await sleep(200);
  fs.writeFileSync(path.join(dir, `${name}.zustaende.json.gz`), zlib.gzipSync(JSON.stringify(result)));
}

async function capture(page, dir, name) {
  await sleep(1400);
  await page.eval(FREEZE);
  await sleep(80);
  const data = await page.eval(COLLECT);
  fs.writeFileSync(path.join(dir, `${name}.json.gz`), zlib.gzipSync(JSON.stringify(data)));
  await page.screenshot(path.join(dir, `${name}.png`));
  await states(page, dir, name);
}

const clickText = (page, selector, text) =>
  page.click(`js:[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.innerText.trim() === ${JSON.stringify(text)} && e.getClientRects().length)`);
const home = async (page, stack) => {
  await page.goto(stack.web);
  await page.waitFor('!!document.querySelector(".track, .card")', 'Startseite', 30000);
  await sleep(800);
};
async function closeAll(page) {
  for (let i = 0; i < 4 && (await page.run(() => Boolean(document.querySelector('dialog[open]')))); i++) {
    await page.press('Escape');
    await sleep(400);
  }
}
async function menu(page, entry) {
  const trigger = (await page.eval(`!!document.querySelector('button[aria-label="Konto und Menü"]')`)) ? 'button[aria-label="Konto und Menü"]' : 'button[aria-label="Menü öffnen"]';
  await page.click(trigger);
  await sleep(500);
  await page.click(`js:[...document.querySelectorAll('[role=menuitem], [role=menu] button, .phone-menu-links button')].find((e) => e.innerText.trim() === ${JSON.stringify(entry)} && e.getClientRects().length)`);
  await sleep(900);
}

const SCENES = {
  home: async (page, stack, dir) => {
    await home(page, stack);
    await capture(page, dir, 'home');
  },
  suche: async (page, stack, dir) => {
    await home(page, stack);
    if (await page.eval(`!!document.querySelector('input[aria-label="Musik durchsuchen"]')`)) await page.click('input[aria-label="Musik durchsuchen"]');
    else {
      await clickText(page, 'button, a', 'Suche');
      await sleep(600);
      await page.click('input[type="search"], input[aria-label*="durchsuchen"], input[placeholder]');
    }
    await page.type('kanye');
    await page.waitFor(`[...document.querySelectorAll('h2')].some((h) => h.innerText === 'Titel')`, 'Suchergebnis');
    await capture(page, dir, 'suche');
  },
  bibliothek: async (page, stack, dir) => {
    await home(page, stack);
    if (!(await page.eval(`!!document.querySelector('.side-lib')`))) {
      await clickText(page, 'button, a', 'Bibliothek');
      await sleep(900);
    }
    await capture(page, dir, 'bibliothek');
    if (await page.eval(`[...document.querySelectorAll('button')].some((e) => e.innerText.trim() === 'Alben' && e.getClientRects().length)`)) {
      await clickText(page, 'button', 'Alben');
      await capture(page, dir, 'bibliothek-alben');
    }
  },
  album: async (page, stack, dir) => {
    await home(page, stack);
    await page.click(`js:[...document.querySelectorAll(".card")].find((e) => e.innerText.split("\\n")[0] === "Graduation" && e.getClientRects().length)`);
    await page.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Graduation') && document.querySelectorAll('.tracks .track').length > 0`, 'Album');
    await sleep(1000);
    await capture(page, dir, 'album');
  },
  playlist: async (page, stack, dir) => {
    await home(page, stack);
    await page.eval(`import('/src/musicNav.js').then((m) => m.openInMusic(${JSON.stringify({ type: 'playlist', id: IDS.rap, name: 'RAP' })}))`);
    await page.waitFor(`document.querySelectorAll('.tracks .track, .tracks li').length > 0 && [...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'RAP')`, 'Playlist');
    await sleep(1000);
    await capture(page, dir, 'playlist');
  },
  kuenstler: async (page, stack, dir) => {
    await home(page, stack);
    await page.eval(`import('/src/musicNav.js').then((m) => m.openInMusic(${JSON.stringify({ type: 'artist', id: IDS.kanye, name: 'Kanye West' })}))`);
    await page.waitFor(`[...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === 'Kanye West')`, 'Künstler');
    await sleep(1500);
    await capture(page, dir, 'kuenstler');
  },
  statistik: async (page, stack, dir) => {
    await home(page, stack);
    await menu(page, 'Statistik');
    await page.waitFor(`!!document.querySelector('.stats')`, 'Statistik');
    await capture(page, dir, 'statistik-ich');
    await page.click(`js:[...document.querySelectorAll('.stats-head .stat-tabs button, .stats button')].find((e) => e.innerText.trim() === 'Freunde' && e.getClientRects().length)`);
    await capture(page, dir, 'statistik-freunde');
  },
  verlauf: async (page, stack, dir) => {
    await home(page, stack);
    await menu(page, 'Zuletzt gehört');
    await capture(page, dir, 'zuletzt-gehoert');
  },
  freunde: async (page, stack, dir) => {
    await home(page, stack);
    await menu(page, 'Freunde');
    await capture(page, dir, 'freunde');
  },
  profil: async (page, stack, dir) => {
    await home(page, stack);
    await page.eval(`import('/src/social.js').then((m) => m.showProfile(${JSON.stringify(stack.users.bob.id)}))`);
    await page.waitFor(`!!document.querySelector('section[aria-label="Zuletzt gehört"]')`, 'Profil von Bob');
    await sleep(800);
    await capture(page, dir, 'profil-freund');
    await closeAll(page);
    await page.eval(`import('/src/social.js').then((m) => m.wantOwnProfile())`).catch(() => {});
  },
  chat: async (page, stack, dir) => {
    await home(page, stack);
    await page.eval(`import('/src/social.js').then((m) => m.showChat(${JSON.stringify(stack.users.bob.id)}))`);
    await page.waitFor(`!!document.querySelector('section.chat')`, 'Chat');
    await sleep(800);
    await capture(page, dir, 'chat');
  },
  einstellungen: async (page, stack, dir) => {
    await home(page, stack);
    await menu(page, 'Einstellungen');
    await page.waitFor(`!!document.querySelector('dialog.settings[open]')`, 'Einstellungen');
    await capture(page, dir, 'einstellungen');
    // Weitere Bereiche der Einstellungen (PC/Tablet: Seitenleiste)
    const names = await page.eval(`[...document.querySelectorAll('.set-nav button, .set-nav a')].filter((e) => e.getClientRects().length).map((e) => e.innerText.trim())`);
    for (const [i, n] of names.entries()) {
      if (i === 0) continue;
      await clickText(page, '.set-nav button, .set-nav a', n);
      await capture(page, dir, `einstellungen-${i}`);
    }
  },
};

async function recordDevice(stack, browser, device, root) {
  const dir = path.join(root, device.name);
  fs.mkdirSync(dir, { recursive: true });
  const only = process.env.SCENES ? process.env.SCENES.split(',') : null;
  for (const [name, run] of Object.entries(SCENES)) {
    if (only && !only.includes(name)) continue;
    const page = await browser.newPage({ width: device.width, height: device.height, mobile: Boolean(device.mobile), blocked: [] });
    await page.fake('*/api/music/lyrics/*', () => ({ Lyrics: [] }));
    await page.fake('*/api/videos/find*', () => ({ videos: [] }));
    try {
      await page.goto(stack.web);
      await page.run((n, tablet) => {
        localStorage.setItem('musikapp.deviceName', n);
        if (tablet) localStorage.setItem('musikapp.forceTablet', '1');
      }, `Snap ${device.name}`, Boolean(device.tablet));
      await page.reload();
      await run(page, stack, dir);
      console.log('  ok', device.name, name);
    } catch (err) {
      console.log('  FEHLER', device.name, name, err.message.split('\n')[0]);
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
}

async function record(root) {
  fs.mkdirSync(root, { recursive: true });
  const stack = await startStack();
  const browser = await launchBrowser();
  try {
    // Freunde: Bob mit Hördaten (Profil, Statistik „Freunde“, Chat)
    const bob = stack.users.bob;
    const stamp = (minutesAgo) => new Date(Date.now() - minutesAgo * 60000).toISOString().replace('T', ' ').replace('Z', '0000').slice(0, 27);
    stack.mock.state.recent[bob.id] = [[IDS.stronger, stamp(300)], [IDS.hellsBells, stamp(500)]];
    stack.mock.state.top[bob.id] = [[IDS.stronger, 12, 2880], [IDS.hellsBells, 4, 960]];
    await stack.befriend('alice', 'bob');
    await stack.service.put('bob', '/v1/me', { showRecent: true });
    const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
    for (const device of DEVICES.filter((d) => !only || only.includes(d.name))) {
      console.log('Aufnahme', device.name);
      await recordDevice(stack, browser, device, root);
    }
  } finally {
    await browser.close();
    await stack.stop();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, dir] = process.argv.slice(2);
  if (cmd === 'record' && dir) await record(path.resolve(dir));
  else console.log('Aufruf: record <Ordner>. Vergleichen mit: node test/ui/styleSnapshot.mjs compare|noise (gleiches Format)');
}
