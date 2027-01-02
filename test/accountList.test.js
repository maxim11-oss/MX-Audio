// Aufruf: node --test test/accountList.test.js
// Abgleich von Angeheftetem (pins.js) und Bibliothek (library.js) mit dem Konto. Oberste Regel: Eine eigene Änderung geht
// nie verloren, weder ohne Netz noch beim Neustart noch durch ein zweites Gerät (Prüfstand: accountListBench.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBench, settle } from './accountListBench.mjs';

const album = (id) => ({ type: 'album', id, name: id });
const SEEDED = { 'musikapp.library.seeded': '1' };
const LISTS = [
  { name: 'pins', add: (gear, id) => gear.pins.togglePin(album(id)), remove: (gear, id) => gear.pins.togglePin({ id }), ids: (gear) => gear.pinIds() },
  { name: 'library', add: (gear, id) => gear.library.addToLibrary(album(id)), remove: (gear, id) => gear.library.removeFromLibrary(id), ids: (gear) => gear.libraryIds() },
];
const sorted = (list) => [...(list || [])].map((entry) => entry.id ?? entry).sort();

for (const { name, add, remove, ids } of LISTS) {
  const saved = (bench, user) => sorted(bench.account(user)[name]);
  const open = (gear) => JSON.parse(gear.storage.get(`musikapp.${name}.sync`) || '{}').dirty;

  test(`${name}: ohne Netz geändert, neu gestartet, dann hochgeladen`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    add(a, 'a');
    await a.sync();
    a.offline = true;
    add(a, 'b');
    remove(a, 'a');
    await a.sync();
    assert.deepEqual(saved(bench), ['a']);
    await a.restart();
    assert.deepEqual(ids(a), ['b']);
    a.offline = false;
    await a.sync();
    assert.deepEqual(saved(bench), ['b']);
    assert.equal(open(a), false);
  });

  test(`${name}: Scheitert nur das Hochladen, bleibt die Änderung offen, auch gegen einen neueren Stand am Server`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    add(a, 'a');
    await a.sync();
    a.broken = `PUT /${name}`;
    add(a, 'b');
    await a.sync();
    assert.equal(open(a), true);
    bench.elsewhere(name, [album('a'), album('fremd')]);
    a.broken = null;
    await a.sync();
    assert.deepEqual(sorted(ids(a)), ['a', 'b']);
    assert.deepEqual(saved(bench), ['a', 'b']);
  });

  test(`${name}: App endet mitten im Hochladen, der nächste Start lädt noch einmal hoch`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    a.hold(`PUT /${name}`);
    add(a, 'a');
    await a.sync();
    a.gate = null;
    await a.restart();
    await a.sync();
    assert.deepEqual(saved(bench), ['a']);
  });

  test(`${name}: Änderung während des Hochladens kommt im nächsten Lauf nach`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    add(a, 'a');
    const release = a.hold(`PUT /${name}`);
    await a.sync();
    add(a, 'b');
    release();
    await settle();
    assert.equal(open(a), true);
    await bench.wait(600);
    assert.deepEqual(saved(bench), ['a', 'b']);
    assert.equal(open(a), false);
  });

  test(`${name}: Änderung während der Abfrage geht einem neueren Stand vom Server vor`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    add(a, 'a');
    await a.sync();
    bench.elsewhere(name, [album('a'), album('fremd')]);
    const release = a.hold(`GET /${name}`);
    await a.sync();
    add(a, 'b');
    release();
    await settle();
    assert.ok(ids(a).includes('b'));
    assert.ok(saved(bench).includes('b'));
  });

  test(`${name}: Ein zweites Gerät übernimmt Hinzugefügtes und Entferntes`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    const b = await bench.gear('u1', SEEDED);
    add(a, 'x');
    add(a, 'y');
    await a.sync();
    await b.sync();
    assert.deepEqual(sorted(ids(b)), ['x', 'y']);
    remove(b, 'x');
    await b.sync();
    await a.sync();
    assert.deepEqual(ids(a), ['y']);
    await a.sync();
    await b.sync();
    assert.deepEqual(saved(bench), ['y']);
  });

  test(`${name}: Der erste Abgleich eines Geräts vereinigt, die Liste vom Server steht vorn`, async (t) => {
    const bench = createBench(t);
    bench.elsewhere(name, [album('server'), album('beide')]);
    const a = await bench.gear('u1', SEEDED);
    add(a, 'beide');
    add(a, 'eigen');
    await a.sync();
    assert.deepEqual(ids(a), ['server', 'beide', 'eigen']);
    assert.deepEqual(bench.account()[name].map((entry) => entry.id), ['server', 'beide', 'eigen']);
  });

  test(`${name}: Anderes Konto: Die Liste des alten kommt nicht mit und bleibt dort erhalten`, async (t) => {
    const bench = createBench(t);
    bench.elsewhere(name, [album('neu')], 'u2');
    const a = await bench.gear('u1', SEEDED);
    add(a, 'alt');
    await a.sync();
    a.user = 'u2';
    await a.sync();
    assert.deepEqual(ids(a), ['neu']);
    assert.deepEqual(saved(bench, 'u2'), ['neu']);
    assert.deepEqual(saved(bench, 'u1'), ['alt']);
  });

  test(`${name}: Ohne Dienst bleibt alles auf dem Gerät und kommt hoch, sobald es ihn gibt`, async (t) => {
    const bench = createBench(t);
    bench.known = false;
    const a = await bench.gear('u1', SEEDED);
    add(a, 'a');
    await a.sync();
    await a.restart();
    assert.deepEqual(ids(a), ['a']);
    bench.known = true;
    await a.sync();
    assert.deepEqual(saved(bench), ['a']);
  });

  test(`${name}: Mehrere Aufrufe während eines Laufs ergeben genau einen weiteren`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    const release = a.hold(`GET /${name}`);
    for (let i = 0; i < 4; i++) await a.sync();
    assert.equal(a.count(`GET /${name}`), 1);
    release();
    await bench.wait(3000);
    assert.equal(a.count(`GET /${name}`), 2);
  });

  test(`${name}: Kaputter Speicher ist eine leere Liste und überschreibt den Server nicht`, async (t) => {
    const bench = createBench(t);
    bench.elsewhere(name, [album('a')]);
    const a = await bench.gear('u1', { ...SEEDED, [`musikapp.${name}`]: '{kaputt', [`musikapp.${name}.sync`]: 'null' });
    assert.deepEqual(ids(a), []);
    await a.sync();
    assert.deepEqual(ids(a), ['a']);
    assert.deepEqual(saved(bench), ['a']);
  });

  test(`${name}: Eine laufende App lädt eine eigene Änderung nach knapp einer Sekunde hoch`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    const stop = a.pins.startPinSync();
    await bench.wait(3000);
    add(a, 'a');
    await bench.wait(1000);
    assert.deepEqual(saved(bench), ['a']);
    stop();
  });

  test(`${name}: Im Betrieb kommt eine liegengebliebene Änderung von selbst nach`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    const stop = a.pins.startPinSync();
    await bench.wait(3000);
    a.broken = `PUT /${name}`;
    add(a, 'a');
    await bench.wait(2000);
    assert.deepEqual(saved(bench), []);
    a.broken = null;
    await bench.wait(125000);
    assert.deepEqual(saved(bench), ['a']);
    stop();
  });

  test(`${name}: Änderungen von einem anderen Gerät kommen live an, nach einem Aussetzer beim Zurückkehren`, async (t) => {
    const bench = createBench(t);
    const a = await bench.gear('u1', SEEDED);
    const stop = a.pins.startPinSync();
    await bench.wait(3000);
    bench.elsewhere(name, [album('live')]);
    await bench.wait(1000);
    assert.deepEqual(ids(a), ['live']);
    a.show(false);
    await bench.wait(60000);
    bench.elsewhere(name, [album('danach')]);
    await bench.wait(1000);
    a.show(true);
    await bench.wait(1000);
    assert.deepEqual(ids(a), ['danach']);
    // Die Live-Verbindung steht wieder
    bench.elsewhere(name, [album('wieder live')]);
    await bench.wait(1000);
    assert.deepEqual(ids(a), ['wieder live']);
    stop();
  });

  test(`${name}: Ein Dienst ohne Live-Route wird alle zwei Minuten gefragt`, async (t) => {
    const bench = createBench(t);
    bench.live = false;
    const a = await bench.gear('u1', SEEDED);
    const stop = a.pins.startPinSync();
    await bench.wait(3000);
    bench.elsewhere(name, [album('x')]);
    await bench.wait(125000);
    assert.deepEqual(ids(a), ['x']);
    stop();
  });
}

test('Bibliothek: Erstfüllung aus Playlists und Angeheftetem, einmal je Konto, auch ohne Dienst', async (t) => {
  const bench = createBench(t);
  bench.playlists = ['p1', 'p2'];
  const a = await bench.gear();
  a.pins.togglePin(album('pin'));
  await a.sync();
  assert.deepEqual(sorted(a.libraryIds()), ['p1', 'p2', 'pin']);
  assert.deepEqual(sorted(bench.account().library), ['p1', 'p2', 'pin']);
  a.library.removeFromLibrary('p1');
  await a.sync();
  await a.restart();
  await a.sync();
  assert.deepEqual(sorted(a.libraryIds()), ['p2', 'pin']);
  // Neues Konto ohne Liste: füllen und hochladen
  bench.playlists = ['q'];
  a.user = 'u2';
  await a.sync();
  assert.deepEqual(sorted(bench.account('u2').library).includes('q'), true);
  assert.deepEqual(a.libraryIds().includes('p2'), false);
  bench.known = false;
  bench.playlists = ['allein'];
  const b = await bench.gear();
  await b.sync();
  assert.deepEqual(b.libraryIds(), ['allein']);
});

test('Ein Pin von einem anderen Gerät lädt hier nicht die alte Bibliothek hoch, auch wenn er zuerst ankommt', async (t) => {
  const bench = createBench(t);
  const b = await bench.gear('u1', SEEDED);
  const stop = b.pins.startPinSync();
  b.library.addToLibrary(album('alt'));
  await bench.wait(3000);
  // Nur die Pins kommen durch; die Bibliothek folgt später
  b.broken = 'GET /library';
  bench.elsewhere('library', [album('pin'), album('neu')]);
  bench.elsewhere('pins', [album('pin')]);
  await bench.wait(3000);
  assert.deepEqual(b.pinIds(), ['pin']);
  b.broken = null;
  await bench.wait(125000);
  assert.deepEqual(sorted(bench.account().library), ['neu', 'pin']);
  assert.deepEqual(sorted(b.libraryIds()), ['neu', 'pin']);
  stop();
});

test('Selbst Angeheftetes kommt in die Bibliothek und zum Konto', async (t) => {
  const bench = createBench(t);
  const a = await bench.gear('u1', SEEDED);
  const stop = a.pins.startPinSync();
  await bench.wait(3000);
  a.pins.togglePin(album('pin'));
  await bench.wait(3000);
  assert.deepEqual(sorted(bench.account().library), ['pin']);
  stop();
});

test('Bibliothek: Vom Server angelegte Playlists kommen aus der Ablage dazu', async (t) => {
  const bench = createBench(t);
  const a = await bench.gear('u1', SEEDED);
  bench.inbox = ['neu'];
  await a.sync();
  assert.deepEqual(a.libraryIds(), ['neu']);
  await a.sync();
  assert.deepEqual(sorted(bench.account().library), ['neu']);
});

test('Bibliothek: Ob der Dienst Ordner kann, überlebt Änderungen und Neustart', async (t) => {
  const bench = createBench(t);
  bench.folders = false;
  const a = await bench.gear('u1', SEEDED);
  assert.equal(a.library.foldersAvailable(), true);
  await a.sync();
  a.library.addToLibrary(album('a'));
  await a.restart();
  assert.equal(a.library.foldersAvailable(), false);
  bench.folders = true;
  await a.sync();
  assert.equal(a.library.foldersAvailable(), true);
});

test('Angeheftetes: alte Einträge mit kaputtem Zeichen im Untertitel bleiben lesbar', async (t) => {
  const bench = createBench(t);
  const a = await bench.gear('u1', { 'musikapp.pins': JSON.stringify([{ type: 'playlist', id: 'p', name: 'P', sub: 'Playlist \uFFFD 65 Titel' }, { id: 'ohne Art' }]) });
  assert.deepEqual(a.pins.readPins(), [{ type: 'playlist', id: 'p', name: 'P', sub: 'Playlist · 65 Titel' }]);
});

// ── Neue Regeln (31.12.2026): Die ersten drei sind mit dem alten Code rot ──
test('Zurück in der App: focus und visibilitychange zusammen ergeben einen Abgleich', async (t) => {
  const bench = createBench(t);
  const a = await bench.gear('u1', SEEDED);
  const stop = a.pins.startPinSync();
  await bench.wait(5000);
  a.show(false);
  await bench.wait(60000);
  a.calls = [];
  a.show(true);
  await bench.wait(3000);
  assert.deepEqual([a.count('GET /pins'), a.count('GET /library'), a.count('GET /pins/wait')], [1, 1, 1]);
  stop();
});

test('Mit Live-Verbindung fragt der Takt die Listen nicht ab, holt aber weiter neue Playlists vom Server', async (t) => {
  const bench = createBench(t);
  const a = await bench.gear('u1', SEEDED);
  const stop = a.pins.startPinSync();
  await bench.wait(5000);
  a.calls = [];
  bench.inbox = ['neu'];
  await bench.wait(119000);
  assert.deepEqual(sorted(bench.account().library), ['neu']);
  a.calls = [];
  await bench.wait(5 * 60000);
  assert.deepEqual([a.count('GET /pins'), a.count('GET /library')], [0, 0]);
  stop();
});

test('Bibliothek: Was während der Erstfüllung dazukommt, bleibt', async (t) => {
  const bench = createBench(t);
  bench.playlists = ['p'];
  const a = await bench.gear();
  const release = a.hold('GET /jf/Items');
  await a.sync();
  a.library.addToLibrary(album('eigen'));
  release();
  await settle();
  assert.deepEqual(sorted(bench.account().library), ['eigen', 'p']);
});

test('Scheitert das Hochladen beim ersten Abgleich, vereinigt der nächste noch einmal', async (t) => {
  const bench = createBench(t);
  bench.elsewhere('pins', [album('a')]);
  const a = await bench.gear();
  a.pins.togglePin(album('eigen'));
  a.broken = 'PUT /pins';
  await a.sync();
  bench.elsewhere('pins', [album('a'), album('b')]);
  a.broken = null;
  await a.sync();
  assert.deepEqual(sorted(bench.account().pins), ['a', 'b', 'eigen']);
});
