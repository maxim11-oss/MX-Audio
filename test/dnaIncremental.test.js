import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCredits } from '../server/credits.js';
import { buildIndex, createDna, loadTracks, mergeTracks } from '../server/dna.js';

const HOUR = 60 * 60 * 1000;
const item = (Id, Name, Artists, extra = {}) => ({ Id, Type: 'Audio', Name, Artists, AlbumId: 'al1', Album: 'Album', ProductionYear: 2013, ...extra });
const credits = { enrich: (x) => x, findRelease: async () => null, musicbrainz: async () => null };
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));

// Jellyfin-Attrappe: ohne minDateLastSaved die ganze Liste (all), mit minDateLastSaved nur `changed`
function jellyfin(all) {
  const state = { all, changed: [], asked: [] };
  state.library = (pathname, params) => {
    if (params.ids) return Promise.resolve({ Items: state.all.filter((x) => x.Id === params.ids) });
    state.asked.push(params);
    const Items = params.minDateLastSaved ? state.changed : state.all;
    return Promise.resolve({ Items, TotalRecordCount: Items.length });
  };
  return state;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dna-inc-'));
const ids = (view) => view.songs.map((song) => song.id).sort();

const libFile = (dir) => path.join(dir, 'dna-library.json');
const readLib = (dir) => JSON.parse(fs.readFileSync(libFile(dir), 'utf8'));

test('Zweites Neuladen fragt nur nach Änderungen, eine Stunde vor der letzten Abfrage', async () => {
  const dir = tmp();
  const jf = jellyfin([item('t1', 'Eins', ['Drake']), item('t2', 'Zwei', ['Drake'])]);
  const dna = createDna(dir, credits, { indexAge: -1 });
  await dna.person('drake', jf.library);
  await dna.flush();
  assert.equal(jf.asked.length, 1);
  assert.equal(jf.asked[0].minDateLastSaved, undefined);
  const first = readLib(dir);
  assert.ok(first.fullAt > 0);
  jf.changed = [item('t3', 'Drei', ['Drake'])];
  await dna.person('drake', jf.library); // alte Liste, Nachladen im Hintergrund
  await wait();
  assert.equal(jf.asked.length, 2);
  assert.equal(jf.asked[1].minDateLastSaved, new Date(first.at - HOUR).toISOString());
  assert.equal(jf.asked.filter((p) => !p.minDateLastSaved).length, 1);
});

test('Leere Antwort: dieselbe Liste, der Index wird nicht neu gebaut, Zeitpunkt rückt vor', async () => {
  const dir = tmp();
  let enriched = 0;
  const counting = { ...credits, enrich: (x) => (enriched++, x) };
  const jf = jellyfin([item('t1', 'Eins', ['Drake']), item('t2', 'Zwei', ['Drake'])]);
  const dna = createDna(dir, counting, { indexAge: -1 });
  await dna.person('drake', jf.library);
  await dna.flush();
  const first = readLib(dir);
  const built = enriched;
  await wait(20);
  await dna.person('drake', jf.library);
  await wait();
  await dna.person('drake', jf.library);
  await wait();
  await dna.flush();
  assert.equal(jf.asked.length, 3);
  assert.equal(enriched, built);
  // Datei höchstens stündlich neu geschrieben: unverändert
  assert.deepEqual(readLib(dir), first);
});

test('Geänderter Titel wird ersetzt, neuer angehängt, Person-Ansicht zeigt beides', async () => {
  const dir = tmp();
  const jf = jellyfin([item('t1', 'Eins', ['Drake']), item('t2', 'Zwei', ['Drake']), item('t4', 'Vier', ['Aaliyah'])]);
  const dna = createDna(dir, credits, { indexAge: -1 });
  await dna.person('drake', jf.library);
  jf.changed = [item('t2', 'Zwei neu', ['Drake']), item('t3', 'Drei', ['Drake'])];
  await dna.person('drake', jf.library);
  await wait();
  const view = await dna.person('drake', jf.library);
  assert.deepEqual(ids(view), ['t1', 't2', 't3']);
  assert.equal(view.songs.find((song) => song.id === 't2').name, 'Zwei neu');
  await dna.flush();
  assert.deepEqual(readLib(dir).items.map((x) => x.Id), ['t1', 't2', 't4', 't3']);
});

test('Nach fullAge wird die ganze Bibliothek geladen, gelöschte Titel verschwinden', async () => {
  const dir = tmp();
  const jf = jellyfin([item('t1', 'Eins', ['Drake']), item('t2', 'Zwei', ['Drake'])]);
  const dna = createDna(dir, credits, { indexAge: -1, fullAge: -1 });
  await dna.person('drake', jf.library);
  jf.all = [item('t1', 'Eins', ['Drake'])];
  await dna.person('drake', jf.library);
  await wait();
  assert.equal(jf.asked.every((p) => !p.minDateLastSaved), true);
  assert.deepEqual(ids(await dna.person('drake', jf.library)), ['t1']);
});

test('Alte Datei ohne fullAt: das nächste Neuladen ist eine volle Abfrage', async () => {
  const dir = tmp();
  fs.writeFileSync(libFile(dir), JSON.stringify({ at: Date.now(), items: [item('t1', 'Eins', ['Drake']), item('t2', 'Alt', ['Drake'])] }));
  const jf = jellyfin([item('t1', 'Eins', ['Drake'])]);
  const dna = createDna(dir, credits, { indexAge: -1 });
  const old = await dna.person('drake', jf.library); // antwortet mit der alten Liste
  assert.deepEqual(ids(old), ['t1', 't2']);
  await wait();
  assert.equal(jf.asked.length, 1);
  assert.equal(jf.asked[0].minDateLastSaved, undefined);
  assert.deepEqual(ids(await dna.person('drake', jf.library)), ['t1']);
  await dna.flush();
  assert.ok(readLib(dir).fullAt > 0);
});

test('Ohne Datei (Handy): dieselbe Logik im Speicher', async () => {
  // Kein dna-library.json lesbar/schreibbar nötig: zweites Neuladen ist trotzdem teilweise
  const jf = jellyfin([item('t1', 'Eins', ['Drake'])]);
  const dna = createDna(tmp(), credits, { indexAge: -1 });
  await dna.person('drake', jf.library);
  await dna.person('drake', jf.library);
  await wait();
  assert.equal(jf.asked[1].minDateLastSaved !== undefined, true);
});

test('mergeTracks: Release-Id bleibt beim Album, auch wenn der Titel mit ihr ersetzt wird', () => {
  const mb = { MusicBrainzAlbum: 'rel-1' };
  const old = [item('a', 'A', ['X'], { ProviderIds: mb }), item('b', 'B', ['X']), item('c', 'C', ['X']), item('z', 'Z', ['Y'], { AlbumId: 'al2' })];
  // a wird ersetzt, der neue Titel hat keine Release-Id (loadTracks setzt sie nur beim ersten je Album)
  const merged = mergeTracks(old, [item('a', 'A neu', ['X'])]);
  assert.deepEqual(merged.map((x) => x.Id), ['a', 'b', 'c', 'z']);
  assert.equal(merged[0].Name, 'A neu');
  assert.deepEqual(merged.filter((x) => x.AlbumId === 'al1' && x.ProviderIds).map((x) => x.Id), ['a']);
  // b wird ersetzt, a trägt die Id weiter: nur einmal je Album, a unverändert
  const second = mergeTracks(old, [item('b', 'B neu', ['X'], { ProviderIds: mb })]);
  assert.deepEqual(second.filter((x) => x.ProviderIds).map((x) => x.Id), ['a']);
  assert.equal(second[0], old[0]);
  assert.equal(second[3], old[3]);
  // Neuer Titel in neuem Album behält seine Id
  const third = mergeTracks(old, [item('n', 'N', ['X'], { AlbumId: 'al3', ProviderIds: mb })]);
  assert.equal(third.at(-1).ProviderIds, mb);
});

test('Derselbe geänderte Titel kommt wegen des Puffers mehrmals: Index nur einmal neu gebaut', async () => {
  const dir = tmp();
  let enriched = 0;
  const counting = { ...credits, enrich: (x) => (enriched++, x) };
  const jf = jellyfin([item('t1', 'Eins', ['Drake']), item('t2', 'Zwei', ['Drake'])]);
  const dna = createDna(dir, counting, { indexAge: -1 });
  await dna.person('drake', jf.library);
  await dna.flush();
  const first = enriched;
  jf.changed = [item('t2', 'Zwei neu', ['Drake'])];
  await dna.person('drake', jf.library);
  await wait();
  const view = await dna.person('drake', jf.library);
  assert.equal(view.songs.find((song) => song.id === 't2').name, 'Zwei neu');
  const rebuilt = enriched;
  assert.ok(rebuilt > first);
  // Jellyfin liefert t2 unverändert noch zweimal (minDateLastSaved mit einer Stunde Puffer)
  await wait();
  await dna.person('drake', jf.library);
  await wait();
  const again = await dna.person('drake', jf.library);
  await wait();
  assert.ok(jf.asked.filter((p) => p.minDateLastSaved).length >= 3);
  assert.equal(enriched, rebuilt);
  assert.equal(again.songs.find((song) => song.id === 't2').name, 'Zwei neu');
});

test('Titel mit „(feat. …)“ unverändert noch einmal gemeldet: kein Neuaufbau, der Gast bleibt sichtbar', async () => {
  const dir = tmp();
  // Das echte enrich aus credits.js: Es schreibt die Gäste in den Eintrag selbst
  const real = createCredits(dir);
  let enriched = 0;
  const counting = { ...credits, enrich: (x) => (enriched++, real.enrich(x)) };
  const songs = () => [item('t1', 'Eins (feat. Rihanna)', ['Drake']), item('t2', 'Zwei', ['Drake feat. Future'])];
  const jf = jellyfin(songs());
  const dna = createDna(dir, counting, { indexAge: -1 });
  const view = await dna.person('drake', jf.library);
  assert.deepEqual(view.partners.map((p) => p.name).sort(), ['Future', 'Rihanna']);
  await dna.flush();
  const built = enriched;
  jf.changed = songs(); // derselbe Stand, wegen des Puffers von einer Stunde
  await dna.person('drake', jf.library);
  await wait();
  const again = await dna.person('drake', jf.library);
  await wait();
  assert.equal(enriched, built);
  assert.deepEqual(again, view);
});

test('Aufbau gibt nach Zeit ab, auch bei wenigen, langsamen Titeln', async () => {
  const slow = (x) => {
    const until = performance.now() + 1;
    while (performance.now() < until);
    return x;
  };
  let pauses = 0;
  const list = Array.from({ length: 200 }, (_, i) => item(`t${i}`, `Titel ${i}`, ['Drake']));
  const index = await buildIndex(list, {}, slow, async () => void pauses++);
  assert.equal(index.tracks.size, 200);
  assert.ok(pauses >= 4, `nur ${pauses} Pausen in rund 200 ms`);
});

test('loadTracks: eine Seite ist verkleinert, bevor die nächste angefragt wird', async () => {
  let read = 0;
  const big = (Id) => ({ Id, Type: 'Audio', get Name() { read++; return Id; } });
  const readBefore = [];
  const library = async (_path, params) => {
    readBefore.push(read);
    return { Items: params.startIndex === '0' ? [big('a'), big('b')] : [big('c')], TotalRecordCount: 3 };
  };
  const list = await loadTracks(library, 2, 1);
  assert.deepEqual(readBefore, [0, 2]);
  assert.deepEqual(list.map((x) => x.Id), ['a', 'b', 'c']);
});

test('Aufbau legt für viele schnelle Titel keine Pause ein', async (t) => {
  t.mock.method(Date, 'now', () => 0);
  const list = Array.from({ length: 500 }, (_, i) => item(`t${i}`, `Titel ${i}`, ['Drake']));
  const pause = t.mock.fn();
  const index = await buildIndex(list, {}, (x) => x, pause);
  assert.equal(index.tracks.size, list.length);
  assert.equal(pause.mock.callCount(), 0);
});

test('loadTracks: ohne Gesamtzahl zählt die volle Rohseite auch mit ungültigem Eintrag', async () => {
  let read = 0;
  const calls = [];
  const library = async (_path, { startIndex }) => {
    calls.push([startIndex, read]);
    return { Items: startIndex === '0' ? [{ Id: 'a', get Name() { read++; return 'Eins'; } }, null] : [{ Id: 'b' }] };
  };
  const list = await loadTracks(library, 2);
  assert.deepEqual(list.map(({ Id }) => Id), ['a', 'b']);
  assert.deepEqual(calls, [['0', 0], ['2', 1]]);
});
