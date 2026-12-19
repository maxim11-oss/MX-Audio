// „Jetzt da“ (web/src/jetztDa.js): was im Hintergrund in die Playlists wandert und was der Hinweis sagt, ohne Netz.
// Aufruf: node --test test/jetztDa.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { INTERVAL, MAX_LISTS, addArrived, arrivals, due, run, summary, target } from '../web/src/jetztDa.js';
import { matcher } from '../web/src/importLib.js';

const hex = (n) => String(n).padStart(32, '0');
const song = (n, title, artist, album = '') => ({ id: hex(n), title, artist, album });
const want = (title, artist, id = null) => ({ title, artist, album: '', id });
const library = [song(1, 'Alpha', 'Band'), song(2, 'Beta', 'Band'), song(3, 'Gamma Ray', 'Band')];

test('arrivals: nur exakte Treffer kommen dazu', () => {
  const find = matcher(library);
  // „Gamma“ ist nur ähnlich zu „Gamma Ray“ und ein anderer Künstler passt nicht: beides bleibt fehlend
  const wanted = [want('Alpha', 'Band'), want('Gamma', 'Band'), want('Beta', 'Jemand Anderes'), want('Unbekannt', 'Band')];
  const out = arrivals(wanted, new Set(), find);
  assert.deepEqual(out.ids, [hex(1)]);
  assert.equal(out.items[0].id, hex(1));
  assert.deepEqual(out.items.slice(1), wanted.slice(1));
});

test('arrivals: schon in der Playlist vorhandene Titel werden nicht doppelt ergänzt', () => {
  const find = matcher(library);
  const wanted = [want('Alpha', 'Band'), want('Beta', 'Band')];
  const out = arrivals(wanted, new Set([hex(1)]), find);
  assert.deepEqual(out.ids, [hex(2)]);
  assert.equal(out.items[0].id, null);
});

test('arrivals: Einträge mit Id bleiben, derselbe Titel zweimal gewünscht wird einmal ergänzt', () => {
  const find = matcher(library);
  const wanted = [want('Alpha', 'Band', hex(9)), want('Beta', 'Band'), want('Beta', 'Band')];
  const out = arrivals(wanted, new Set(), find);
  assert.deepEqual(out.ids, [hex(2)]);
  assert.equal(out.items[0].id, hex(9));
});

test('addArrived: ohne neue Titel kein Aufruf, sonst Portionen zu 200 und danach die Wunschliste', async () => {
  const calls = [];
  const api = async (path, options) => calls.push([path, options.method, options.body]);
  assert.equal(await addArrived(api, 'p', { items: [], ids: [] }), 0);
  assert.equal(calls.length, 0);
  const ids = Array.from({ length: 450 }, (_, i) => hex(i + 1));
  const items = [want('A', 'B', hex(1))];
  assert.equal(await addArrived(api, 'p', { items, ids }), 450);
  assert.deepEqual(
    calls.map(([path, method]) => `${method} ${path}`),
    ['POST /music/playlists/p/items', 'POST /music/playlists/p/items', 'POST /music/playlists/p/items', 'PUT /import/lists/p']
  );
  assert.deepEqual(calls.map(([, , body]) => body.ids?.length), [200, 200, 50, undefined]);
  assert.equal(calls[3][2].items, items);
});

test('summary: ein Titel, mehrere Titel, mehrere Playlists, nichts', () => {
  assert.equal(summary([{ id: 'a', name: 'Sommer', count: 1 }]), '1 Titel aus Sommer ist jetzt da.');
  assert.equal(summary([{ id: 'a', name: 'Sommer', count: 3 }]), '3 Titel aus Sommer sind jetzt da.');
  assert.equal(
    summary([
      { id: 'a', name: 'Sommer', count: 3 },
      { id: 'b', name: 'Winter', count: 2 },
      { id: 'c', name: 'Leer', count: 0 },
    ]),
    '5 Titel aus 2 Playlists sind jetzt da.'
  );
  assert.equal(summary([{ id: 'a', name: 'Sommer', count: 0 }]), null);
  assert.equal(summary([]), null);
});

test('target: die Playlist mit den meisten neuen Titeln', () => {
  assert.equal(target([{ id: 'a', count: 1 }, { id: 'b', count: 4 }, { id: 'c', count: 4 }]).id, 'b');
  assert.equal(target([{ id: 'a', count: 0 }]), null);
});

test('due: höchstens alle sechs Stunden', () => {
  const now = 10 * INTERVAL;
  assert.equal(due(0, now), true);
  assert.equal(due(now - INTERVAL + 1000, now), false);
  assert.equal(due(now - INTERVAL, now), true);
  // Uhr zurückgestellt: nicht ewig sperren
  assert.equal(due(now + 1000, now), true);
  assert.equal(due(NaN, now), true);
});

// Ein Lauf mit gespielter Umgebung
function world({ lists, wanted, present = {}, canEdit = {}, tracks = library, fail = {} }) {
  const calls = [];
  let libraryCalls = 0;
  const playlistCalls = [];
  const store = Object.fromEntries(Object.entries(wanted).map(([id, items]) => [id, items]));
  return {
    calls,
    playlistCalls,
    libraryCalls: () => libraryCalls,
    store,
    deps: {
      lists: async () => lists,
      wanted: async (id) => {
        if (fail[id] === 'wanted') throw new Error('Dienst weg');
        return { items: store[id] || [], canEdit: canEdit[id] ?? true };
      },
      library: async () => {
        libraryCalls++;
        if (fail.library) throw new Error('Netz weg');
        return tracks;
      },
      present: async (id) => {
        playlistCalls.push(id);
        return new Set(present[id] || []);
      },
      api: async (path, { method, body }) => {
        if (fail[path.split('/')[3]] === 'write') throw new Error('Jellyfin weg');
        calls.push([method, path, body]);
        if (method === 'PUT') store[path.split('/').pop()] = body.items;
      },
    },
  };
}

test('run: ergänzt nur in eigenen Playlists, geteilte nur zum Lesen bleiben unberührt', async () => {
  const w = world({
    lists: [{ id: 'mine', name: 'Meine' }, { id: 'shared', name: 'Geteilt' }],
    wanted: { mine: [want('Alpha', 'Band'), want('Beta', 'Band')], shared: [want('Alpha', 'Band')] },
    canEdit: { shared: false },
  });
  const out = await run(w.deps);
  assert.deepEqual(out.results, [{ id: 'mine', name: 'Meine', count: 2 }]);
  assert.equal(out.complete, true);
  assert.ok(w.calls.every(([, path]) => path.includes('/mine')));
  assert.equal(w.store.shared[0].id, null);
});

test('run: zweiter Lauf ergänzt nichts mehr, nichts doppelt', async () => {
  const w = world({ lists: [{ id: 'mine', name: 'Meine' }], wanted: { mine: [want('Alpha', 'Band')] } });
  assert.equal((await run(w.deps)).results.length, 1);
  const callsAfterFirst = w.calls.length;
  assert.equal((await run(w.deps)).results.length, 0);
  assert.equal(w.calls.length, callsAfterFirst);
});

test('run: Titel schon in der Playlist werden nicht noch einmal hinzugefügt', async () => {
  const w = world({ lists: [{ id: 'mine', name: 'Meine' }], wanted: { mine: [want('Alpha', 'Band')] }, present: { mine: [hex(1)] } });
  assert.deepEqual((await run(w.deps)).results, []);
  assert.equal(w.calls.length, 0);
});

test('run: Bibliothek nur, wenn etwas fehlt, und nur einmal; Playlist nur bei Treffern laden', async () => {
  const w = world({
    lists: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' }],
    wanted: { a: [want('Alpha', 'Band', hex(1))], b: [want('Unbekannt', 'Band')], c: [want('Beta', 'Band')], d: [] },
  });
  await run(w.deps);
  assert.equal(w.libraryCalls(), 1);
  assert.deepEqual(w.playlistCalls, ['c']);
  const none = world({ lists: [{ id: 'a', name: 'A' }], wanted: { a: [want('Alpha', 'Band', hex(1))] } });
  await run(none.deps);
  assert.equal(none.libraryCalls(), 0);
});

test('run: Fehler werden übergangen, der Rest läuft, der Lauf gilt als unvollständig', async () => {
  const w = world({
    lists: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
    wanted: { a: [want('Alpha', 'Band')], b: [want('Beta', 'Band')], c: [want('Gamma Ray', 'Band')] },
    fail: { a: 'wanted', b: 'write' },
  });
  const out = await run(w.deps);
  assert.deepEqual(out.results.map((r) => r.id), ['c']);
  assert.equal(out.complete, false);

  const noLibrary = world({ lists: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], wanted: { a: [want('Alpha', 'Band')], b: [want('Beta', 'Band')] }, fail: { library: true } });
  const result = await run(noLibrary.deps);
  assert.deepEqual(result, { results: [], complete: false });
  assert.equal(noLibrary.libraryCalls(), 1);

  const noLists = await run({ lists: async () => Promise.reject(new Error('weg')) });
  assert.deepEqual(noLists, { results: [], complete: false });
});

test('run: stop beendet den Lauf (App im Hintergrund), Playlistzahl ist begrenzt', async () => {
  const w = world({ lists: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], wanted: { a: [want('Alpha', 'Band')], b: [want('Beta', 'Band')] } });
  let n = 0;
  const out = await run({ ...w.deps, stop: () => n++ >= 1 });
  assert.deepEqual(out.results.map((r) => r.id), ['a']);
  assert.equal(out.complete, false);

  const many = Array.from({ length: MAX_LISTS + 10 }, (_, i) => ({ id: `l${i}`, name: `L${i}` }));
  let asked = 0;
  await run({ ...w.deps, lists: async () => many, wanted: async () => (asked++, { items: [], canEdit: true }) });
  assert.equal(asked, MAX_LISTS);
});
