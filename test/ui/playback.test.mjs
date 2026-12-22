// Wiedergabe: Titelwechsel, Übergänge, Störungen und Pausen, die früher hängen blieben, den falschen Stand zeigten oder
// verloren gingen. Gegen den Wegwerf-Teststand (checklistStack.mjs) mit kopflosem Chromium, nie das echte Konto.
// Aufruf: node --test test/ui/playback.test.mjs   (rund eine Minute; ohne Chromium übersprungen)
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { findChromium, launchBrowser } from './browser.mjs';
import { startStack } from './checklistStack.mjs';
import { IDS, TRACKS } from './fakeJellyfin.mjs';
import { mixesChecked } from './helpers.mjs';

const skip = findChromium() ? false : 'Kein Chromium gefunden';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const song = (id) => {
  const t = TRACKS.find((item) => item.Id === id);
  return { id, name: t.Name, artist: t.Artists[0], album: t.Album, albumId: t.AlbumId, imageId: t.AlbumId, durationMs: 240000 };
};

let stack;
let browser;
let page;
// Titel, deren Musik gerade nicht kommt (Status 404: gelöscht, 502: kurz weg)
let broken;
let mixes;
// Verwandte Künstler; null: Die Bibliothek hat zu dem, was läuft, nichts Passendes
let relatives;

// Der Stand, wie ihn die App nach außen meldet, dazu das Deck, das wirklich spielt
const now = () => page.run(() => {
  const s = window.musikapp.state();
  const deck = [...document.querySelectorAll('audio')].find((a) => !a.paused && a.src);
  return { name: s.track?.name, playing: s.playing, position: s.position, sounding: deck ? decodeURIComponent(deck.src) : null, time: deck?.currentTime ?? null };
});
const load = (ids, { index = 0, position = 0, playing = true } = {}) => page.run((data) => window.musikapp.load(data), { queue: ids.map(song), index, position, playing });
const command = (name, arg) => page.run((n, a) => window.musikapp.command(n, a), name, arg);
// Spielt hörbar genau diesen Titel (Anzeige und Deck stimmen überein)
async function sounds(id, what, ms = 12000, test = () => true) {
  const end = Date.now() + ms;
  for (;;) {
    const s = await now();
    if (s.name === song(id).name && s.playing && s.sounding && (s.sounding.includes(id) || s.sounding.startsWith('blob:')) && s.time > 0.2 && test(s)) return s;
    if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(s)}`);
    await sleep(60);
  }
}
// Meldungen an Jellyfin: '' nur die Starts, '/Stopped' die Enden
const reports = (kind) => stack.fake.log.filter((line) => line.split(/[\s?]/).slice(0, 2).join(' ') === `POST /Sessions/Playing${kind}`).length;

before(async () => {
  if (skip) return;
  stack = await startStack();
  browser = await launchBrowser();
});
beforeEach(async () => {
  if (skip) return;
  // Abmelden wie beim Schließen des Fensters: Sonst gilt die vorige Seite noch als spielendes Gerät, und die Leiste zeigt deren Stand
  if (page) {
    // Die Seite wirklich verlassen (ein nachgestelltes pagehide ließ sie weiterlaufen, und sie meldete sich gleich wieder an)
    // und warten, bis der Dienst das Gerät nicht mehr führt
    await page.cdp('Page.navigate', { url: 'about:blank' }).catch(() => {});
    const listed = async () => (await (await fetch(new URL('/api/music/devices?self=pruefliste', stack.web))).json()).devices?.length;
    for (let i = 0; i < 40 && (await listed()); i++) await sleep(100);
    await page.close();
  }
  stack.fake.fault.audio = null;
  broken = new Map();
  mixes = null;
  relatives = null;
  page = await browser.newPage();
  // Medientasten mitschreiben: Kopfloses Chromium hat keine
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.keys = {}; const set = MediaSession.prototype.setActionHandler; MediaSession.prototype.setActionHandler = function (name, run) { window.keys[name] = run; return set.call(this, name, run); };` });
  await page.fake('*/Audio/*/stream*', (url) => {
    const hit = [...broken].find(([id]) => url.includes(id));
    if (!hit) return { pass: true };
    return typeof hit[1] === 'function' ? hit[1](url) : { raw: true, status: hit[1] };
  });
  await page.fake('*InstantMix*', () => (mixes ? mixes() : { pass: true }));
  await page.fake('*/api/related*', () => ({ related: [relatives || []] }));
  await page.fake('*/Items?*artistIds=*', () => (relatives ? { pass: true } : { Items: [], TotalRecordCount: 0 }));
  await page.goto(stack.web);
  await page.waitFor('!!window.musikapp && !!document.querySelector(".track, .card")', 'App bereit', 30000);
});
after(async () => {
  await browser?.close();
  await stack?.stop();
});

test('derselbe Titel zweimal hintereinander: „Weiter“ beginnt ihn von vorn', { skip }, async () => {
  await load([IDS.stronger, IDS.stronger, IDS.goodLife], { position: 100 });
  await sounds(IDS.stronger, 'läuft bei 100 s', 12000, (s) => s.time > 100);
  await page.run(() => window.musikapp.next());
  await sounds(IDS.stronger, 'zweiter Durchgang von vorn', 5000, (s) => s.time < 10);
  await page.run(() => window.musikapp.next());
  await sounds(IDS.goodLife, 'danach der nächste');
});

test('derselbe Titel zweimal: Der Übergang am Ende läuft lückenlos weiter und meldet eine neue Wiedergabe', { skip }, async () => {
  await load([IDS.stronger, IDS.stronger, IDS.goodLife], { position: 234 });
  await sounds(IDS.stronger, 'kurz vor dem Ende', 12000, (s) => s.time > 234);
  const [starts, stops] = [reports(''), reports('/Stopped')];
  await sounds(IDS.stronger, 'zweiter Durchgang', 12000, (s) => s.time < 5);
  await sleep(700);
  assert.equal(reports('/Stopped') - stops, 1, 'ein Ende gemeldet');
  assert.equal(reports('') - starts, 1, 'ein neuer Start gemeldet');
  const s = await now();
  assert.ok(s.position < 6, `Stelle ${s.position}`);
});

test('zweimal schnell „Weiter“ springt zwei Titel', { skip }, async () => {
  await load([IDS.stronger, IDS.goodLife, IDS.flashing, IDS.hellsBells]);
  await sounds(IDS.stronger, 'läuft');
  await page.run(() => {
    window.musikapp.next();
    window.musikapp.next();
  });
  await sounds(IDS.flashing, 'zwei weiter');
});

test('nach einem Übergang beginnt „Zurück“ den Titel von vorn, nicht an der gemerkten Stelle', { skip }, async () => {
  await load([IDS.stronger, IDS.goodLife], { position: 100, playing: false });
  await sleep(500);
  await page.run(() => window.dispatchEvent(new Event('pagehide')));
  await page.reload();
  await page.waitFor('window.musikapp?.state()?.track?.name === "Stronger"', 'Sitzung wieder da', 30000);
  await page.run(() => window.musikapp.toggle());
  await sounds(IDS.stronger, 'läuft weiter', 12000, (s) => s.time > 90);
  await command('seek', 236);
  await sounds(IDS.goodLife, 'Übergang');
  await page.run(() => window.musikapp.previous());
  await sounds(IDS.stronger, 'von vorn und spielend', 6000, (s) => s.time < 10);
});

test('nächster Titel fehlt schon beim Vorladen: Die Wiedergabe geht mit dem übernächsten weiter', { skip }, async () => {
  broken.set(IDS.goodLife, 404);
  await load([IDS.stronger, IDS.goodLife, IDS.flashing], { position: 235 });
  await sounds(IDS.flashing, 'kaputter Titel übersprungen', 20000, (s) => s.time < 10);
});

test('kurzer Ausfall nur beim Vorladen: Der nächste Titel läuft trotzdem nahtlos an', { skip }, async () => {
  broken.set(IDS.goodLife, 502);
  await load([IDS.stronger, IDS.goodLife, IDS.flashing], { position: 226 });
  await sounds(IDS.stronger, 'läuft');
  await sleep(2000);
  broken.clear();
  await page.waitFor('window.musikapp.state().track.name === "Good Life"', 'Titelwechsel', 20000);
  await sounds(IDS.goodLife, 'spielt sofort', 700, (s) => s.time < 5);
});

test('Schlummern während „Neuer Versuch …“ hält wirklich an', { skip }, async () => {
  broken.set(IDS.stronger, 502);
  await load([IDS.stronger, IDS.goodLife]);
  await page.waitFor('document.body.innerText.includes("Neuer Versuch")', 'Störung sichtbar');
  await command('sleep', 0.005);
  await page.waitFor('window.musikapp.playing() === false', 'angehalten', 3000);
  assert.equal(await page.run(() => document.body.innerText.includes('Neuer Versuch')), false, 'Hinweis ist weg');
  broken.clear();
  await sleep(4000);
  assert.equal((await now()).playing, false, 'bleibt angehalten');
});

test('Schlummern mitten im Überblenden hält beide Titel an', { skip }, async () => {
  await page.run(() => localStorage.setItem('musikapp.crossfade', '6'));
  await page.reload();
  await page.waitFor('!!window.musikapp && !!document.querySelector(".track, .card")', 'App bereit', 30000);
  await load([IDS.stronger, IDS.hellsBells], { position: 228 });
  await page.waitFor('[...document.querySelectorAll("audio")].filter((a) => !a.paused).length === 2', 'beide Decks laufen', 15000);
  await command('sleep', 0.005);
  await page.waitFor('[...document.querySelectorAll("audio")].every((a) => a.paused) && !window.musikapp.playing()', 'beide still', 3000);
  await sleep(1500);
  assert.equal((await now()).sounding, null);
  await page.run(() => window.musikapp.toggle());
  await sounds(IDS.hellsBells, 'spielt den neuen weiter');
});

test('ein aufgegebener Titel spielt, wenn man ihn wieder antippt', { skip }, async () => {
  broken.set(IDS.stronger, 404);
  const row = 'js:[...document.querySelectorAll(".track")].find((e) => e.innerText.split("\\n").includes("Stronger"))';
  await command('setRepeat', 'off');
  await load([IDS.stronger]);
  await page.waitFor('document.body.innerText.includes("lässt sich nicht abspielen")', 'aufgegeben', 15000);
  broken.clear();
  await mixesChecked(page);
  await page.dblclick(row);
  await sounds(IDS.stronger, 'spielt nach erneutem Antippen', 6000);
});

test('Pause, während die App nach der Ursache eines Fehlers fragt, bleibt eine Pause', { skip }, async () => {
  // Die Musik scheitert sofort, die Nachfrage (freshStreamUrl) bleibt zwei Sekunden offen
  let questions = 0;
  broken.set(IDS.stronger, (url) => {
    if (!url.includes('fresh=')) return { raw: true, status: 404 };
    questions += 1;
    return { raw: true, status: 404, delay: 2000 };
  });
  await load([IDS.stronger, IDS.goodLife]);
  await page.waitFor('document.querySelector("audio").error && window.musikapp.playing()', 'Fehler, Knopf steht auf Pause');
  await page.run(() => window.musikapp.toggle());
  await page.waitFor('window.musikapp.playing() === false', 'angehalten', 1000);
  await sleep(4500);
  const s = await now();
  assert.deepEqual([s.name, s.playing, s.sounding], ['Stronger', false, null], 'bleibt stehen, kein Sprung zum nächsten');
  assert.equal(questions, 1, 'kein neuer Anlauf');
});

test('Pausentaste des Systems spielt nichts an, Wiedergabetaste hält nichts an', { skip }, async () => {
  await load([IDS.stronger, IDS.goodLife]);
  await sounds(IDS.stronger, 'läuft');
  await page.run(() => window.keys.play());
  await sleep(400);
  assert.equal((await now()).playing, true, 'Play hält nicht an');
  await page.run(() => window.keys.pause());
  await page.waitFor('window.musikapp.playing() === false', 'Pause');
  await page.run(() => window.keys.pause());
  await sleep(600);
  assert.equal((await now()).playing, false, 'zweite Pause spielt nichts an');
});

test('„Es geht weiter“: war Jellyfin beim Nachladen kurz weg, versucht es die App am Titelende noch einmal', { skip }, async () => {
  mixes = () => ({ raw: true, status: 502 });
  await load([IDS.stronger], { position: 234 });
  await sounds(IDS.stronger, 'läuft');
  await sleep(1500);
  mixes = () => ({ Items: [TRACKS.find((t) => t.Id === IDS.hellsBells)], TotalRecordCount: 1 });
  await sounds(IDS.hellsBells, 'ähnlicher Titel läuft', 15000);
});

test('„Es geht weiter“: Es kommen dieselben und verwandte Künstler, nicht Jellyfins Mix nach Genre', { skip }, async () => {
  const artist = (id) => TRACKS.find((t) => t.Id === id).Artists[0];
  relatives = [artist(IDS.hellsBells)];
  mixes = () => assert.fail('Der Mix wird nicht gebraucht');
  await load([IDS.stronger], { position: 100 });
  await page.waitFor('window.musikapp.snapshot().queue.length > 1', 'angehängt', 10000);
  // Auch als Gast auf dem Titel eines anderen
  const added = await page.run(() => window.musikapp.snapshot().queue.slice(1).map((t) => t.artist.split(', ')));
  const allowed = [artist(IDS.stronger), artist(IDS.hellsBells)];
  assert.ok(added.some((names) => names.includes(allowed[1])), `verwandter Künstler dabei: ${added.join(' | ')}`);
  assert.deepEqual(added.filter((names) => !names.some((name) => allowed.includes(name))), []);
});

test('Ende der Reihe: Jellyfin erfährt gleich, dass der Titel zu Ende ist', { skip }, async () => {
  await load([IDS.stronger], { position: 236 });
  await sounds(IDS.stronger, 'läuft');
  const stops = reports('/Stopped');
  await page.waitFor('window.musikapp.playing() === false', 'Ende', 15000);
  await sleep(4500);
  assert.equal(reports('/Stopped') - stops, 1);
});

// Kopien liegen auf dem Gerät und kommen langsam aus dem Speicher
async function downloaded() {
  await page.run(async (ids) => {
    localStorage.setItem('musikapp.crossfade', '12');
    const cache = await caches.open('mx-audio-v1');
    const tracks = {};
    for (const [id, track] of ids) {
      const blob = await (await fetch(`/api/music/jf/Audio/${id}/stream?static=true`)).blob();
      await cache.put(`https://offline.mx-audio.local/audio/${id}`, new Response(blob, { headers: { 'Content-Type': 'audio/wav' } }));
      tracks[id] = { track, bytes: blob.size, quality: 'original' };
    }
    const sets = { 'album:x': { key: 'album:x', type: 'album', id: 'x', name: 'x', ids: ids.map(([id]) => id), manual: true, auto: false } };
    localStorage.setItem('musikapp.offline', JSON.stringify({ tracks, sets }));
  }, [IDS.stronger, IDS.goodLife, IDS.hellsBells].map((id) => [id, song(id)]));
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `const match = Cache.prototype.match; Cache.prototype.match = async function (request, options) { if (String(request.url || request).includes('/audio/')) await new Promise((r) => setTimeout(r, 400)); return match.call(this, request, options); };` });
  await page.reload();
  await page.waitFor('!!window.musikapp && !!document.querySelector(".track, .card")', 'App bereit', 30000);
}

test('heruntergeladen: kurz vor Schluss auf „Weiter“ überspringt mit Überblenden keinen Titel', { skip }, async () => {
  await downloaded();
  // Dasselbe Album läuft lückenlos ineinander (kein Überblenden), der Titel danach gehört zu einem anderen
  await load([IDS.stronger, IDS.goodLife, IDS.hellsBells], { position: 230 });
  await sounds(IDS.stronger, 'läuft als Kopie', 12000, (s) => s.sounding.startsWith('blob:') && s.time > 230);
  await page.run(() => window.musikapp.next());
  await sounds(IDS.goodLife, 'der nächste, nicht der übernächste', 5000, (s) => s.time < 5);
  await sleep(1000);
  assert.equal((await now()).name, 'Good Life');
});

test('heruntergeladen: Endet der alte Titel, während die Kopie des nächsten noch lädt, spielt der nächste trotzdem', { skip }, async () => {
  await downloaded();
  // Diesen Titel wiederholen: kein Übergang von selbst, „Weiter“ von Hand geht trotzdem weiter
  await command('setRepeat', 'one');
  await load([IDS.stronger, IDS.goodLife], { position: 230 });
  await sounds(IDS.stronger, 'läuft als Kopie', 12000, (s) => s.sounding.startsWith('blob:') && s.time > 230);
  await page.run(() => new Promise((done) => {
    const deck = [...document.querySelectorAll('audio')].find((a) => !a.paused);
    window.musikapp.command('seek', deck.duration - 0.2);
    deck.addEventListener('seeked', () => {
      window.musikapp.next();
      done();
    }, { once: true });
  }));
  await sounds(IDS.goodLife, 'der nächste spielt', 5000, (s) => s.time < 5);
  await command('setRepeat', 'off');
});

test('heruntergeladen: Pause, während die Kopie des nächsten lädt, gilt; Pause und wieder Abspielen spielt den nächsten, nie den alten', { skip }, async () => {
  await downloaded();
  await load([IDS.stronger, IDS.goodLife, IDS.hellsBells], { position: 100 });
  await sounds(IDS.stronger, 'läuft als Kopie', 12000, (s) => s.sounding.startsWith('blob:') && s.time > 100);
  // Weiter, 60 ms später Pause (die Kopie braucht 400 ms)
  const press = (times) => page.run(async (n) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.musikapp.next();
    for (let i = 0; i < n; i++) {
      await wait(60);
      window.musikapp.toggle();
    }
    await wait(60);
    return [...document.querySelectorAll('audio')].filter((a) => !a.paused).length;
  }, times);
  assert.equal(await press(1), 0, 'sofort still');
  await sleep(1200);
  let s = await now();
  assert.deepEqual([s.name, s.playing, s.sounding], ['Good Life', false, null], 'bleibt nach dem Laden angehalten');
  assert.equal(await press(2), 0, 'der alte Titel fängt nicht noch einmal an');
  s = await sounds(IDS.hellsBells, 'der nächste spielt', 5000);
  assert.ok(s.time < 5, `von vorn: ${s.time}`);
});

test('Wiederholen eines Titels: beginnt am Ende von vorn und zählt als neue Wiedergabe', { skip }, async () => {
  await page.run(() => localStorage.setItem('musikapp.crossfade', '6'));
  await page.reload();
  await page.waitFor('!!window.musikapp && !!document.querySelector(".track, .card")', 'App bereit', 30000);
  await command('setRepeat', 'one');
  await load([IDS.stronger, IDS.hellsBells], { position: 235 });
  await sounds(IDS.stronger, 'kurz vor dem Ende', 12000, (s) => s.time > 235);
  const [starts, stops] = [reports(''), reports('/Stopped')];
  await sounds(IDS.stronger, 'noch einmal von vorn', 12000, (s) => s.time < 4);
  await sleep(4000);
  const s = await now();
  assert.deepEqual([s.name, s.playing], ['Stronger', true]);
  assert.ok(s.time > 3 && s.time < 12, `läuft weiter: ${s.time}`);
  assert.deepEqual([reports('') - starts, reports('/Stopped') - stops], [1, 1], 'ein Ende, ein Start');
  await command('setRepeat', 'off');
});

test('Medientaste während „Neuer Versuch …“: Das System sieht „spielt“, Pause beendet die Versuche', { skip }, async () => {
  broken.set(IDS.stronger, 502);
  await load([IDS.stronger, IDS.goodLife]);
  await page.waitFor('document.body.innerText.includes("Neuer Versuch")', 'Störung sichtbar');
  assert.equal(await page.run(() => navigator.mediaSession.playbackState), 'playing');
  await page.run(() => window.keys.pause());
  await page.waitFor('window.musikapp.playing() === false && navigator.mediaSession.playbackState === "paused"', 'angehalten', 3000);
});
