import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildIndex, songView, personView, pairView, parseRelease, matchSamples, loadTracks, createDna } from '../server/dna.js';

const item = (Id, Name, Artists, extra = {}) => ({ Id, Type: 'Audio', Name, Artists, AlbumId: 'al1', Album: 'Album', ProductionYear: 2013, ...extra });
const items = [
  item('t1', 'Love Me', ['Lil Wayne', 'Drake', 'Future'], {
    ArtistItems: [{ Name: 'Lil Wayne', Id: 'a1' }, { Name: 'Drake', Id: 'a2' }],
    People: [{ Name: 'Noah Shebib', Type: 'Producer' }, { Name: 'Lil Wayne', Type: 'Lyricist' }, { Name: 'Jemand', Type: 'Actor' }],
  }),
  item('t2', 'Tha Carter', ['Lil Wayne'], { ProductionYear: 2011, ArtistItems: [{ Name: 'Lil Wayne', Id: 'a1' }] }),
  item('t3', 'Ohne Wayne', ['Drake'], { ProductionYear: 2015 }),
  item('t4', 'Are You That Somebody?', ['Aaliyah'], { ProductionYear: 1998 }),
];

test('Index: Rollen aus Interpreten und People, Bilder aus ArtistItems', async () => {
  const index = await buildIndex(items);
  const view = songView(index, 't1');
  assert.deepEqual(view.people.map((p) => p.key), ['lilwayne', 'drake', 'future', 'noahshebib']);
  const wayne = view.people[0];
  assert.deepEqual(wayne.roles, ['Hauptkünstler', 'Texter']);
  assert.equal(wayne.main, true);
  assert.equal(wayne.imageId, 'a1');
  assert.equal(view.people[2].roles[0], 'Mitwirkender Künstler');
  assert.equal(view.people[2].imageId, null);
  assert.equal(view.people[3].main, false);
  assert.equal(view.track.imageId, 'al1');
  assert.equal(view.complete, true);
});

test('Partner und Songzahl', async () => {
  const index = await buildIndex(items);
  const wayne = songView(index, 't1').people[0];
  assert.equal(wayne.songs, 2);
  assert.equal(wayne.partners, 3);
  const view = personView(index, 'lilwayne');
  assert.deepEqual(view.partners.map((p) => [p.key, p.count]).slice(0, 1), [['drake', 1]]);
  // Hauptkünstler-Songs zuerst, dann Jahr absteigend
  assert.deepEqual(view.songs.map((s) => s.id), ['t1', 't2']);
  assert.equal(personView(index, 'niemand'), null);
});

test('Paar: gemeinsame Songs mit Rollen beider', async () => {
  const index = await buildIndex(items);
  const pair = pairView(index, 'lilwayne', 'drake');
  assert.deepEqual(pair.songs.map((s) => s.id), ['t1']);
  assert.deepEqual(pair.songs[0].rolesA, ['Hauptkünstler', 'Texter']);
  assert.deepEqual(pair.songs[0].rolesB, ['Mitwirkender Künstler']);
  assert.equal(pairView(index, 'lilwayne', 'aaliyah').songs.length, 0);
  assert.equal(pairView(index, 'lilwayne', 'xyz'), null);
});

const release = {
  media: [
    {
      tracks: [
        {
          title: 'Love Me (Explicit)',
          recording: {
            relations: [
              { 'target-type': 'artist', type: 'producer', artist: { name: 'Mike Will Made It' } },
              { 'target-type': 'artist', type: 'mix', artist: { name: 'Jaycen Joshua' } },
              { 'target-type': 'artist', type: 'instrument', artist: { name: 'Egal' } },
              { 'target-type': 'work', type: 'performance', work: { relations: [{ 'target-type': 'artist', type: 'lyricist', artist: { name: 'Aubrey Graham' } }, { 'target-type': 'artist', type: 'composer', artist: { name: 'Aubrey Graham' } }] } },
              { 'target-type': 'recording', type: 'samples material', direction: 'forward', recording: { title: 'Are You That Somebody?', 'artist-credit': [{ name: 'Aaliyah' }] } },
              { 'target-type': 'recording', type: 'samples material', direction: 'backward', recording: { title: 'Später', 'artist-credit': [{ name: 'Wer' }, { name: 'Anders' }] } },
            ],
          },
        },
        { title: 'Unbekannt', recording: { relations: [] } },
      ],
    },
  ],
};

test('MusicBrainz-Release: Rollen und Samples', () => {
  const result = parseRelease(release, [{ id: 't1', name: 'Love Me' }]);
  assert.deepEqual(Object.keys(result), ['t1']);
  assert.deepEqual(result.t1.people, [['Mike Will Made It', 'Produzent'], ['Jaycen Joshua', 'Mix'], ['Aubrey Graham', 'Texter'], ['Aubrey Graham', 'Komponist']]);
  assert.deepEqual(result.t1.uses, [{ title: 'Are You That Somebody?', artist: 'Aaliyah' }]);
  assert.deepEqual(result.t1.usedIn, [{ title: 'Später', artist: 'Wer, Anders' }]);
});

test('MusicBrainz-Angaben fließen in Index und Samples-Abgleich', async () => {
  const extras = { al1: { tracks: { t1: parseRelease(release, [{ id: 't1', name: 'Love Me' }]).t1 } } };
  const index = await buildIndex(items, extras);
  const view = songView(index, 't1');
  assert.ok(view.people.some((p) => p.key === 'mikewillmadeit' && p.roles[0] === 'Produzent'));
  assert.deepEqual(view.people.find((p) => p.key === 'aubreygraham').roles, ['Texter', 'Komponist']);
  assert.deepEqual(view.samples.uses, [{ title: 'Are You That Somebody?', artist: 'Aaliyah', id: 't4', imageId: 'al1' }]);
  assert.deepEqual(view.samples.usedIn, [{ title: 'Später', artist: 'Wer, Anders', id: null, imageId: null }]);
  // Neue Person erscheint auch als eigene Seite
  assert.equal(personView(index, 'mikewillmadeit').songs.length, 1);
  // Falscher Künstler: kein Treffer
  assert.equal(matchSamples(index, [{ title: 'Are You That Somebody?', artist: 'Jemand Anders' }])[0].id, null);
});

test('Bibliothek seitenweise, doppelte Titel nur einmal', async () => {
  const all = Array.from({ length: 5 }, (_, i) => ({ Id: `x${i}` }));
  const asked = [];
  const library = async (pathname, params) => {
    asked.push(params.startIndex);
    const start = Number(params.startIndex);
    // Seite 2 beginnt mit dem letzten Titel von Seite 1 (Bibliothek hat sich dazwischen verschoben)
    const from = start === 0 ? 0 : start - 1;
    return { Items: all.slice(from, from + Number(params.limit)), TotalRecordCount: all.length };
  };
  const items = await loadTracks(library, 2);
  assert.deepEqual(asked, ['0', '2', '4']);
  assert.deepEqual(items.map((item) => item.Id), ['x0', 'x1', 'x2', 'x3', 'x4']);
});

test('Song-Seite antwortet aus dem einen Titel, solange der Index lädt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
  const credits = { enrich: (item) => item, findRelease: async () => null, musicbrainz: async () => null };
  const dna = createDna(dir, credits, { waitIndex: 20 });
  const library = (pathname, params) => (params.ids ? Promise.resolve({ Items: items.filter((item) => item.Id === params.ids) }) : new Promise(() => {}));
  const view = await dna.song('t1', library);
  assert.equal(view.complete, false);
  assert.deepEqual(view.people.map((person) => person.name).slice(0, 3), ['Lil Wayne', 'Drake', 'Future']);
  await assert.rejects(dna.song('fehlt', library), (err) => err.status === 404);
});

test('Bibliothek: Seiten nach der ersten laufen parallel, Felder werden verkleinert', async () => {
  const all = Array.from({ length: 7 }, (_, i) => ({ Id: `x${i}`, Type: 'Audio', Name: `T${i}`, Overview: 'lang', People: [{ Name: 'P', Type: 'Producer', Id: 'p', Role: '' }, { Name: 'A', Type: 'Actor' }] }));
  let open = 0;
  let most = 0;
  const library = async (pathname, params) => {
    open++;
    most = Math.max(most, open);
    await new Promise((resolve) => setTimeout(resolve, 10));
    open--;
    const start = Number(params.startIndex);
    return { Items: all.slice(start, start + Number(params.limit)), TotalRecordCount: all.length };
  };
  const items = await loadTracks(library, 2, 3);
  assert.equal(items.length, 7);
  assert.equal(most, 3);
  assert.equal(items[0].Overview, undefined);
  assert.deepEqual(items[0].People, [{ Name: 'P', Type: 'Producer' }]);
});

test('Alte Bibliothek antwortet sofort, während im Hintergrund neu geladen wird', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
  const credits = { enrich: (item) => item, findRelease: async () => null, musicbrainz: async () => null };
  const dna = createDna(dir, credits, { indexAge: -1 });
  let calls = 0;
  let slow = false;
  const library = (pathname, params) => {
    if (params.ids) return Promise.resolve({ Items: items.filter((x) => x.Id === params.ids) });
    calls++;
    return slow ? new Promise(() => {}) : Promise.resolve({ Items: items, TotalRecordCount: items.length });
  };
  // Kaltstart: noch keine Liste, die Antwort kommt sofort aus dem einen Titel
  const cold = await dna.song('t2', library);
  assert.equal(cold.complete, false);
  await dna.person('lilwayne', library);
  const first = await dna.song('t2', library);
  assert.equal(first.complete, true);
  // Liste ist sofort „alt“ (indexAge 0); das Neuladen hängt, die Antwort kommt trotzdem vollständig aus der alten
  slow = true;
  const again = await dna.song('t2', library);
  assert.equal(again.complete, true);
  assert.ok(calls >= 2);
});

test('Bibliothek liegt auf der Platte und ist nach einem Neustart sofort da', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
  const credits = { enrich: (item) => item, findRelease: async () => null, musicbrainz: async () => null };
  const library = (pathname, params) => Promise.resolve(params.ids ? { Items: items.filter((x) => x.Id === params.ids) } : { Items: items, TotalRecordCount: items.length });
  await createDna(dir, credits).song('t1', library);
  assert.ok(fs.existsSync(path.join(dir, 'dna-library.json')));
  // Neustart: Jellyfin antwortet nicht mehr mit der Liste, die Person-Seite kommt trotzdem aus der Kopie
  const hanging = (pathname, params) => (params.ids ? library(pathname, params) : new Promise(() => {}));
  const view = await createDna(dir, credits, { indexAge: -1 }).person('drake', hanging);
  assert.ok(view.songs.length >= 2);
});

test('Song-Seite wartet nur kurz auf MusicBrainz, der Abruf läuft weiter', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
  let release;
  const credits = {
    enrich: (item) => item,
    findRelease: () => new Promise((resolve) => (release = resolve)),
    musicbrainz: async () => ({ media: [] }),
  };
  const library = (pathname, params) => Promise.resolve(params.ids ? { Items: items.filter((x) => x.Id === params.ids) } : { Items: items, TotalRecordCount: items.length });
  const dna = createDna(dir, credits, { waitExtra: 30 });
  await dna.person('drake', library);
  const started = Date.now();
  const view = await dna.song('t1', library);
  assert.equal(view.complete, false);
  assert.ok(view.people.length >= 3);
  assert.ok(Date.now() - started < 1000);
  release(null);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((await dna.song('t1', library)).complete, true);
});
