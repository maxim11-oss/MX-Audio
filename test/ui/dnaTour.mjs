// Rundgang durch SongDNA für den Vorher/Nachher-Vergleich: Karte, Song-Seite, Netz, angetippter Kreis, Person, Paar,
// Laden, Fehler, nichts gefunden, nur eine Person. Die Antworten der Song-Seite sind für beide Läufe dieselben
// (Personen mit und ohne Bild, Samples in und außerhalb der Bibliothek).
// Aufruf: SHOTS=/pfad [BUILD=/gebaut] [CPU=1] node test/ui/dnaTour.mjs [handy390,pc,tabletHoch] [Bewegung: flug]
import { newDevice, shot, startStack, launchBrowser, sleep, closePage, layoutCheck, IDS } from './dnaProbe.mjs';

const VIEWS = {
  handy390: { width: 390, height: 844, mobile: true },
  handy360: { width: 360, height: 780, mobile: true },
  pc: { width: 1280, height: 800, mobile: false },
  pcBreit: { width: 1920, height: 1080, mobile: false },
  tabletHoch: { width: 820, height: 1180, mobile: true, tablet: true },
};
const wanted = (process.argv[2] || 'handy390,pc,tabletHoch').split(',');
const motion = process.argv[3] === 'flug';
const font = Number(process.env.FONT || 0) || undefined;

const pics = [IDS.kanye, IDS.bonez, IDS.graduation, IDS.grau, IDS.hells, IDS.singleAlbum, IDS.djmac, IDS.acdc];
const names = ['Kanye West', 'T-Pain', 'Bonez MC', 'Mara Voss', 'Jonas Reuter', 'Lena Kraft', 'Maximilian Alexander von Hohenzollern-Sigmaringen', 'Mike Dean', 'Ann-Kathrin Oberwallner-Schmitz', 'DJ Toomp', 'Timo', 'Christopher Bridges', 'Andrew Dawson', 'Anthony Kilhoffer', 'Vlado Meller', 'Greg Phillinganes', 'Quincy Delight Jones', 'Louis Johnson', 'Ali Shaheed', 'Bo'];
const roles = [['Hauptkünstler', 'Texter'], ['Mitwirkender Künstler', 'Gesang'], ['Mitwirkender Künstler'], ['Produzent', 'Programmierung'], ['Komponist'], ['Texter'], ['Komponist', 'Arrangeur'], ['Mix'], ['Gesang'], ['Produzent'], ['Keyboard'], ['Texter'], ['Technik'], ['Technik', 'Mix'], ['Mastering'], ['Klavier'], ['Komponist'], ['Bass'], ['Arrangeur'], ['Orchester']];
const counts = [38, 9, 24, 12, 6, 3, 1, 14, 1, 2, 5, 1, 4, 2, 7, 1, 1, 1, 3, 1];
const people = names.map((name, i) => ({ key: `p${i}`, name, roles: roles[i], main: i === 0, imageId: i < 9 || i % 4 === 0 ? pics[i % pics.length] : null, songs: counts[i], partners: counts[i] * 2 }));
const songData = (n) => ({
  track: { id: IDS.dnaMany, name: 'Good Life', year: 2007, artists: ['Kanye West', 'T-Pain'], albumId: IDS.graduation, imageId: IDS.graduation },
  people: people.slice(0, n),
  samples: n > 2 ? { uses: [{ title: 'P.Y.T. (Pretty Young Thing)', artist: 'Michael Jackson', id: IDS.stronger, imageId: IDS.singleAlbum }], usedIn: [{ title: 'Besseres Leben', artist: 'Mudaconda', id: null, imageId: null }] } : { uses: [], usedIn: [] },
  complete: true,
});
const personData = {
  person: { key: 'p3', name: 'Mara Voss', imageId: people[3].imageId },
  songs: Array.from({ length: 12 }, (_, i) => ({ id: IDS.stronger, name: i === 1 ? 'Ein außergewöhnlich langer Titel mit Zusatz (Extended Radio Edit Remastered 2024)' : `Titel ${i + 1}`, artists: ['Kanye West'], albumId: IDS.graduation, imageId: pics[(i % 4) + 2], year: 2020 - i, roles: roles[(i % 6) + 3] })),
  partners: people.filter((p) => p.key !== 'p3').map((p, i) => ({ key: p.key, name: p.name, imageId: p.imageId, count: Math.max(1, 12 - i) })),
};
const pairData = { a: people[0], b: people[3], songs: personData.songs.slice(0, 6).map((s) => ({ ...s, rolesA: ['Hauptkünstler'], rolesB: ['Produzent'] })) };

const stack = await startStack({ buildDir: process.env.BUILD || null });
const browser = await launchBrowser();
let failed = 0;
try {
  for (const name of wanted) {
    const view = VIEWS[name];
    const phone = view.mobile && !view.tablet;
    let mode = 'many';
    const answer = () => (mode === 'error' ? { raw: true, status: 502, body: { error: 'Jellyfin ist gerade nicht erreichbar. Läuft der Server?' } } : mode === 'hang' ? { raw: true, delay: null } : mode === 'empty' ? { ...songData(0), people: [] } : mode === 'solo' ? songData(1) : mode === 'few' ? songData(4) : songData(20));
    let current = null;
    const start = async () => {
      const page = await newDevice(browser, stack, name, { ...view, cpu: Number(process.env.CPU || 1), fontScale: font });
      current = page;
      await page.fake('*/api/music/dna/song/*', answer);
      await page.fake('*/api/music/dna/person*', () => personData);
      await page.fake('*/api/music/dna/pair*', () => pairData);
      return page;
    };
    const take = async (page, label, wait = 1800) => {
      await sleep(wait);
      // scrollIntoView verschiebt am PC auch das Dokument unter der festen Hülle
      await page.eval('document.scrollingElement.scrollTop = 0');
      await shot(page, `${name}-${label}`);
    };
    // Karte im Player (Handy, Tablet) oder rechte Spalte (PC), dann „Entdecken“
    const play = async (page) => {
      const row = `js:[...document.querySelectorAll(".track")].find((e) => e.innerText.includes("außergewöhnlich"))`;
      if (phone) await page.tap(row);
      else await page.dblclick(row);
      await page.waitFor(`!!document.querySelector('footer.player .player-cover')`, 'Leiste', 30000);
      await sleep(1000);
      if (phone) await page.click('footer.player .player-cover');
      else if (!(await page.eval(`!!document.querySelector('.now-panel-dna, .now-panel-body')`))) await page.click('footer.player button[aria-label="Läuft gerade"]').catch(() => {});
      await page.waitFor(`!!document.querySelector('.np-card-dna, .now-panel-dna')`, 'Karte SongDNA', 30000);
    };
    const CARD = '.np-card-dna, .now-panel-dna';
    const showCard = (page) => page.eval(`document.querySelector('${CARD}').scrollIntoView({ block: 'center' })`);
    const enter = async (page) => {
      await page.click('.np-card-dna .dna-card-go, .now-panel-dna .dna-card-go');
      await page.waitFor(`!!document.querySelector('.dna')`, 'Seite', 20000);
    };
    const toNet = (page) => page.eval(`document.querySelector('.dna-net').scrollIntoView({ block: 'center' })`);
    const node = (text) => `js:[...document.querySelectorAll(".dna-node")].find((e) => e.innerText.includes(${JSON.stringify(text)}))`;
    try {
      let page = await start();
      await play(page);
      await showCard(page);
      if (!motion) await take(page, '01-karte');
      if (motion) {
        await enter(page);
        for (let i = 0; i < 6; i++) await take(page, `a-aufbau-${i}`, 60);
        await sleep(1500);
        await page.click(node('Mara'));
        await sleep(500);
        await page.click('.dna-pop-head');
        for (let i = 0; i < 6; i++) await take(page, `b-person-${i}`, 60);
        await sleep(1500);
        await page.click(node('Kanye'));
        for (let i = 0; i < 6; i++) await take(page, `c-paar-${i}`, 60);
        await closePage(page);
        continue;
      }
      await enter(page);
      await page.waitFor(`document.querySelectorAll('.dna .dna-node').length > 5`, 'Netz', 20000);
      await page.hoverAt(5, 5);
      await take(page, '02-song', 2500);
      await toNet(page);
      await take(page, '03-netz', 500);
      console.log(name, 'Song', JSON.stringify(await layoutCheck(page, '.dna')));
      await page.eval(`(() => { const el = document.querySelector('.page-wrap'); el.scrollTop = el.scrollHeight; })()`);
      await take(page, '04-samples', 500);
      await toNet(page);
      await page.click(node('Mara'));
      await take(page, '05-angetippt', 900);
      await page.click('.dna-pop-head');
      await page.waitFor(`document.querySelector('.dna-head.person') && document.querySelectorAll('.dna-songs li').length > 0`, 'Person', 20000);
      await page.hoverAt(5, 5);
      await take(page, '06-person');
      console.log(name, 'Person', JSON.stringify(await layoutCheck(page, '.dna')));
      await page.eval(`(() => { const el = document.querySelector('.page-wrap'); el.scrollTop = el.scrollHeight; })()`);
      await take(page, '07-person-titel', 500);
      await toNet(page);
      await page.click(node('Kanye'));
      await page.waitFor(`document.querySelector('.dna-head.pair') && document.querySelectorAll('.dna-songs li').length > 0`, 'Paar', 20000);
      await page.hoverAt(5, 5);
      await take(page, '08-paar');
      console.log(name, 'Paar', JSON.stringify(await layoutCheck(page, '.dna')));
      await closePage(page);

      for (const [label, state] of [['09-vier', 'few'], ['10-solo', 'solo'], ['11-laedt', 'hang'], ['13-leer', 'empty']]) {
        mode = state === 'empty' ? 'hang' : state;
        page = await start();
        await play(page);
        await showCard(page);
        if (state === 'hang') await take(page, '12-karte-laedt', 600);
        if (state === 'solo') await take(page, '15-karte-solo', 600);
        await enter(page);
        // Leer: Die Karte bliebe weg, darum erst hinein, dann Fehler, dann die leere Antwort
        if (state === 'empty') {
          mode = 'error';
          await page.waitFor(`!!document.querySelector('.dna .widget-note button')`, 'Hinweis nach 8 s', 30000);
          await page.click('.dna .widget-note button');
          await page.waitFor(`!!document.querySelector('.dna .failure')`, 'Fehler', 40000);
          await take(page, '14-fehler', 600);
          mode = state;
          await page.click('.dna .widget-note button');
          await page.waitFor(`!document.querySelector('.dna .failure')`, 'Antwort', 20000);
        }
        await page.hoverAt(5, 5);
        await take(page, label);
        await closePage(page);
      }
      console.log(name, 'fertig');
    } catch (e) {
      failed++;
      console.log(name, 'FEHLER', e.message);
      if (current) await shot(current, `${name}-99-abbruch`);
    }
  }
} finally {
  await browser.close();
  await stack.stop();
  process.exit(failed ? 1 : 0);
}
