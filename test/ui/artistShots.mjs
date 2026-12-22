// Bildschirmfotos und Messung für Künstlerseite, Credits und Cover-Großansicht (kein Teil von npm test).
// Aufruf: SHOTS=/ordner BILDER=/ordner-mit-jpg node test/ui/artistShots.mjs [shots|motion|perf]   (NUR=handy beschränkt Geräte)
// BILDER: a-*.jpg sind Künstlerfotos, c-*.jpg Cover. Nur der Wegwerf-Teststand, nie das echte Konto.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const DIR = process.env.BILDER;
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.jpg')).sort();
const PHOTOS = files.filter((f) => f.startsWith('a-'));
const COVERS = files.filter((f) => f.startsWith('c-'));
const id = (prefix, n) => prefix.repeat(32).slice(0, 32 - String(n).length) + n;
const MIN = 600000000;
const LONG = 'Das außergewöhnliche Sinfonieorchester der Vereinigten Musikfreunde Niederösterreich';
// (Der erste trägt die Kennung von Kanye West aus fakeJellyfin.mjs: In der gebauten Fassung führt sein Name auf der
// Albumseite hierher.) Künstler: mit Foto, mit hellem Foto, mit sehr langem Namen, ohne eigenes Bild; dazu einer ganz ohne alles
const CAST = [
  { id: id('a', 1), name: 'Nordlicht', photo: 'a-Astronaut.jpg' },
  { id: id('9', 2), name: 'Rio Azul', photo: 'a-Cocktail.jpg' },
  { id: id('9', 3), name: LONG, photo: 'a-Dog.jpg' },
  { id: id('9', 4), name: 'Mara Voss', photo: null },
  { id: id('9', 5), name: 'Stille Post', photo: null, bare: true },
];
const SIMILAR = ['Dog', 'Owl', 'Parrot', 'Cat', 'Chameleon', 'Fish', 'Cocktail'].map((f, i) => ({ id: id('8', i + 1), name: ['Golden Hour', 'Nachteule', 'Papagei', 'Samt & Pfote', 'Farbwechsel', 'Tiefsee', 'Strandgut'][i], photo: `a-${f}.jpg` }));
const ALBUM_NAMES = ['Mondstaub', 'Leise Stunden', 'Unter Strom', 'Gegenverkehr', 'Honig', 'Farbkasten und andere Geschichten aus der Vorstadt'];
const SINGLE_NAMES = ['Startrampe', 'Flutlicht', 'Sonnenseite', 'Reis'];
const TITLES = ['Mare Tranquillitatis', 'Erdaufgang', 'Kein Wind', 'Funkstille', 'Schwerelos (feat. Golden Hour)', 'Rückseite', 'Staub auf dem Visier', 'Heimweg', 'Sechstel', 'Landung'];
const images = new Map([...CAST, ...SIMILAR].filter((a) => a.photo).map((a) => [a.id, a.photo]));
const songs = new Map();
function world(a) {
  const ref = { Id: a.id, Name: a.name };
  const base = (n, name, count, year) => {
    const key = id('7', `${CAST.indexOf(a)}${String(n).padStart(2, '0')}`);
    images.set(key, COVERS[n % COVERS.length]);
    return { Id: key, Name: name, Type: 'MusicAlbum', AlbumArtist: a.name, AlbumArtists: [ref], Artists: [a.name], ArtistItems: [ref], ProductionYear: year, ChildCount: count, RunTimeTicks: count * 4 * MIN, ImageTags: { Primary: `t${n}` }, UserData: {} };
  };
  const albums = a.bare ? [] : [...ALBUM_NAMES.map((n, i) => base(i, n, 11, 2024 - i * 2)), ...SINGLE_NAMES.map((n, i) => base(i + 6, n, 1, 2025 - i))];
  const tracks = TITLES.slice(0, a.bare ? 2 : 10).map((name, i) => {
    const album = albums[i % 6] || { Id: id('7', 999), Name: 'Sampler' };
    const track = {
      Id: id('6', `${CAST.indexOf(a)}${String(i).padStart(2, '0')}`), Name: name, Type: 'Audio', MediaType: 'Audio', Album: album.Name, AlbumId: album.Id, AlbumArtist: a.name, AlbumArtists: [ref], AlbumPrimaryImageTag: 't1',
      Artists: [a.name], ArtistItems: [ref], IndexNumber: i + 1, ParentIndexNumber: 1, RunTimeTicks: (3 + (i % 3)) * MIN, ImageTags: {}, UserData: { IsFavorite: i === 1, PlayCount: a.bare ? 0 : 148 - i * 13 }, Container: 'wav',
      People: [['Mara Voss', 'Composer'], ['Jonas Reuter', 'Composer'], ['Lena Kraft', 'Lyricist'], [a.name, 'Lyricist'], ['Mara Voss', 'Producer'], ['Tim Abendroth', 'Producer'], ['Studio Hafenkante', 'Engineer'], ['Pia Lindqvist', 'Mixer']].map(([Name, Type]) => ({ Name, Type })),
    };
    songs.set(track.Id, track);
    return track;
  });
  const bio = `${a.name} schreibt seit 2014 Lieder über weite Wege und leise Orte. Die ersten Aufnahmen entstanden in einer Garage, die Platten danach auf Reisen. `.repeat(4);
  return { item: { Id: a.id, Name: a.name, Type: 'MusicArtist', ImageTags: a.photo ? { Primary: 'p' } : {}, Overview: a.bare ? '' : bio }, albums, tracks };
}
const WORLDS = new Map(CAST.map((a) => [a.id, world(a)]));
const stall = { on: false };

// Vor das nachgebaute Jellyfin gesetzt: beantwortet nur, was zu diesen Künstlern gehört
const create = http.createServer.bind(http);
http.createServer = (handler) =>
  create((req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.replace(/^\/Users\/[0-9a-f]{32}(?=\/Items)/, '');
    const get = (name) => [...url.searchParams].find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] || '';
    const json = (body) => {
      // Hält der Teststand gerade an, wartet die Antwort (sonst blieben die Verbindungen des Browsers belegt)
      const send = () => {
        if (stall.on) return void setTimeout(send, 100);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      return send();
    };
    const items = (list) => json({ Items: list.slice(0, Number(get('limit')) || list.length), TotalRecordCount: list.length, StartIndex: 0 });
    const image = /^\/Items\/([0-9a-f]{32})\/Images/.exec(p);
    if (image && images.has(image[1])) {
      const body = fs.readFileSync(path.join(DIR, images.get(image[1])));
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': body.length });
      return res.end(body);
    }
    const one = /^\/Items\/([0-9a-f]{32})$/.exec(p)?.[1];
    if (one && WORLDS.has(one)) return json(WORLDS.get(one).item);
    if (one && songs.has(one)) return json(songs.get(one));
    if (/^\/Artists\/(9{20,}\d+|a{31}1)\/Similar$/.test(p)) return items(SIMILAR.map((s) => ({ Id: s.id, Name: s.name, Type: 'MusicArtist', ImageTags: { Primary: 'p' }, GenreItems: [] })));
    const who = WORLDS.get(get('artistIds')) || WORLDS.get(get('albumArtistIds'));
    if (p === '/Items' && who) return items(get('includeItemTypes') === 'MusicAlbum' ? who.albums : who.tracks);
    const parent = [...WORLDS.values()].find((w) => w.albums.some((a) => a.Id === get('parentId')));
    if (p === '/Items' && parent) return items(parent.tracks);
    const album = [...WORLDS.values()].flatMap((w) => w.albums).find((a) => a.Id === one);
    if (album) return json(album);
    return handler(req, res);
  });

const { newDevice, startStack, launchBrowser, sleep, measureScroll, trace, layoutCheck, SCROLLER } = await import('./dnaProbe.mjs');
const { inspect } = await import('./pruefBlick.mjs');
const SHOTS = process.env.SHOTS;
const VIEWS = {
  handy: { width: 390, height: 844, mobile: true },
  pc: { width: 1280, height: 800 },
  tablet: { width: 1180, height: 820, mobile: true, tablet: true },
  breit: { width: 1920, height: 1080 },
};
const what = process.argv[2] || 'shots';
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const shot = async (page, name) => {
  fs.mkdirSync(path.dirname(`${SHOTS}/${name}`), { recursive: true });
  await page.screenshot(`${SHOTS}/${name}.png`);
  if (process.env.PRUEFEN) for (const line of await inspect(page, `${SHOTS}/${name}.pruef.png`)) console.log(`${name}: ${line}`);
};
const open = (page, view) => page.eval(`import('/src/musicNav.js').then((m) => m.openInMusic(${JSON.stringify(view)}))`);
// Öffnet eine Künstlerseite so, wie es ein Künstlername irgendwo in der App tut (musicNav.js)
const openArtist = async (page, a) => {
  if (process.env.BUILD) {
    await page.click('js:[...document.querySelectorAll(".album-card .card")].find((b) => b.innerText.includes("Kanye West"))');
    await page.click('js:[...document.querySelectorAll(".view-album button")].find((b) => b.innerText.trim() === "Kanye West" && b.offsetParent)');
  }
  else await open(page, { type: 'artist', id: a.id, name: a.name });
  await page.waitFor(`document.querySelector('.view-artist h1')?.textContent === ${JSON.stringify(a.name)}`, a.name);
};
const scrollTo = (page, y) => page.eval(`document.querySelector('${SCROLLER}').scrollTop = ${y}`);
try {
  for (const [name, view] of Object.entries(VIEWS)) {
    if (process.env.NUR && !process.env.NUR.split(',').includes(name)) continue;
    const page = await newDevice(browser, stack, name, { ...view, cpu: what === 'perf' ? 4 : 1 });
    // Schärfe wie am Gerät
    if (what !== 'perf') await page.cdp('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: view.mobile ? 2 : 1, mobile: Boolean(view.mobile) });
    if (what === 'shots') {
      for (const [a, key] of CAST.map((a, i) => [a, ['foto', 'hell', 'lang', 'ohne-bild', 'nichts'][i]])) {
        if (name !== 'handy' && name !== 'pc' && key !== 'foto' && key !== 'lang') continue;
        await openArtist(page, a);
        await sleep(1600);
        await shot(page, `${name}-${key}`);
        if (key === 'foto') {
          const steps = name === 'handy' ? [180, 420, 1000, 1700, 2400] : [220, 520, 1100, 1800];
          for (const y of steps) {
            await scrollTo(page, y);
            await sleep(500);
            await shot(page, `${name}-${key}-${y}`);
          }
        }
        const check = await layoutCheck(page);
        console.log(name, key, JSON.stringify({ hscroll: check.hscroll, overflow: check.overflow, small: check.small }));
      }
      // Credits: Fenster aus dem Titelmenü
      if (name !== 'breit') {
        await openArtist(page, CAST[0]);
        await sleep(900);
        await page.eval(`document.documentElement.dataset.input = 'pointer'; import('/src/credits.jsx').then((m) => m.openCredits({ id: '${WORLDS.get(CAST[0].id).tracks[4].Id}', name: 'Schwerelos (feat. Golden Hour)', artist: 'Nordlicht, Golden Hour', imageId: '${WORLDS.get(CAST[0].id).albums[4].Id}', album: 'Honig' }))`);
        await sleep(1200);
        await shot(page, `${name}-credits`);
        await page.press('Escape');
        await sleep(500);
        const al = WORLDS.get(CAST[0].id).albums[0];
        await open(page, { type: 'album', id: al.Id, name: al.Name });
        await page.waitFor(`!!document.querySelector('.view-album .cover[data-open]')`, 'Album');
        await sleep(900);
        await page.click('.view-album .cover[data-open]');
        await sleep(1000);
        await shot(page, `${name}-grossansicht`);
      }
    }
    if (what === 'fehlend') {
      await page.fake('*/api/requests/lookup*', (url) => (url.includes('nichts') ? { found: false } : { found: true, artist: 'Nordlicht', album: 'Mondstaub (Deluxe Edition)', year: 2024, cover: `/api/music/jf/Items/${WORLDS.get(CAST[0].id).albums[0].Id}/Images/Primary?fillWidth=640`, tracks: TITLES.map((t, i) => ({ disc: 1, no: i + 1, name: t, ms: 200000 + i * 9000 })) }));
      for (const title of ['Erdaufgang', 'nichts']) {
        await open(page, { type: 'wanted', id: title, artist: 'Nordlicht', title, album: title === 'nichts' ? null : 'Mondstaub (Deluxe Edition)' });
        await sleep(1800);
        await shot(page, `${name}-fehlend-${title === 'nichts' ? 'unbekannt' : 'album'}`);
      }
    }
    // Lesbarkeit im schlimmsten Fall: ganz weißes Foto. Text ausblenden, die hellste Stelle hinter Name und Angaben messen
    if (what === 'kontrast') {
      images.set(CAST[0].id, 'a-Weiss.jpg');
      images.set(CAST[2].id, 'a-Weiss.jpg');
      for (const a of [CAST[0], CAST[2]]) {
        await openArtist(page, a);
        await sleep(1500);
        const boxes = await page.eval(`[...document.querySelectorAll('.artist-head h1, .artist-head p')].filter((e) => e.offsetParent).map((e) => { const range = document.createRange(); range.selectNodeContents(e); const r = range.getBoundingClientRect(); e.style.color = 'transparent'; return [e.tagName, r.x, r.y, r.width, r.height].map((v) => (typeof v === 'number' ? Math.round(v) : v)); })`);
        await sleep(300);
        const key = `${name}-kontrast-${CAST.indexOf(a)}`;
        await shot(page, key);
        console.log(JSON.stringify({ bild: key, boxes, dichte: view.mobile ? 2 : 1 }));
      }
    }
    if (what === 'motion' && (name === 'handy' || name === 'pc')) {
      await page.cdp('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: 1, mobile: Boolean(view.mobile) });
      const film = async (key, count) => {
        for (let i = 0; i < count; i++) await shot(page, `${name}-${key}-${String(i).padStart(2, '0')}`);
      };
      // Ladezustand: Server antwortet nicht; einmal mit Bild aus der Karte, einmal nur mit dem Namen
      stall.on = true;
      await open(page, { type: 'artist', id: CAST[2].id, name: 'Golden Hour', imageId: CAST[2].id });
      await sleep(1200);
      await shot(page, `${name}-laden-karte`);
      await open(page, { type: 'artist', id: CAST[1].id, name: CAST[1].name });
      await sleep(1200);
      await shot(page, `${name}-laden-name`);
      stall.on = false;
      // Kopf beim Scrollen, mit Statusleiste und laufender Coverfarbe wie am Handy
      if (view.mobile) await page.eval(`document.documentElement.style.setProperty('--edge-top', '32px')`);
      await page.eval(`document.documentElement.style.setProperty('--cover-ambient', '#7a2f12')`);
      await openArtist(page, CAST[0]);
      await sleep(1500);
      for (const y of [0, 60, 140, 220, 300, 380, 440, 500, 560, 640]) {
        await scrollTo(page, y);
        await sleep(350);
        await shot(page, `${name}-kopf-${String(y).padStart(3, '0')}`);
      }
      const album = WORLDS.get(CAST[0].id).albums[0];
      await open(page, { type: 'album', id: album.Id, name: album.Name });
      await page.waitFor(`!!document.querySelector('.view-album .cover[data-open]')`, 'Album');
      await sleep(900);
      await page.cdp('Animation.enable');
      await page.cdp('Animation.setPlaybackRate', { playbackRate: 0.5 });
      await page.click('.view-album .cover[data-open]');
      await film('auf', 8);
      await sleep(900);
      await page.eval(`document.querySelector('.cover-zoom-close').click()`);
      await film('zu', 8);
      await sleep(900);
      // Schließen mitten im Öffnen
      await page.click('.view-album .cover[data-open]');
      await sleep(120);
      const rect = `(() => { const r = document.querySelector('.cover-zoom-frame')?.getBoundingClientRect(); return r && [r.x, r.y, r.width].map(Math.round); })()`;
      const before = await page.eval(rect);
      const after = await page.eval(`(() => { document.querySelector('.cover-zoom-close').click(); return ${rect}; })()`);
      await sleep(900);
      console.log(name, 'Umkehr mitten im Öffnen: vorher', before, 'nachher', after, 'zu:', await page.eval(`!document.querySelector('.cover-zoom')`));
    }
    if (what === 'perf') {
      await openArtist(page, CAST[0]);
      await sleep(2500);
      for (let i = 0; i < 3; i++) console.log(name, 'scroll', JSON.stringify(await measureScroll(page, SCROLLER)));
      console.log(name, 'trace', JSON.stringify(await trace(page, () => measureScroll(page, SCROLLER))));
    }
    if (page.errors.length) console.log(name, 'Fehler:', page.errors.slice(0, 5));
    await page.close();
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
