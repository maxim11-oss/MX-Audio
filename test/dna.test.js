import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hiddenProducer, buildIndex, patchIndex, mergeExtras, songView, personView, pairView, parseRelease, matchSamples, loadTracks, createDna } from '../server/dna.js';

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
  const first = createDna(dir, credits);
  await first.song('t1', library);
  await new Promise((resolve) => setTimeout(resolve, 30));
  await first.flush();
  assert.ok(fs.existsSync(path.join(dir, 'dna-library.json')));
  assert.equal(fs.readdirSync(dir).some((name) => name.endsWith('.tmp')), false);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'dna-library.json'), 'utf8'))), ['at', 'fullAt', 'items']);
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

// ---------- Instrumente, Release-Ebene, MBID, Abgleich über Position ----------

const art = (name, id) => ({ name, id });
const rel = (type, artist, attributes = [], extra = {}) => ({ 'target-type': 'artist', type, attributes, artist, ...extra });

test('Instrumente und Gesang aus den Attributen, deutsch bei den häufigen', () => {
  const rel1 = {
    media: [
      {
        position: 1,
        tracks: [
          {
            position: 1,
            title: 'Song',
            recording: {
              relations: [
                rel('instrument', art('Gitarrist', 'g1'), ['guitar']),
                rel('instrument', art('Multi', 'm1'), ['electric guitar', 'additional', 'ocarina']),
                rel('instrument', art('Schlagwerker', 'd1'), ['drums', 'guest']),
                rel('instrument', art('Ohne', 'o1'), []),
                rel('performer', art('Pianist', 'p1'), ['piano']),
                rel('vocal', art('Sängerin', 's1'), ['lead vocals']),
                rel('vocal', art('Gast', 's2'), ['guest', 'lead vocals']),
                rel('vocal', art('Chorist', 's3'), ['background vocals']),
                rel('vocal', art('Chor', 's4'), []),
                rel('mastering', art('Mastering Engineer', 'e1')),
                rel('recording', art('Techniker', 'e2')),
                rel('performing orchestra', art('Orchester X', 'x1')),
              ],
            },
          },
        ],
      },
    ],
  };
  const { people } = parseRelease(rel1, [{ id: 't', name: 'Song' }]).t;
  const roles = (name) => people.filter(([n]) => n === name).map(([, r]) => r);
  assert.deepEqual(roles('Gitarrist'), ['Gitarre']);
  assert.deepEqual(roles('Multi'), ['E-Gitarre', 'Ocarina']);
  assert.deepEqual(roles('Schlagwerker'), ['Schlagzeug']);
  assert.deepEqual(roles('Ohne'), []);
  assert.deepEqual(roles('Pianist'), ['Klavier']);
  assert.deepEqual(roles('Sängerin'), ['Gesang']);
  assert.deepEqual(roles('Gast'), ['Gastgesang']);
  assert.deepEqual(roles('Chorist'), ['Hintergrundgesang']);
  assert.deepEqual(roles('Chor'), ['Gesang']);
  assert.deepEqual(roles('Mastering Engineer'), ['Mastering']);
  assert.deepEqual(roles('Techniker'), ['Technik']);
  assert.deepEqual(roles('Orchester X'), ['Orchester']);
});

test('Release-Ebene: Produzent, Mix und Mastering gelten fürs Album, wenn der Titel für die Rolle nichts hat', () => {
  const doc = {
    relations: [rel('producer', art('Album-Produzent', 'ap')), rel('mix', art('Album-Mixer', 'am')), rel('mastering', art('Master', 'ma')), rel('instrument', art('Egal', 'eg'), ['guitar'])],
    media: [
      {
        position: 1,
        tracks: [
          { position: 1, title: 'Eins', recording: { relations: [rel('producer', art('Eigener Produzent', 'ep'))] } },
          { position: 2, title: 'Zwei', recording: { relations: [] } },
        ],
      },
    ],
  };
  const out = parseRelease(doc, [{ id: 'a', name: 'Eins' }, { id: 'b', name: 'Zwei' }, { id: 'c', name: 'Bonus' }]);
  // Eins hat selbst einen Produzenten: der des Albums kommt nicht dazu; Mix und Mastering schon
  assert.deepEqual(out.a.people.map(([n, r]) => [n, r]), [['Eigener Produzent', 'Produzent'], ['Album-Mixer', 'Mix'], ['Master', 'Mastering']]);
  assert.deepEqual(out.b.people.map(([n, r]) => [n, r]), [['Album-Produzent', 'Produzent'], ['Album-Mixer', 'Mix'], ['Master', 'Mastering']]);
  // Nicht zugeordneter Titel bekommt gar nichts, Instrumente am Release gelten nicht fürs Album
  assert.equal(out.c, undefined);
  assert.ok(!out.a.people.some(([n]) => n === 'Egal'));
  // Zwei Produzenten am Release kommen beide
  const two = { relations: [rel('producer', art('P1', '1')), rel('producer', art('P2', '2'))], media: [{ position: 1, tracks: [{ position: 1, title: 'Eins', recording: { relations: [] } }] }] };
  assert.deepEqual(parseRelease(two, [{ id: 'a', name: 'Eins' }]).a.people.map(([n]) => n), ['P1', 'P2']);
});

test('Abgleich im Release: Intro und Live-Fassung über Disc und Position, MBID nur beim ersten Eintrag einer Person', () => {
  const doc = {
    media: [
      { position: 1, tracks: [{ position: 1, title: 'Intro', length: 60000, recording: { relations: [rel('producer', art('Erste', 'p-1'))] } }, { position: 2, title: 'Song', length: 200000, recording: { relations: [rel('producer', art('Zweite', 'p-2')), rel('mix', art('Zweite', 'p-2'))] } }] },
      { position: 2, tracks: [{ position: 1, title: 'Intro', length: 80000, recording: { relations: [rel('producer', art('Dritte', 'p-3'))] } }] },
    ],
  };
  const out = parseRelease(doc, [
    { id: 'i2', name: 'Intro', disc: 2, pos: 1, seconds: 80 },
    { id: 'i1', name: 'Intro', disc: 1, pos: 1, seconds: 60 },
    { id: 's', name: 'Song', disc: 1, pos: 2, seconds: 200 },
  ]);
  assert.deepEqual(out.i1.people, [['Erste', 'Produzent', 'p-1']]);
  assert.deepEqual(out.i2.people, [['Dritte', 'Produzent', 'p-3']]);
  assert.deepEqual(out.s.people, [['Zweite', 'Produzent', 'p-2'], ['Zweite', 'Mix']]);
});

test('Index: Personen über MBID zusammenführen, Namensvettern trennen', async () => {
  const list = [
    item('a', 'Eins', ['Interpret'], { AlbumId: 'al1' }),
    item('b', 'Zwei', ['Interpret'], { AlbumId: 'al1' }),
    item('c', 'Drei', ['Interpret'], { AlbumId: 'al2', People: [{ Name: 'John Smith', Type: 'Producer' }] }),
  ];
  const extras = {
    al1: { tracks: { a: { people: [['Aubrey Graham', 'Texter', 'mbid-drake'], ['John Smith', 'Produzent', 'mbid-smith1']] }, b: { people: [['Drake', 'Produzent', 'mbid-drake'], ['John Smith', 'Mix', 'mbid-smith2']] } } },
  };
  const index = await buildIndex(list, extras);
  // Zwei Schreibweisen, eine Person
  const drake = songView(index, 'b').people.find((p) => p.roles.includes('Produzent'));
  const graham = songView(index, 'a').people.find((p) => p.roles.includes('Texter'));
  assert.equal(drake.key, graham.key);
  assert.equal(index.persons.get(drake.key).trackIds.size, 2);
  // Zwei Menschen, ein Name: zwei Personen
  const smiths = [...index.persons.values()].filter((p) => p.name === 'John Smith');
  assert.equal(smiths.length, 2);
  assert.notEqual(smiths[0].key, smiths[1].key);
  assert.equal(smiths[0].key, 'johnsmith');
  assert.ok(smiths[1].key.startsWith('johnsmith-'));
  // Ohne MBID (Jellyfin-People) geht der mehrdeutige Name zum einfachen Schlüssel
  assert.ok(songView(index, 'c').people.some((p) => p.key === 'johnsmith'));
  // Ohne jede MBID gilt der alte Weg
  const plain = await buildIndex(list, { al1: { tracks: { a: { people: [['Aubrey Graham', 'Texter']] } } } });
  assert.ok(plain.persons.has('aubreygraham'));
});

test('Index: Name aus der Bibliothek ist der Anzeigename, auch wenn MusicBrainz anders schreibt', async () => {
  const list = [item('a', 'Eins', ['Drake'], { AlbumId: 'al1' }), item('b', 'Zwei', ['X'], { AlbumId: 'al2' })];
  const extras = { al2: { tracks: { b: { people: [['Aubrey Graham', 'Texter', 'mbid-drake']] } } }, al1: { tracks: { a: { people: [['Drake', 'Produzent', 'mbid-drake']] } } } };
  const index = await buildIndex(list, extras);
  const person = songView(index, 'b').people.find((p) => p.roles.includes('Texter'));
  assert.equal(person.name, 'Drake');
  assert.equal(index.persons.get(person.key).trackIds.size, 2);
});

test('Nicht-lateinische Künstler bilden keinen gemeinsamen leeren Schlüssel', async () => {
  const list = [item('j', '夜に駆ける', ['YOASOBI']), item('k', '愛のうた', ['宇多田ヒカル']), item('l', 'Wow', ['!!!', 'Mø'])];
  const index = await buildIndex(list);
  assert.ok(!index.persons.has(''));
  assert.deepEqual([...index.persons.keys()].sort(), ['!!!', 'mo', 'yoasobi', '宇多田ヒカル'].sort());
  const view = personView(index, '宇多田ヒカル');
  assert.deepEqual(view.songs.map((s) => s.id), ['k']);
});

// ---- Dienst: MBID, Wiederholung nach 14/60 Tagen ----
const service = (overrides = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
  const asked = [];
  const credits = {
    enrich: (x) => x,
    findRelease: async (...args) => {
      asked.push(['find', ...args]);
      return overrides.found === false ? null : 'rel-by-search';
    },
    musicbrainz: async (pathname) => {
      asked.push(['load', pathname.split('?')[0]]);
      if (pathname.startsWith('release/dead')) throw Object.assign(new Error('weg'), { status: 404 });
      return overrides.release || { media: [{ position: 1, tracks: [{ position: 1, title: 'Love Me', recording: { relations: [rel('producer', art('P', 'pm'))] } }] }] };
    },
  };
  return { dir, asked, credits };
};
const one = [item('t1', 'Love Me', ['Lil Wayne'], { IndexNumber: 1, ParentIndexNumber: 1, ProviderIds: { MusicBrainzAlbum: 'good' } })];
const lib = (list) => (pathname, params) => Promise.resolve(params.ids ? { Items: list.filter((x) => x.Id === params.ids) } : { Items: list, TotalRecordCount: list.length });

test('Release-Id aus Jellyfin: direkt laden statt Textsuche; unbekannte Id fällt auf die Suche zurück', async () => {
  const a = service();
  await createDna(a.dir, a.credits).song('t1', lib(one));
  const dna = createDna(a.dir, a.credits);
  await dna.person('lilwayne', lib(one));
  assert.deepEqual(a.asked, []);
  const view = await dna.song('t1', lib(one));
  assert.deepEqual(a.asked, [['load', 'release/good']]);
  assert.ok(view.people.some((p) => p.name === 'P' && p.roles.includes('Produzent')));
  // Unbekannte Id
  const b = service();
  const dead = [{ ...one[0], ProviderIds: { MusicBrainzAlbum: 'dead' } }];
  const dnaB = createDna(b.dir, b.credits);
  await dnaB.person('lilwayne', lib(dead));
  await dnaB.song('t1', lib(dead));
  assert.deepEqual(b.asked.map((x) => x[0] + ':' + x[1]), ['load:release/dead', 'find:Album', 'load:release/rel-by-search']);
  // Ohne ProviderIds: wie bisher
  const c = service();
  const plain = [{ ...one[0], ProviderIds: undefined }];
  const dnaC = createDna(c.dir, c.credits);
  await dnaC.person('lilwayne', lib(plain));
  await dnaC.song('t1', lib(plain));
  assert.deepEqual(c.asked.map((x) => x[0]), ['find', 'load']);
});

test('Album mit Treffer, aber ohne Personen: nach 14 und nach 60 Tagen erneut, danach nicht mehr', async () => {
  const empty = { media: [{ position: 1, tracks: [{ position: 1, title: 'Love Me', recording: { relations: [] } }] }] };
  const s = service({ release: empty });
  const dna = createDna(s.dir, s.credits);
  const realNow = Date.now;
  let day = 0;
  Date.now = () => realNow() + day * 86400000;
  try {
    await dna.person('lilwayne', lib(one));
    const loads = () => s.asked.filter((x) => x[0] === 'load').length;
    await dna.song('t1', lib(one));
    assert.equal(loads(), 1);
    day = 13;
    await dna.song('t1', lib(one));
    assert.equal(loads(), 1, 'vor 14 Tagen nicht');
    day = 15;
    await dna.song('t1', lib(one));
    assert.equal(loads(), 2, 'nach 14 Tagen');
    day = 15 + 59;
    await dna.song('t1', lib(one));
    assert.equal(loads(), 2);
    day = 15 + 61;
    await dna.song('t1', lib(one));
    assert.equal(loads(), 3, 'nach 60 Tagen');
    day = 1000;
    await dna.song('t1', lib(one));
    assert.equal(loads(), 3, 'danach nicht mehr');
  } finally {
    Date.now = realNow;
  }
  // Mit Personen: nie wieder
  const full = service();
  const dnaFull = createDna(full.dir, full.credits);
  await dnaFull.person('lilwayne', lib(one));
  await dnaFull.song('t1', lib(one));
  Date.now = () => realNow() + 500 * 86400000;
  try {
    await dnaFull.song('t1', lib(one));
  } finally {
    Date.now = realNow;
  }
  assert.equal(full.asked.filter((x) => x[0] === 'load').length, 1);
});

test('Wiederholung läuft im Hintergrund nach einem frischen Index, nicht nur beim Öffnen', async () => {
  const empty = { media: [{ position: 1, tracks: [{ position: 1, title: 'Love Me', recording: { relations: [] } }] }] };
  const s = service({ release: empty });
  // Alter Eintrag auf der Platte: einmal gefragt vor 20 Tagen, ohne Personen
  fs.writeFileSync(path.join(s.dir, 'dna.json'), JSON.stringify({ albums: { al1: { at: Date.now() - 20 * 86400000, found: true, tracks: { t1: { people: [], uses: [], usedIn: [] } } } }, songs: {} }));
  const dna = createDna(s.dir, s.credits);
  await dna.person('lilwayne', lib(one));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(s.asked.filter((x) => x[0] === 'load').length, 1);
});

test('Namensvetter: Person-Seite findet den Schlüssel mit Anhang', async () => {
  const s = service();
  const list = [item('a', 'Eins', ['X'], { AlbumId: 'al1' }), item('b', 'Zwei', ['Y'], { AlbumId: 'al2' })];
  fs.writeFileSync(
    path.join(s.dir, 'dna.json'),
    JSON.stringify({ albums: { al1: { at: Date.now(), found: true, n: 1, share: 1, tracks: { a: { people: [['John Smith', 'Mix', 'aaaaaaaa-1']], uses: [], usedIn: [] } } }, al2: { at: Date.now(), found: true, n: 1, share: 1, tracks: { b: { people: [['John Smith', 'Mix', 'bbbbbbbb-2']], uses: [], usedIn: [] } } } }, songs: {} })
  );
  const dna = createDna(s.dir, s.credits);
  const second = (await dna.song('b', lib(list))).people.find((p) => p.roles.includes('Mix'));
  assert.equal(second.key, 'johnsmith-bbbbbbbb');
  assert.deepEqual((await dna.person(second.key, lib(list))).songs.map((x) => x.id), ['b']);
  assert.deepEqual((await dna.person('John Smith', lib(list))).songs.map((x) => x.id), ['a']);
});

test('Bibliothek: Disc, Position, Länge und Release-Id (einmal je Album) kommen in den Index', async () => {
  const data = [
    { Id: 'x1', Type: 'Audio', Name: 'A', AlbumId: 'al', IndexNumber: 1, ParentIndexNumber: 2, RunTimeTicks: 2000000000, ProviderIds: { MusicBrainzAlbum: 'mbid', MusicBrainzTrack: 'nicht' } },
    { Id: 'x2', Type: 'Audio', Name: 'B', AlbumId: 'al', IndexNumber: 2, ParentIndexNumber: 2, RunTimeTicks: 1000000000, ProviderIds: { MusicBrainzAlbum: 'mbid' } },
  ];
  const items = await loadTracks(async () => ({ Items: data, TotalRecordCount: 2 }), 5);
  assert.equal(items[0].ProviderIds.MusicBrainzAlbum, 'mbid');
  assert.equal(items[0].ProviderIds.MusicBrainzTrack, undefined);
  assert.equal(items[1].ProviderIds, undefined);
  const index = await buildIndex(items);
  assert.equal(index.albumMbids.get('al'), 'mbid');
  assert.deepEqual([index.tracks.get('x1').disc, index.tracks.get('x1').pos, index.tracks.get('x1').seconds], [2, 1, 200]);
});

// ---------- Einsetzen statt Neuaufbau, Speichern ----------

// Index so vergleichen, dass Reihenfolgen mitzählen (Titel je Person, Rollen, Anzeigenamen)
const shape = (index) => ({
  tracks: [...index.tracks.values()].map((t) => ({ ...t, people: [...t.people.values()] })),
  persons: [...index.persons.values()].map((p) => ({ ...p, trackIds: [...p.trackIds] })).sort((a, b) => (a.key < b.key ? -1 : 1)),
  byTitle: [...index.byTitle].map(([k, list]) => [k, list.map((t) => t.id)]),
  albumTracks: [...index.albumTracks].map(([k, list]) => [k, list.map((t) => t.id)]),
  partners: [...index.persons.keys()].sort().map((key) => [key, [...partnersOfTest(index, key)]]),
});
const partnersOfTest = (index, key) => {
  const counts = new Map();
  for (const id of index.persons.get(key).trackIds) for (const other of index.tracks.get(id).people.keys()) if (other !== key) counts.set(other, (counts.get(other) || 0) + 1);
  return counts;
};

function library(n) {
  const names = ['Drake', 'Björk', 'Lil Wayne', 'Beyoncé', 'Sigur Rós', 'Noah Shebib', 'Æon', 'Straße', 'Future'];
  return Array.from({ length: n }, (_, i) => ({
    Id: `x${i}`, Type: 'Audio', Name: `Lied ${i % 7} (Live)`, Artists: [names[i % names.length], ...(i % 3 === 0 ? [names[(i + 4) % names.length]] : [])], AlbumArtist: names[i % names.length],
    AlbumId: `a${i % 4}`, Album: `Album ${i % 4}`, IndexNumber: i, ParentIndexNumber: 1, ArtistItems: [{ Name: names[i % names.length], Id: `ar${i % 5}` }],
    People: [{ Name: names[(i + 2) % names.length], Type: 'Producer' }],
  }));
}

test('Einsetzen: Index sieht aus wie ein ganzer Neuaufbau (Reihenfolgen, Anzeigenamen, Partner)', async () => {
  const list = library(60);
  let albums = {};
  const songs = {};
  const credits = (item) => item;
  const index = await buildIndex(list, mergeExtras(albums, songs), credits);
  const step = async (albumId, people, ids) => {
    albums = {
      ...albums,
      [albumId]: { at: 1, found: true, tracks: Object.fromEntries(list.filter((t) => t.AlbumId === albumId).map((t, i) => [t.Id, { people: people(i), uses: [], usedIn: [] }])) },
    };
    assert.equal(patchIndex(index, mergeExtras(albums, songs), credits, ids || list.filter((t) => t.AlbumId === albumId).map((t) => t.Id)), true);
    const fresh = await buildIndex(list, mergeExtras(albums, songs), credits);
    assert.deepEqual(shape(index), shape(fresh));
  };
  await step('a0', (i) => [['Mike Will', 'Produzent', 'm0'], ['DRAKE', 'Texter'], ['Neu Person', 'Mix']]);
  await step('a1', (i) => [['Mike Will', 'Produzent', 'm0'], ['Björk', 'Gesang']]);
  // Eine Person fällt aus dem Album weg, eine andere kommt: alte Einträge müssen verschwinden
  await step('a0', (i) => [['Jemand Anders', 'Komponist', 'j1']]);
  await step('a2', () => []);
  // Genius: ein einzelner Titel
  songs.x5 = { at: 1, albumId: 'a1', people: [['Genius Mann', 'Autor']], uses: [], usedIn: [] };
  assert.equal(patchIndex(index, mergeExtras(albums, songs), credits, ['x5']), true);
  assert.deepEqual(shape(index), shape(await buildIndex(list, mergeExtras(albums, songs), credits)));
});

test('Einsetzen: Namensvetter ändern die Zuordnung anderer Titel, dann gibt patchIndex false zurück', async () => {
  const list = library(12);
  const credits = (item) => item;
  const index = await buildIndex(list, {}, credits);
  // Zwei verschiedene Menschen mit dem Namen „Drake“ (verschiedene MBIDs): der Name ist nicht mehr eindeutig
  const albums = { a0: { tracks: { x0: { people: [['Drake', 'Produzent', 'aaaaaaaa-1'], ['Drake', 'Texter', 'bbbbbbbb-2']] } } } };
  assert.equal(patchIndex(index, mergeExtras(albums, {}), credits, ['x0']), false);
});

// fullAge -1: jedes Neuladen ist ein volles (die teilweise Abfrage prüft dnaIncremental.test.js)
test('Gleiche Bibliothek: Index bleibt, Datei wird nicht neu geschrieben; geänderte Bibliothek baut neu', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
  let enriched = 0;
  const credits = { enrich: (x) => (enriched++, x), findRelease: async () => null, musicbrainz: async () => null };
  let all = items;
  const lib = (pathname, params) => Promise.resolve(params.ids ? { Items: all.filter((x) => x.Id === params.ids) } : { Items: all, TotalRecordCount: all.length });
  const dna = createDna(dir, credits, { indexAge: -1, fullAge: -1 });
  await dna.person('drake', lib);
  await dna.flush();
  const file = path.join(dir, 'dna-library.json');
  const stamp = fs.statSync(file).mtimeMs;
  const afterFirst = enriched;
  await new Promise((resolve) => setTimeout(resolve, 20));
  await dna.person('drake', lib); // Liste ist alt (indexAge -1): Neuladen im Hintergrund
  await new Promise((resolve) => setTimeout(resolve, 50));
  await dna.person('drake', lib);
  await dna.flush();
  assert.equal(fs.statSync(file).mtimeMs, stamp);
  assert.equal(enriched, afterFirst);
  // Neuer Titel: neu bauen und schreiben
  all = [...items, item('t9', 'Neu', ['Drake'])];
  await dna.person('drake', lib);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok((await dna.person('drake', lib)).songs.some((song) => song.id === 't9'));
  await dna.flush();
  assert.ok(fs.statSync(file).mtimeMs > stamp);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).items.length, 5);
});

test('MusicBrainz-Antwort wird eingesetzt ohne Neuaufbau, dna.json wird gebündelt und atomar geschrieben', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
  let enriched = 0;
  const credits = {
    enrich: (x) => (enriched++, x),
    findRelease: async () => 'rel',
    musicbrainz: async () => ({ media: [{ tracks: [{ title: 'Love Me', recording: { relations: [{ 'target-type': 'artist', type: 'producer', artist: { name: 'Mike Will Made It' } }] } }] }] }),
  };
  const lib = (pathname, params) => Promise.resolve(params.ids ? { Items: items.filter((x) => x.Id === params.ids) } : { Items: items, TotalRecordCount: items.length });
  const dna = createDna(dir, credits);
  await dna.person('drake', lib);
  const before = enriched;
  const view = await dna.song('t1', lib);
  assert.equal(view.complete, true);
  assert.ok(view.people.some((p) => p.key === 'mikewillmadeit'));
  // Nur die vier Titel des Albums wurden neu eingesetzt (kein zweiter Durchgang über 4 Titel mehr als nötig)
  assert.ok(enriched - before <= items.length);
  assert.equal(fs.existsSync(path.join(dir, 'dna.json')), false, 'noch gebündelt');
  await dna.flush();
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'dna.json'), 'utf8')).albums.al1.found);
  assert.equal(fs.readdirSync(dir).some((name) => name.endsWith('.tmp')), false);
});

test('Die geheime Hand zählt bestätigte Titel, keine Technik, Hauptkünstler oder Top 5', async () => {
  const ids = ['a', 'b', 'c', 'd'];
  const index = await buildIndex(ids.map((id) => item(id, id, ['Licht'], {
    AlbumId: id,
    People: [{ Name: 'Licht', Type: 'Producer' }, { Name: 'Top', Type: 'Producer' }, { Name: 'Ton', Type: 'Engineer' }],
  })), Object.fromEntries(ids.map((id) => [id, { tracks: { [id]: { people: [
    ['Klang', 'Mastering'], ['Echo', 'Mix'], ['Farbe', id === 'd' ? 'Autor' : 'Produzent'], ['Farbe', id === 'b' ? 'Co-Produzent' : 'Gesang'],
  ] } } }])));
  const artists = ['A', 'B', 'C', 'D', 'TOP', 'Farbe'];
  assert.equal(hiddenProducer(index, { ids: ['a', 'a', 'b', 'fehlt'], artists }), null);
  const result = hiddenProducer(index, { ids: [...ids, 'fehlt'], artists });
  assert.deepEqual(result, { name: 'Farbe', titles: 3, checked: 4, covers: ['a', 'b', 'c'] });
});
