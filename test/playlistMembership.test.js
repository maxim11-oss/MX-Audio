// Differenzlogik und Hilfen von "Zu Playlist hinzufügen" (web/src/playlistMembership.js), ohne Netz und ohne Oberfläche.
// Aufruf: node --test test/playlistMembership.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADD_CHUNK,
  FAVORITES,
  applyChanges,
  choose,
  defaultChoice,
  editable,
  expectedResults,
  failureText,
  haveFromRows,
  matches,
  nextChoice,
  orderPlaylists,
  placePopover,
  planChanges,
  sections,
  splitTracks,
  stateOf,
  summarize,
} from '../web/src/playlistMembership.js';

const hex = (n) => String(n).padStart(32, '0');
const A = hex(1);
const B = hex(2);
const C = hex(3);
const have = (obj) => new Map(Object.entries(obj));
const playlist = (id, name, h) => ({ id, kind: 'playlist', name, have: h });

test('splitTracks: Duplikate einmal, Spotify und ungültige Kennungen übersprungen', () => {
  const out = splitTracks([{ id: A }, { id: A }, { id: B, spotify: true }, { id: '3n0Spotify' }, { id: C }, null, {}]);
  assert.deepEqual(out.ids, [A, C]);
  assert.equal(out.skipped, 4);
  assert.deepEqual(splitTracks(undefined), { ids: [], skipped: 0 });
});

test('stateOf und Wahl: Ausgangszustand entspricht der Voreinstellung', () => {
  assert.equal(stateOf(have({ [A]: ['e1'] }), [A]), 'all');
  assert.equal(stateOf(have({ [A]: ['e1'] }), [A, B]), 'some');
  assert.equal(stateOf(have({}), [A, B]), 'none');
  assert.equal(stateOf(null, [A]), 'none');
  assert.deepEqual(['all', 'some', 'none'].map(defaultChoice), ['on', 'partial', 'off']);
});

test('nextChoice: zwei Zustände wechseln, gemischter geht an, aus, zurück', () => {
  assert.equal(nextChoice('none', 'off'), 'on');
  assert.equal(nextChoice('none', 'on'), 'off');
  assert.equal(nextChoice('all', 'on'), 'off');
  assert.equal(nextChoice('all', 'off'), 'on');
  assert.equal(nextChoice('some', 'partial'), 'on');
  assert.equal(nextChoice('some', 'on'), 'off');
  assert.equal(nextChoice('some', 'off'), 'partial');
});

test('choose: Zurück auf den Ausgangszustand nimmt die Auswahl heraus', () => {
  let s = new Map();
  s = choose(s, 'p', 'none', 'on');
  assert.equal(s.get('p'), 'on');
  s = choose(s, 'p', 'none', 'off');
  assert.equal(s.has('p'), false);
});

test('planChanges: ohne Antippen keine Änderung, auch nicht bei Duplikaten oder gemischtem Zustand', () => {
  const targets = [playlist('p1', 'Eins', have({ [A]: ['x1', 'x2'] })), playlist('p2', 'Zwei', have({ [A]: ['y1'] })), playlist('p3', 'Drei', have({}))];
  assert.deepEqual(planChanges([A], targets, new Map()), []);
  assert.deepEqual(planChanges([A, B], targets, new Map()), []);
});

test('planChanges: Abwählen entfernt alle Vorkommen, Anwählen nur fehlende Titel', () => {
  const targets = [playlist('p1', 'Eins', have({ [A]: ['x1', 'x2'] })), playlist('p2', 'Zwei', have({ [A]: ['y1'] })), playlist('p3', 'Drei', have({}))];
  const plan = planChanges([A], targets, new Map([['p1', 'off'], ['p3', 'on']]));
  assert.equal(plan.length, 2);
  assert.deepEqual(plan[0].remove, ['x1', 'x2']);
  assert.deepEqual(plan[1].add, [A]);
  // gemischt (A drin, B nicht): Antippen auf "an" legt nur B an
  const some = planChanges([A, B], [playlist('p2', 'Zwei', have({ [A]: ['y1'] }))], new Map([['p2', 'on']]));
  assert.deepEqual(some[0].add, [B]);
  // "partial" bleibt eine Nicht-Änderung, auch wenn es ausdrücklich gesetzt ist
  assert.deepEqual(planChanges([A, B], [playlist('p2', 'Zwei', have({ [A]: ['y1'] }))], new Map([['p2', 'partial']])), []);
});

test('planChanges: Ziele ohne bekannten Stand nur bei Antippen, dann frisch lesen', () => {
  // Nicht angetippt: nie anfassen
  assert.deepEqual(planChanges([A], [playlist('p1', 'Eins', null)], new Map()), []);
  assert.deepEqual(planChanges([A], [playlist('p1', 'Eins', null)], new Map([['p1', 'off']])), []);
  // Angetippt: hinein, aber beim Speichern frisch lesen (fresh), damit nichts doppelt landet
  const plan = planChanges([A], [playlist('p1', 'Eins', null)], new Map([['p1', 'on']]));
  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0].add, [A]);
  assert.equal(plan[0].fresh, true);
  assert.deepEqual(planChanges([], [playlist('p1', 'Eins', null)], new Map([['p1', 'on']])), []);
});

// Ein Mock für das Netz: protokolliert jeden Aufruf
function mockIo(state = {}) {
  const log = [];
  const lists = state.lists || {}; // Playlist -> [{ item, entry }]
  let counter = 100;
  const io = {
    log,
    async entries(id) {
      log.push(['entries', id]);
      if (state.failEntries?.includes(id)) throw new Error('Lesen fehlgeschlagen');
      return (lists[id] || []).map((row) => ({ ...row }));
    },
    async create(name, ids) {
      log.push(['create', name, ids.length]);
      if (state.failCreate) throw new Error('Anlegen fehlgeschlagen');
      const id = hex(900 + (counter += 1));
      lists[id] = ids.map((item) => ({ item, entry: `e${counter}-${item}` }));
      return { id, name };
    },
    async add(id, ids) {
      log.push(['add', id, ids.length]);
      if (state.failAdd?.includes(id) || (state.failAddAfter != null && log.filter((l) => l[0] === 'add').length > state.failAddAfter)) throw new Error('Jellyfin meldet Fehler 403.');
      lists[id] = [...(lists[id] || []), ...ids.map((item) => ({ item, entry: `n${(counter += 1)}` }))];
    },
    async remove(id, entries) {
      log.push(['remove', id, entries.length]);
      if (state.failRemove?.includes(id)) throw new Error('Entfernen fehlgeschlagen');
      lists[id] = (lists[id] || []).filter((row) => !entries.includes(row.entry));
    },
    async favoriteState() {
      log.push(['favoriteState']);
      return state.favoriteMap || new Set(state.favorites || []);
    },
    async setFavorite(id, wanted) {
      log.push(['favorite', id, wanted]);
      if (state.failFavorite?.includes(id)) throw new Error('Favorit fehlgeschlagen');
    },
  };
  return { io, lists, log };
}

test('applyChanges: Anwählen legt nur an, was jetzt noch nicht drin ist (keine Duplikate)', async () => {
  const { io, lists, log } = mockIo({ lists: { p1: [{ item: A, entry: 'a1' }] } });
  // Beim Öffnen war A noch nicht drin; inzwischen ist es hineingekommen
  const plan = planChanges([A, B], [playlist('p1', 'Eins', have({}))], new Map([['p1', 'on']]));
  const [result] = await applyChanges(plan, [A, B], io);
  assert.equal(result.status, 'ok');
  assert.equal(result.added, 1);
  assert.deepEqual(lists.p1.map((r) => r.item), [A, B]);
  assert.deepEqual(log.filter((l) => l[0] === 'add'), [['add', 'p1', 1]]);
});

test('applyChanges: war alles inzwischen drin, wird nichts gesendet', async () => {
  const { io, log } = mockIo({ lists: { p1: [{ item: A, entry: 'a1' }] } });
  const plan = planChanges([A], [playlist('p1', 'Eins', have({}))], new Map([['p1', 'on']]));
  const [result] = await applyChanges(plan, [A], io);
  assert.equal(result.status, 'noop');
  assert.equal(log.some((l) => l[0] === 'add'), false);
});

test('applyChanges: Abwählen entfernt alle Vorkommen und lässt andere Titel in Ruhe', async () => {
  const rows = [
    { item: A, entry: 'a1' },
    { item: B, entry: 'b1' },
    { item: A, entry: 'a2' },
    { item: C, entry: 'c1' },
  ];
  const { io, lists } = mockIo({ lists: { p1: rows } });
  const plan = planChanges([A], [playlist('p1', 'Eins', have({ [A]: ['a1', 'a2'] }))], new Map([['p1', 'off']]));
  const [result] = await applyChanges(plan, [A], io);
  assert.equal(result.removed, 2);
  assert.deepEqual(lists.p1.map((r) => r.entry), ['b1', 'c1']);
});

test('applyChanges: Teilerfolg, ein Ziel scheitert, die anderen laufen durch', async () => {
  const { io, lists } = mockIo({ lists: { p1: [], p2: [{ item: A, entry: 'a1' }], p3: [] }, failAdd: ['p3'] });
  const targets = [playlist('p1', 'Eins', have({})), playlist('p2', 'Zwei', have({ [A]: ['a1'] })), playlist('p3', 'Drei', have({}))];
  const plan = planChanges([A], targets, new Map([['p1', 'on'], ['p2', 'off'], ['p3', 'on']]));
  const results = await applyChanges(plan, [A], io);
  assert.deepEqual(results.map((r) => r.status), ['ok', 'ok', 'failed']);
  assert.equal(lists.p1.length, 1);
  assert.equal(lists.p2.length, 0);
  const summary = summarize(results);
  assert.equal(summary.ok, false);
  assert.equal(summary.saved, 'Zu „Eins“ hinzugefügt, aus „Zwei“ entfernt');
  assert.deepEqual(summary.failed, [{ id: 'p3', name: 'Drei', error: 'Jellyfin meldet Fehler 403.', partial: false }]);
  assert.match(failureText(summary), /Gespeichert: Zu „Eins“ hinzugefügt, aus „Zwei“ entfernt\. Nicht gespeichert: „Drei“: Jellyfin meldet Fehler 403\./);
});

test('applyChanges: scheitert schon das Lesen, bleibt die Playlist unberührt', async () => {
  const { io, log } = mockIo({ lists: { p1: [{ item: A, entry: 'a1' }] }, failEntries: ['p1'] });
  const plan = planChanges([A], [playlist('p1', 'Eins', have({ [A]: ['a1'] }))], new Map([['p1', 'off']]));
  const [result] = await applyChanges(plan, [A], io);
  assert.equal(result.status, 'failed');
  assert.equal(log.some((l) => l[0] === 'remove'), false);
});

test('applyChanges: neue Playlist entsteht mit dem ersten Päckchen, Rest folgt, Duplikate gibt es nicht', async () => {
  const ids = Array.from({ length: ADD_CHUNK * 2 + 50 }, (_, i) => hex(i + 1));
  const { io, lists, log } = mockIo();
  const plan = planChanges(ids, [{ id: 'new:1', kind: 'new', name: 'Roadtrip', have: new Map() }], new Map([['new:1', 'on']]));
  const [result] = await applyChanges(plan, ids, io);
  assert.equal(result.status, 'ok');
  assert.equal(result.added, ids.length);
  assert.ok(result.createdId);
  assert.deepEqual(log.filter((l) => l[0] === 'create' || l[0] === 'add').map((l) => [l[0], l.at(-1)]), [['create', ADD_CHUNK], ['add', ADD_CHUNK], ['add', 50]]);
  assert.equal(new Set(lists[result.createdId].map((r) => r.item)).size, ids.length);
});

test('applyChanges: Anlegen klappt, Hinzufügen scheitert: createdId kommt zurück, ein neuer Versuch legt nicht noch eine an', async () => {
  const ids = Array.from({ length: ADD_CHUNK + 10 }, (_, i) => hex(i + 1));
  const first = mockIo({ failAddAfter: 0 });
  const target = { id: 'new:1', kind: 'new', name: 'Roadtrip', have: new Map() };
  const [partial] = await applyChanges(planChanges(ids, [target], new Map([['new:1', 'on']])), ids, first.io);
  assert.equal(partial.status, 'failed');
  assert.ok(partial.createdId);
  assert.equal(partial.added, ADD_CHUNK);
  // zweiter Versuch mit der gemerkten Kennung: es wird nur noch ergänzt
  const retry = mockIo({ lists: { [partial.createdId]: first.lists[partial.createdId] } });
  const [again] = await applyChanges(planChanges(ids, [{ ...target, createdId: partial.createdId }], new Map([['new:1', 'on']])), ids, retry.io);
  assert.equal(again.status, 'ok');
  assert.equal(retry.log.some((l) => l[0] === 'create'), false);
  assert.equal(again.added, 10);
  assert.equal(retry.lists[partial.createdId].length, ids.length);
});

test('applyChanges: Anlegen scheitert, nichts entsteht', async () => {
  const { io } = mockIo({ failCreate: true });
  const [result] = await applyChanges(planChanges([A], [{ id: 'new:1', kind: 'new', name: 'X', have: new Map() }], new Map([['new:1', 'on']])), [A], io);
  assert.equal(result.status, 'failed');
  assert.equal(result.createdId, undefined);
  assert.equal(result.error, 'Anlegen fehlgeschlagen');
});

test('applyChanges: Favoriten setzen und entfernen, einzelne Fehler werden gezählt', async () => {
  const { io, log } = mockIo({ favorites: [A], failFavorite: [C] });
  const target = { id: FAVORITES, kind: 'favorites', name: 'Lieblingssongs', have: have({ [A]: [A] }) };
  const [on] = await applyChanges(planChanges([A, B, C], [target], new Map([[FAVORITES, 'on']])), [A, B, C], io);
  // A ist schon Favorit: nur B und C werden gesetzt, C scheitert
  assert.equal(on.status, 'failed');
  assert.equal(on.added, 1);
  assert.deepEqual(on.changedIds, [B]);
  assert.match(on.error, /1 von 2/);
  assert.deepEqual(log.filter((l) => l[0] === 'favorite').map((l) => l[1]).sort(), [B, C].sort());
  const [off] = await applyChanges(planChanges([A], [target], new Map([[FAVORITES, 'off']])), [A], io);
  assert.equal(off.removed, 1);
  assert.deepEqual(log.filter((l) => l[0] === 'favorite' && l[2] === false), [['favorite', A, false]]);
});

test('applyChanges: Favorit über eine andere Version (Single/Album) wird bei jeder Version entfernt', async () => {
  // A selbst hat kein Herz, aber B (dieselbe Aufnahme auf einem anderen Album): favoriteState liefert A -> [B]
  const { io, log } = mockIo({ favoriteMap: new Map([[A, [B]]]) });
  const target = { id: FAVORITES, kind: 'favorites', name: 'Lieblingssongs', have: new Map([[A, [B]]]) };
  const [off] = await applyChanges(planChanges([A], [target], new Map([[FAVORITES, 'off']])), [A], io);
  assert.equal(off.removed, 1);
  assert.deepEqual(log.filter((l) => l[0] === 'favorite'), [['favorite', B, false]]);
  // A gilt als schon drin: Anwählen sendet nichts
  const [on] = await applyChanges(planChanges([A], [target], new Map([[FAVORITES, 'on']])), [A], io);
  assert.equal(on, undefined);
});

test('summarize: Mehrzahl, Schon-drin und Teilerfolg', () => {
  const r = (name, extra) => ({ id: name, name, kind: 'playlist', status: 'ok', added: 0, removed: 0, ...extra });
  assert.equal(summarize([r('A', { added: 1 }), r('B', { added: 2 }), r('C', { added: 1 })]).saved, 'Zu 3 Playlists hinzugefügt');
  assert.equal(summarize([r('A', { added: 1 }), r('B', { added: 2 })]).saved, 'Zu „A“ und „B“ hinzugefügt');
  assert.equal(summarize([r('A', { status: 'noop' })]).saved, 'Schon in „A“');
  assert.equal(summarize([r('A', { removed: 1 })]).saved, 'Aus „A“ entfernt');
  const part = summarize([r('A', { status: 'failed', added: 3, error: 'kaputt' })]);
  assert.equal(part.ok, false);
  assert.equal(part.saved, '');
  assert.equal(part.failed[0].partial, true);
  assert.match(failureText(part), /„A“: kaputt \(teilweise gespeichert\)/);
});

test('haveFromRows: nur gesuchte Titel, alle Vorkommen', () => {
  const map = haveFromRows([{ item: A, entry: '1' }, { item: B, entry: '2' }, { item: A, entry: '3' }], [A]);
  assert.deepEqual([...map], [[A, ['1', '3']]]);
});

test('editable: geteilte, nur lesbare Playlists fallen heraus', () => {
  const list = [{ Id: 'a' }, { Id: 'b' }, { Id: 'c' }];
  assert.deepEqual(editable(list, ['b']).map((l) => l.Id), ['a', 'c']);
  assert.deepEqual(editable(list, []).map((l) => l.Id), ['a', 'b', 'c']);
});

test('orderPlaylists: zuletzt benutzte zuerst, dann neueste Änderung, dann Name', () => {
  const list = [
    { Id: 'a', Name: 'Alt', DateLastMediaAdded: '2020-01-01T00:00:00Z' },
    { Id: 'b', Name: 'Neu', DateLastMediaAdded: '2026-01-01T00:00:00Z' },
    { Id: 'c', Name: 'Mitte', DateCreated: '2023-01-01T00:00:00Z' },
    { Id: 'd', Name: 'Zeta' },
    { Id: 'e', Name: 'Alpha' },
  ];
  assert.deepEqual(orderPlaylists(list, ['c']).map((l) => l.Id), ['c', 'b', 'a', 'e', 'd']);
  assert.deepEqual(orderPlaylists(list).map((l) => l.Id), ['b', 'c', 'a', 'e', 'd']);
});

test('matches: Groß- und Kleinschreibung, Akzente und mehrere Wörter', () => {
  assert.ok(matches('Café del Mar', 'cafe MAR'));
  assert.ok(matches('Post-Rock', 'rock'));
  assert.ok(matches('Irgendwas', ''));
  assert.equal(matches('RAP', 'rock'), false);
});

test('sections: Gespeichert in nach Stand beim Öffnen, Rest darunter, Suche filtert beide', () => {
  const rows = [
    { id: FAVORITES, name: 'Lieblingssongs', search: 'Lieblingssongs Favoriten', initial: 'all' },
    { id: 'p1', name: 'On Repeat', initial: 'some' },
    { id: 'p2', name: 'Post-Rock', initial: 'none' },
    { id: 'p3', name: 'Ungeprüft', initial: 'pending' },
  ];
  const all = sections(rows, '');
  assert.deepEqual(all.saved.map((r) => r.id), [FAVORITES, 'p1']);
  assert.deepEqual(all.rest.map((r) => r.id), ['p2', 'p3']);
  assert.deepEqual(sections(rows, 'favoriten').saved.map((r) => r.id), [FAVORITES]);
  assert.deepEqual(sections(rows, 'rock').rest.map((r) => r.id), ['p2']);
});

test('placePopover: bleibt im Fenster, wählt unten oder oben, sonst Mitte', () => {
  const view = { width: 1500, height: 900 };
  const inside = (p) => p.left >= 8 && p.left + p.width <= view.width - 8 && (p.top === undefined || p.top >= 8) && (p.bottom === undefined || p.bottom >= 8);
  // Anker oben links: unter dem Anker
  const top = placePopover({ left: 20, right: 52, top: 20, bottom: 52, width: 32, height: 32 }, view);
  assert.ok(top.top > 52 && inside(top));
  assert.ok(top.left >= 8);
  // Anker unten in der Player-Leiste: darüber, wächst nach oben
  const bar = placePopover({ left: 700, right: 732, top: 840, bottom: 872, width: 32, height: 32 }, view);
  assert.equal(bar.top, undefined);
  assert.ok(bar.bottom >= 8 && inside(bar));
  assert.ok(bar.maxHeight <= 540);
  // Anker ganz rechts: nicht über den Rand
  const right = placePopover({ left: 1470, right: 1500, top: 400, bottom: 430, width: 30, height: 30 }, view);
  assert.ok(right.left + right.width <= view.width - 8);
  // schmales, niedriges Fenster ohne Platz: zentriert, kleiner als das Fenster
  const tiny = placePopover({ left: 10, right: 40, top: 150, bottom: 180, width: 30, height: 30 }, { width: 300, height: 300 });
  assert.ok(tiny.width <= 284 && tiny.maxHeight <= 284 && tiny.left >= 8 && tiny.top >= 8);
  // ohne Anker: Mitte
  assert.ok(placePopover(null, view).top >= 8);
});

test('applyChanges trusted: nutzt den Stand beim Öffnen, liest nichts neu, Reihenfolge der Titel bleibt', async () => {
  const ids = Array.from({ length: ADD_CHUNK + 5 }, (_, i) => hex(i + 1));
  const { io, lists, log } = mockIo({ lists: { p1: [], p2: [{ item: A, entry: 'a1' }] } });
  const targets = [playlist('p1', 'Eins', have({})), playlist('p2', 'Zwei', have({ [A]: ['a1'] })), { id: FAVORITES, kind: 'favorites', name: 'Lieblingssongs', have: have({}) }];
  const plan = planChanges(ids, targets, new Map([['p1', 'on'], ['p2', 'off'], [FAVORITES, 'on']]));
  const results = await applyChanges(plan, ids, io, { trusted: true });
  assert.deepEqual(results.map((r) => r.status), ['ok', 'ok', 'ok']);
  assert.equal(log.some((l) => l[0] === 'entries' || l[0] === 'favoriteState'), false);
  assert.deepEqual(lists.p1.map((r) => r.item), ids);
  assert.equal(lists.p2.length, 0);
  assert.equal(results[2].changedIds.length, ids.length);
});

test('applyChanges: Ziele laufen gleichzeitig, Ergebnisse bleiben in Plan-Reihenfolge', async () => {
  let running = 0;
  let peak = 0;
  const { io } = mockIo();
  const add = io.add;
  io.add = async (...args) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await add(...args);
    running -= 1;
  };
  const targets = ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => playlist(id, id, have({})));
  const plan = planChanges([A], targets, new Map(targets.map((t) => [t.id, 'on'])));
  const results = await applyChanges(plan, [A], io, { trusted: true, limit: 3 });
  assert.equal(peak, 3);
  assert.deepEqual(results.map((r) => r.id), ['p1', 'p2', 'p3', 'p4', 'p5']);
});

test('applyChanges trusted: Favorit scheitert, failedIds nennt die Titel', async () => {
  const { io } = mockIo({ failFavorite: [C] });
  const target = { id: FAVORITES, kind: 'favorites', name: 'Lieblingssongs', have: have({}) };
  const [r] = await applyChanges(planChanges([A, C], [target], new Map([[FAVORITES, 'on']])), [A, C], io, { trusted: true });
  assert.equal(r.status, 'failed');
  assert.deepEqual(r.failedIds, [C]);
  assert.deepEqual(r.changedIds, [A]);
});

test('expectedResults: gleiche Meldung wie nach dem Speichern', () => {
  const targets = [playlist('p1', 'Eins', have({})), playlist('p2', 'Zwei', have({ [A]: ['a1'] }))];
  const plan = planChanges([A], targets, new Map([['p1', 'on'], ['p2', 'off']]));
  assert.equal(summarize(expectedResults(plan)).saved, 'Zu „Eins“ hinzugefügt, aus „Zwei“ entfernt');
});
