// Messstand SongDNA: Lade-, Fehler- und Leerzustände, Person- und Paar-Seite mit sehr vielen Daten, große Systemschrift.
// Aufruf: SHOTS=… CPU=4 [BUILD=…] node test/ui/dnaProbeStates.mjs [Gerät,…] [font]
import { newDevice, VIEWS, shot, shotsDown, startStack, launchBrowser, sleep, measureScroll, layoutCheck, openSongDna, closePage, IDS } from './dnaProbe.mjs';

const only = (process.argv[2] || '').split(',').filter(Boolean);
const font = Number(process.argv[3] || 0) || undefined;
const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
const LONG = 'Maximilian Alexander von Hohenzollern-Sigmaringen-Wittelsbach';
const person = (i, extra = {}) => ({ key: `p${i}`, name: i % 3 === 0 ? `${LONG} ${i}` : `Person ${i}`, imageId: null, ...extra });
const personData = (songs, partners) => ({
  person: person(0, { name: LONG }),
  songs: Array.from({ length: songs }, (_, i) => ({ id: IDS.stronger, name: i % 4 === 0 ? 'Ein außergewöhnlich langer Titel mit sehr vielen Zusätzen (Extended Radio Edit Remastered 2024)' : `Song ${i + 1}`, artists: ['Kanye West', 'T-Pain', LONG], albumId: IDS.graduation, imageId: IDS.graduation, year: 2000 + (i % 24), roles: ['Produzent', 'Komponist', 'Texter', 'Mix'].slice(0, 1 + (i % 4)) })),
  partners: Array.from({ length: partners }, (_, i) => ({ ...person(i + 1), count: 1 + ((i * 3) % 9) })),
});
const pairData = (songs) => ({
  a: person(1, { name: LONG }), b: person(2, { name: 'Zweite Person mit langem Namen Junior' }),
  songs: Array.from({ length: songs }, (_, i) => ({ id: IDS.stronger, name: `Gemeinsamer Titel ${i + 1} mit Zusatz (Live)`, artists: ['Kanye West'], albumId: IDS.graduation, imageId: IDS.graduation, year: 2010 + (i % 10), rolesA: ['Produzent', 'Mix'], rolesB: ['Texter'] })),
});

try {
  for (const [name, view] of Object.entries(VIEWS)) {
    if (only.length && !only.includes(name)) continue;
    const tag = `${name}${font ? '-gross' : ''}`;
    let page = await newDevice(browser, stack, name, { ...view, fontScale: font });
    const out = {};
    // Umschaltbare Störung für alle SongDNA-Anfragen: 'real' reicht an den Teststand durch
    let mode = 'error';
    let song = null;
    await page.fake('*/api/music/dna/song/*', () => (mode === 'error' ? { raw: true, status: 502, body: { error: 'Jellyfin ist gerade nicht erreichbar. Läuft der Server?' } } : mode === 'hang' ? { raw: true, delay: null } : mode === 'empty' ? song : { pass: true }));
    // 1. Fehler: Karte zeigt die Meldung mit „Erneut versuchen“
    await page.dblclick(`js:[...document.querySelectorAll(".track")].find((e) => e.innerText.split("\\n").includes("Solo"))`);
    await page.waitFor(`[...document.querySelectorAll('audio')].some((a) => !a.paused)`, 'spielt', 30000);
    if (view.width < 700) {
      await page.click('footer.player .player-cover');
    } else {
      await page.click('footer.player button[aria-label="Läuft gerade"]');
    }
    await sleep(1500);
    out.cardError = await page.eval(`document.querySelector('.np-card-dna, .now-panel-dna')?.innerText || null`);
    await shot(page, `${tag}-karte-fehler`);
    // 2. Antwort kommt nie: Karte zeigt „wird geladen“, die Seite danach auch, nach 8 s mit Hinweis und Neuversuch
    mode = 'hang';
    song = { track: { id: IDS.dnaFew, name: 'Solo', artists: ['AC/DC'], year: 1980, albumId: IDS.hells, imageId: IDS.hells }, people: [], samples: { uses: [], usedIn: [] }, complete: true };
    await page.click('.np-card-dna .link, .now-panel-dna .link');
    await sleep(800);
    out.cardLoading = await page.eval(`document.querySelector('.np-card-dna, .now-panel-dna')?.innerText.replace(/\\n+/g, ' / ') || null`);
    await shot(page, `${tag}-karte-laedt`);
    await page.eval(`window.__perf.longTasks.length = 0`);
    await page.click('.np-card-dna .dna-card-go, .now-panel-dna .dna-card-go');
    await page.waitFor(`!!document.querySelector('.dna')`, 'Seite', 20000);
    await sleep(600);
    out.loading = await page.eval(`document.querySelector('.dna .widget-note')?.innerText || null`);
    await shot(page, `${tag}-song-laedt`);
    await sleep(8500);
    out.slow = await page.eval(`document.querySelector('.dna .widget-note')?.innerText || null`);
    await shot(page, `${tag}-song-langsam`);
    // 3. Fehler mit Erneut versuchen
    mode = 'error';
    await page.click('.dna .widget-note .link');
    await sleep(1000);
    out.error = await page.eval(`document.querySelector('.dna .widget-note')?.innerText || null`);
    await shot(page, `${tag}-song-fehler`);
    // 4. Antwort ohne Personen und Samples: Satz statt leerer Fläche
    mode = 'empty';
    await page.click('.dna .widget-note .link');
    await sleep(1200);
    out.empty = await page.eval(`document.querySelector('.dna .widget-note')?.innerText || null`);
    await shot(page, `${tag}-song-leer`);
    // Neu laden (vergisst die gemerkten Antworten) und den Titel mit den vielen Mitwirkenden öffnen
    mode = 'real';
    await closePage(page);
    page = await newDevice(browser, stack, name + 'b', { ...view, fontScale: font });
    await page.fake('*/api/music/dna/song/*', () => ({ pass: true }));
    await openSongDna(page, 'außergewöhnlich');
    // 4. Echte Song-Seite wieder laden: Person- und Paar-Seite mit sehr vielen Daten
    await page.fake('*/api/music/dna/person*', () => personData(200, 60));
    await page.fake('*/api/music/dna/pair*', () => pairData(80));
    await page.waitFor(`!!document.querySelector('.dna .dna-net')`, 'Netz', 20000);
    await sleep(1500);
    await page.eval(`document.querySelector('.dna-net').scrollIntoView({block:'center'})`);
    await sleep(300);
    await shot(page, `${tag}-song-netz`);
    await page.eval('window.__perf.longTasks.length = 0');
    await page.click('js:[...document.querySelectorAll(".dna-node")].find((e) => e.innerText.includes("Bonez"))');
    await page.waitFor(`!!document.querySelector('dialog.dna-pop .dna-pop-head')`, 'Fenster', 10000);
    await sleep(600);
    await shot(page, `${tag}-song-fenster`);
    out.pop = await page.eval(`(() => { const c = document.querySelector('.dna-pop-card').getBoundingClientRect(); return { left: Math.round(c.left), right: Math.round(c.right), top: Math.round(c.top), bottom: Math.round(c.bottom), w: innerWidth, h: innerHeight }; })()`);
    const t0 = Date.now();
    await page.click('.dna-pop-head');
    await page.waitFor(`document.querySelector('.dna-head.person') && document.querySelectorAll('.dna-songs li').length > 0`, 'Person-Seite', 20000);
    out.personMs = Date.now() - t0;
    await sleep(1200);
    out.personLong = await page.eval('window.__perf.longTasks.slice()');
    await shot(page, `${tag}-person-oben`);
    out.personLayout = await layoutCheck(page, '.dna');
    out.personScroll = await measureScroll(page, '.page-wrap');
    await shotsDown(page, `${tag}-person`, 4);
    // Paar: Kreis im Netz der Person antippen
    await page.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
    await page.eval(`document.querySelector('.dna-net').scrollIntoView({block:'center'})`);
    await sleep(300);
    await page.click('js:[...document.querySelectorAll(".dna-node")][2]');
    await page.waitFor(`document.querySelector('.dna-head.pair') && document.querySelectorAll('.dna-songs li').length > 0`, 'Paar-Seite', 20000);
    await sleep(1000);
    await shot(page, `${tag}-paar-oben`);
    out.pairLayout = await layoutCheck(page, '.dna');
    out.pairScroll = await measureScroll(page, '.page-wrap');
    console.log(tag, JSON.stringify(out, null, 1));
    await closePage(page);
  }
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  await stack.stop();
  process.exit(0);
}
