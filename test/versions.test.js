// Aufruf: node --test test/versions.test.js
// Die Versionsliste (server/versions.js): liegt auf der Platte, ist nach dem Start sofort da und wird nur noch um
// Änderungen erneuert; ein anderes Konto nutzt nie die Liste eines fremden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVersions, fileStorage, TIMING } from '../server/versions.js';
import { versionGroups } from '../web/src/sameSong.js';

const id = (n) => String(n).padStart(32, '0');
const song = (n, extra = {}) => ({ Id: id(n), Name: `Titel ${n}`, Artists: [`Künstler ${n % 3}`], AlbumArtist: 'A', RunTimeTicks: 2e9, Album: `Album ${n % 2}`, Extra: 'fällt weg', ...extra });
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'versions-')), 'versions.json');

// Ein Jellyfin, das minDateLastSaved kennt: jeder Titel hat einen Zeitpunkt, an dem er zuletzt gespeichert wurde
function jellyfin(initial) {
  const state = { items: initial.map((item) => ({ item, saved: 0 })), asked: [], clock: 1_000_000_000_000 };
  return {
    state,
    set(items, saved = state.clock) {
      for (const item of items) {
        const hit = state.items.find((entry) => entry.item.Id === item.Id);
        if (hit) Object.assign(hit, { item, saved });
        else state.items.push({ item, saved });
      }
    },
    remove(ids) {
      state.items = state.items.filter((entry) => !ids.includes(entry.item.Id));
    },
    fetchItems: async (params) => {
      state.asked.push(params);
      const since = params.minDateLastSaved ? Date.parse(params.minDateLastSaved) : -Infinity;
      return { Items: state.items.filter((entry) => entry.saved >= since).map((entry) => entry.item) };
    },
  };
}

function make(file, jf, extra = {}) {
  const user = { who: `http://jf|${'u'.repeat(32)}` };
  const versions = createVersions({ storage: file ? fileStorage(file) : undefined, who: () => user.who, fetchItems: jf.fetchItems, now: () => jf.state.clock, ...extra });
  return { versions, user };
}

test('Erster Start: ganze Liste, schlanke Felder mit Album, Datei entsteht atomar', async () => {
  const file = tmp();
  const jf = jellyfin([song(1), song(2)]);
  const { versions } = make(file, jf, { sinceStart: () => 60_000 });
  const items = await versions.items();
  assert.deepEqual(items.map((item) => item.Id), [id(1), id(2)]);
  assert.deepEqual(Object.keys(items[0]).sort(), ['Album', 'AlbumArtist', 'Artists', 'Id', 'Name', 'RunTimeTicks']);
  assert.equal(jf.state.asked.length, 1);
  assert.equal(jf.state.asked[0].minDateLastSaved, undefined);
  assert.equal(fs.existsSync(file), true);
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.items.length, 2);
  assert.match(saved.who, /^http:\/\/jf\|/);
});

test('Gastkünstler aus enrich kommen in die Liste', async () => {
  const jf = jellyfin([song(1)]);
  const enrich = (data) => ({ ...data, Items: data.Items.map((item) => ({ ...item, Artists: [...item.Artists, 'Gast'] })) });
  const { versions } = make(null, jf, { enrich, sinceStart: () => 60_000 });
  assert.deepEqual((await versions.items())[0].Artists, ['Künstler 1', 'Gast']);
});

test('Neustart mit Datei: sofort da, kein Aufruf an Jellyfin', async () => {
  const file = tmp();
  const jf = jellyfin([song(1), song(2), song(3)]);
  await make(file, jf, { sinceStart: () => 60_000 }).versions.items();
  const again = jellyfin([]);
  const { versions } = make(file, again, { sinceStart: () => 0 });
  const items = await versions.items();
  assert.equal(items.length, 3);
  assert.equal((await versions.tracks()).length, 3);
  assert.equal(again.state.asked.length, 0);
});

test('Ohne Datei vor Ablauf der Anlaufzeit: leere Liste, nichts wird angestoßen', async () => {
  const jf = jellyfin([song(1)]);
  const { versions } = make(null, jf, { sinceStart: () => 3000 });
  assert.deepEqual(await versions.items(), []);
  assert.equal(jf.state.asked.length, 0);
});

test('Auffrischen holt nur Geänderte (minDateLastSaved mit Puffer), ersetzt und ergänzt', async () => {
  const file = tmp();
  const jf = jellyfin([song(1), song(2)]);
  const { versions } = make(file, jf, { sinceStart: () => 60_000 });
  await versions.items();
  const first = jf.state.clock;
  jf.state.clock += 5 * 60 * 1000;
  jf.set([song(2, { Name: 'Umbenannt' }), song(3)]);
  await versions.refresh(false);
  const ask = jf.state.asked.at(-1);
  assert.equal(ask.minDateLastSaved, new Date(first - TIMING.overlap).toISOString());
  const items = await versions.items();
  assert.deepEqual(items.map((item) => item.Name), ['Titel 1', 'Umbenannt', 'Titel 3']);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).items.length, 3);
  // der nächste Stand baut auf dem neuen auf
  jf.state.clock += 60 * 1000;
  await versions.refresh(false);
  assert.equal(jf.state.asked.at(-1).minDateLastSaved, new Date(first + 5 * 60 * 1000 - TIMING.overlap).toISOString());
});

test('Nichts geändert: Liste bleibt, die Datei wird nicht jedes Mal neu geschrieben', async () => {
  const file = tmp();
  const jf = jellyfin([song(1)]);
  const { versions } = make(file, jf, { sinceStart: () => 60_000 });
  await versions.items();
  const stamp = fs.statSync(file).mtimeMs;
  await new Promise((resolve) => setTimeout(resolve, 15));
  jf.state.clock += 10 * 60 * 1000;
  await versions.refresh(false);
  assert.equal(fs.statSync(file).mtimeMs, stamp);
  assert.equal((await versions.items()).length, 1);
});

test('Vollständige Auffrischung bemerkt gelöschte Titel, die teilweise nicht', async () => {
  const jf = jellyfin([song(1), song(2), song(3)]);
  const { versions } = make(null, jf, { sinceStart: () => 60_000 });
  await versions.items();
  jf.remove([id(2)]);
  jf.state.clock += 60 * 1000;
  await versions.refresh(false);
  assert.equal((await versions.items()).length, 3);
  await versions.refresh(true);
  assert.deepEqual((await versions.items()).map((item) => item.Id), [id(1), id(3)]);
});

test('Gleichzeitige Auffrischungen teilen sich eine Anfrage', async () => {
  const jf = jellyfin([song(1)]);
  const { versions } = make(null, jf, { sinceStart: () => 60_000 });
  await Promise.all([versions.items(), versions.refresh(true), versions.refresh(true)]);
  assert.equal(jf.state.asked.length, 1);
});

test('Kontowechsel: eine fremde Liste gilt nicht, Datei wird verworfen', async () => {
  const file = tmp();
  const jf = jellyfin([song(1), song(2)]);
  const { versions, user } = make(file, jf, { sinceStart: () => 60_000 });
  await versions.items();
  // anderes Konto, gleiche Datei (Neustart): nichts aus der alten Liste
  const other = jellyfin([song(9)]);
  const next = make(file, other, { sinceStart: () => 60_000 });
  next.user.who = `http://jf|${'v'.repeat(32)}`;
  assert.deepEqual((await next.versions.items()).map((item) => item.Id), [id(9)]);
  assert.equal(other.state.asked[0].minDateLastSaved, undefined, 'ganze Liste statt Änderungen seit dem fremden Stand');
  assert.match(JSON.parse(fs.readFileSync(file, 'utf8')).who, /v{32}$/);
  // anderer Server, gleiches Konto
  user.who = `http://anderer|${'u'.repeat(32)}`;
  const fresh = jellyfin([song(5)]);
  const third = make(file, fresh, { sinceStart: () => 60_000 });
  third.user.who = user.who;
  assert.deepEqual((await third.versions.items()).map((item) => item.Id), [id(5)]);
});

test('forget: Liste und Datei sind weg, eine alte Antwort kommt nicht mehr hinein', async () => {
  const file = tmp();
  const jf = jellyfin([song(1)]);
  let release;
  const slow = { ...jf, fetchItems: (params) => new Promise((resolve) => (release = () => resolve(jf.fetchItems(params)))) };
  const { versions } = make(file, slow, { sinceStart: () => 60_000 });
  const loading = versions.refresh(true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  versions.forget();
  release();
  await loading;
  assert.equal(fs.existsSync(file), false);
  const { versions: ready } = make(file, jf, { sinceStart: () => 60_000 });
  await ready.items();
  assert.equal(fs.existsSync(file), true);
  ready.forget();
  assert.equal(fs.existsSync(file), false);
});

test('Kaputte oder fremdartige Datei wird ignoriert', async () => {
  for (const text of ['{kaputt', '{"v":2,"who":"x","at":1,"items":[]}', '[]', '{"v":1,"who":"x","at":"gestern","items":[]}']) {
    const file = tmp();
    fs.writeFileSync(file, text);
    const jf = jellyfin([song(1)]);
    const { versions } = make(file, jf, { sinceStart: () => 60_000 });
    assert.equal((await versions.items()).length, 1, text);
    assert.equal(jf.state.asked.length, 1, text);
  }
});

test('tracks: title, artist, album wie für den Playlist-Import; fresh holt Änderungen und wartet darauf', async () => {
  const jf = jellyfin([song(1, { Artists: ['A', 'B'] }), song(2, { Artists: [], AlbumArtist: 'Alb', Name: null, Album: undefined })]);
  const { versions } = make(null, jf, { sinceStart: () => 60_000 });
  assert.deepEqual(await versions.tracks(), [
    { id: id(1), title: 'Titel 1', artist: 'A, B', album: 'Album 1' },
    { id: id(2), title: '', artist: 'Alb', album: '' },
  ]);
  const before = jf.state.asked.length;
  await versions.tracks(false);
  assert.equal(jf.state.asked.length, before);
  jf.state.clock += 1000;
  jf.set([song(3)]);
  assert.equal((await versions.tracks(true)).length, 3);
  assert.equal(jf.state.asked.length, before + 1);
  assert.ok(jf.state.asked.at(-1).minDateLastSaved);
});

test('Schwere Abfrage läuft über die Schlange, die teilweise nicht', async () => {
  const jf = jellyfin([song(1)]);
  let queued = 0;
  const { versions } = make(null, jf, { sinceStart: () => 60_000, heavy: (job) => (queued++, job()) });
  await versions.refresh(true);
  await versions.refresh(false);
  assert.equal(queued, 1);
});

test('Zeitplan: ohne Datei nicht vor 20 s, mit Datei Änderungen ab 60 s, ganze Liste ab 10 Minuten und höchstens täglich', async () => {
  const jf = jellyfin([song(1)]);
  let boot = 5000;
  const { versions } = make(null, jf, { sinceStart: () => boot });
  assert.deepEqual(await versions.next(), { full: true, wait: TIMING.coldFirst - 5000 });
  boot = 30_000;
  assert.deepEqual(await versions.next(), { full: true, wait: 0 });
  await versions.items();
  // frisch geladen: Änderungen in 10 Minuten, nicht früher
  assert.deepEqual(await versions.next(), { full: false, wait: TIMING.incrementalEvery });
  // alte Datei, gerade gestartet: Änderungen erst nach 60 s (nicht sofort), die ganze Liste nicht vor 10 Minuten
  const file = tmp();
  await make(file, jf, { sinceStart: () => 60_000 }).versions.items();
  jf.state.clock += 3 * 60 * 60 * 1000;
  boot = 2000;
  assert.deepEqual(await make(file, jf, { sinceStart: () => boot }).versions.next(), { full: false, wait: TIMING.incrementalFirst - 2000 });
  // mehr als einen Tag alt, nach 10 Minuten Laufzeit: jetzt die ganze Liste
  jf.state.clock += 24 * 60 * 60 * 1000;
  boot = 11 * 60 * 1000;
  assert.deepEqual(await make(file, jf, { sinceStart: () => boot }).versions.next(), { full: true, wait: 0 });
});

test('Fehlgeschlagene Auffrischung wird nicht im Sekundentakt wiederholt', async () => {
  const jf = jellyfin([song(1)]);
  const { versions } = make(null, jf, { sinceStart: () => 60_000 });
  await versions.items();
  jf.state.clock += 60 * 60 * 1000;
  const failing = { ...jf, fetchItems: async () => Promise.reject(new Error('weg')) };
  const bad = make(null, failing, { sinceStart: () => 60_000 });
  await assert.rejects(bad.versions.refresh(true));
  assert.ok((await bad.versions.next()).wait >= 60_000 - 1);
});

test('groups liefert dasselbe wie versionGroups über die ganze Liste, auch nach einer Änderung', async () => {
  // Viele Titel mit gleichem Namen, Künstler und mal passender, mal anderer Länge
  const many = Array.from({ length: 400 }, (_, i) => song(i, { Name: i % 50 === 7 ? '' : `Titel ${i % 60}`, Artists: [`Künstler ${i % 4}`], RunTimeTicks: (180 + (i % 5)) * 1e7 }));
  const jf = jellyfin(many);
  const { versions } = make(null, jf, { sinceStart: () => 60_000 });
  const check = async () => {
    const all = await versions.items();
    for (const ids of [[id(3), id(63), id(7), id(3), id(9999)], many.slice(0, 200).map((item) => item.Id)]) {
      for (const cap of [undefined, 50, 210]) assert.deepEqual(await versions.groups(ids, cap), versionGroups(all, ids, cap));
    }
  };
  await check();
  jf.state.clock += 1000;
  jf.set([song(3, { Name: 'Neu' }), song(500, { Name: 'Neu', Artists: ['Künstler 0'] })]);
  await versions.refresh();
  assert.deepEqual((await versions.groups([id(3)])).groups[id(3)], [id(3), id(500)]);
  await check();
});

// ── Speicher, der auf sich warten lässt (am Handy: Cache Storage) ──
function slowStorage(data = null) {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const state = { data, saves: 0, drops: 0, release };
  const storage = {
    load: () => gate.then(() => state.data),
    save: async (next) => void ((state.data = structuredClone(next)), state.saves++),
    drop: async () => void ((state.data = null), state.drops++),
  };
  return { state, storage };
}
const WHO = `http://jf|${'u'.repeat(32)}`;
const savedList = (jf, items) => ({ v: 1, who: WHO, at: jf.state.clock, fullAt: jf.state.clock, items });

test('Neustart am Handy: Alles wartet auf den gespeicherten Stand, keine Vollabfrage, danach nur Änderungen', async () => {
  const jf = jellyfin([song(1), song(2)]);
  const { state, storage } = slowStorage(savedList(jf, [song(1), song(2)]));
  // Weit nach der Anlaufzeit: Ohne Warten stieße jede dieser Fragen die ganze Liste an
  const { versions } = make(null, jf, { storage, sinceStart: () => 60_000 });
  const all = Promise.all([versions.next(), versions.items(), versions.tracks(), versions.groups([id(1)])]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(jf.state.asked.length, 0);
  state.release();
  const [plan, items, tracks, groups] = await all;
  assert.equal(plan.full, false);
  assert.equal(items.length, 2);
  assert.equal(tracks.length, 2);
  assert.deepEqual(groups.groups[id(1)], [id(1)]);
  assert.equal(jf.state.asked.length, 0);
  jf.state.clock += 10 * 60 * 1000;
  await versions.refresh(false);
  assert.ok(jf.state.asked[0].minDateLastSaved);
});

test('Abgemeldet, während der Speicher noch liest: der alte Stand kommt nicht mehr', async () => {
  const jf = jellyfin([song(9)]);
  const { state, storage } = slowStorage(savedList(jf, [song(1)]));
  const { versions } = make(null, jf, { storage, sinceStart: () => 60_000 });
  const early = versions.refresh(false);
  versions.forget();
  state.release();
  assert.deepEqual(await early, []);
  assert.equal(state.drops, 1);
  assert.deepEqual((await versions.items()).map((item) => item.Id), [id(9)]);
});

test('Kaputter oder nicht lesbarer Speicher: wie ohne Liste', async () => {
  for (const load of [async () => Promise.reject(new Error('gesperrt')), async () => ({ v: 1, who: 'x' }), async () => 'Text']) {
    const jf = jellyfin([song(1)]);
    const storage = { load, save: async () => Promise.reject(new Error('voll')), drop: async () => {} };
    const { versions } = make(null, jf, { storage, sinceStart: () => 60_000 });
    assert.equal((await versions.items()).length, 1);
    assert.equal(jf.state.asked.length, 1);
  }
});

test('Derselbe Titel kommt wegen des Abstands noch einmal: gleiche Liste, nichts wird geschrieben', async () => {
  const jf = jellyfin([song(1), song(2)]);
  const { state, storage } = slowStorage();
  state.release();
  const { versions } = make(null, jf, { storage, sinceStart: () => 60_000 });
  const before = await versions.items();
  assert.equal(state.saves, 1);
  jf.set([song(2)]);
  jf.state.clock += 10 * 60 * 1000;
  await versions.refresh(false);
  assert.equal(await versions.items(), before);
  assert.equal(state.saves, 1);
});

// ── Seiten ──
// Ein Jellyfin, das startIndex und limit kennt; fail(startIndex) lässt eine Seite scheitern
function paged(count, fail = () => false) {
  const all = Array.from({ length: count }, (_, i) => song(i));
  const asked = [];
  const fetchItems = async (params) => {
    asked.push(params);
    if (fail(params.startIndex)) throw new Error('weg');
    return { Items: all.slice(params.startIndex, params.startIndex + params.limit), TotalRecordCount: count };
  };
  return { asked, state: { clock: 1_000_000_000_000 }, fetchItems };
}

test('Ganze Liste kommt in Seiten mit fester Reihenfolge und ist vollständig', async () => {
  const jf = paged(4500);
  const { versions } = make(null, jf, { sinceStart: () => 60_000 });
  assert.equal((await versions.refresh(true)).length, 4500);
  assert.deepEqual(jf.asked.map((params) => params.startIndex), [0, 2000, 4000]);
  assert.ok(jf.asked.every((params) => params.limit === 2000 && params.sortBy.startsWith('SortName')));
});

test('Scheitert eine Seite oder ist man mittendrin abgemeldet, bleibt die alte Liste', async () => {
  let broken = false;
  const jf = paged(4500, (start) => broken && start === 2000);
  const { state, storage } = slowStorage();
  state.release();
  let gone = false;
  const fetchItems = async (params) => (gone && params.startIndex === 2000 ? null : jf.fetchItems(params));
  const { versions } = make(null, { ...jf, fetchItems }, { storage, sinceStart: () => 60_000 });
  await versions.items();
  broken = true;
  await assert.rejects(versions.refresh(true));
  broken = false;
  gone = true;
  await assert.rejects(versions.refresh(true));
  assert.equal((await versions.items()).length, 4500);
  assert.equal(state.saves, 1);
});
