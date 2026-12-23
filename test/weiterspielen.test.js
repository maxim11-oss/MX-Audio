// Aufruf: node --test test/weiterspielen.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDevices } from '../social/devices.js';
import { startState } from '../web/src/queueEntries.js';
import { matchingTracks } from '../web/src/recommendations.js';
import { MORE_LIMIT, moreOrigin, moreSeed, OWN_KEPT, pickMore, sliceWithOwn, wantsMore } from '../web/src/weiterspielen.js';
import { loadWith } from './hooks.mjs';

const track = (id, name = id, artist = 'A', durationMs = 200000) => ({ id, name, artist, durationMs });
const item = (Id, Name = Id, Artists = ['A'], seconds = 200) => ({ Id, Name, Artists, RunTimeTicks: seconds * 10000000 });

test('Startpunkt ist der laufende Jellyfin-Titel', () => {
  const queue = [track('a'), track('b'), track('c')];
  assert.equal(moreSeed(queue, 2).id, 'c');
});

test('lokal oder Spotify: der letzte Jellyfin-Titel der Warteschlange', () => {
  const queue = [track('a'), track('b'), { ...track('local:x'), local: true }, { ...track('sp'), spotify: true }];
  assert.equal(moreSeed(queue, 3).id, 'b');
  assert.equal(moreSeed(queue, 2).id, 'b');
});

test('ohne Jellyfin-Titel gibt es keinen Startpunkt', () => {
  assert.equal(moreSeed([{ ...track('local:x'), local: true }, { ...track('sp'), spotify: true }], 1), null);
  assert.equal(moreSeed([], -1), null);
  assert.equal(moreSeed(null, 0), null);
});

test('mehr gibt es nur auf dem letzten Titel, bei Wiederholen aus und eingeschaltetem Schalter', () => {
  const queue = [track('a'), track('b')];
  const base = { enabled: true, repeat: 'off', queue, index: 1 };
  assert.equal(wantsMore(base), true);
  assert.equal(wantsMore({ ...base, index: 0 }), false);
  assert.equal(wantsMore({ ...base, repeat: 'all' }), false);
  assert.equal(wantsMore({ ...base, repeat: 'one' }), false);
  assert.equal(wantsMore({ ...base, enabled: false }), false);
  assert.equal(wantsMore({ ...base, queue: [], index: -1 }), false);
});

test('Titel aus der Warteschlange fallen heraus, auch derselbe Song auf anderer Veröffentlichung', () => {
  const queue = [track('a', 'Intro', 'X', 200000), track('b', 'Zwei', 'X')];
  const items = [item('a'), item('c', 'Intro', ['X'], 201), item('d', 'Drei'), item('e', 'Intro', ['X'], 90)];
  assert.deepEqual(pickMore(items, queue).map((i) => i.Id), ['d', 'e']);
});

test('jeder Song nur einmal im Mix und höchstens 25', () => {
  const items = [item('1', 'Song'), item('2', 'Song'), item('1', 'Song')];
  assert.deepEqual(pickMore(items, []).map((i) => i.Id), ['1']);
  const many = Array.from({ length: 80 }, (_, n) => item(`i${n}`, `Titel ${n}`));
  assert.equal(pickMore(many, []).length, MORE_LIMIT);
  assert.equal(pickMore(many, [], 3).length, 3);
});

test('leere oder kaputte Mixe liefern nichts', () => {
  assert.deepEqual(pickMore([], [track('a')]), []);
  assert.deepEqual(pickMore(null, null), []);
  assert.deepEqual(pickMore([{ Name: 'ohne Id' }, null], []), []);
});

test('Herkunft nur für angehängte Titel', () => {
  assert.deepEqual(moreOrigin({ radioFrom: 'Lied' }), { label: 'Radio', name: 'Radio zu Lied' });
  assert.equal(moreOrigin(track('a')), null);
  assert.equal(moreOrigin(null), null);
});

// ── Umzug auf ein anderes Gerät ──
const wire = (value) => JSON.parse(JSON.stringify(value));
const PLAYLIST = { label: 'Aus der Playlist', name: 'P', type: 'playlist', id: 'p1' };

// Ein Gerät mit dem echten useRemote; Reihe und Herkunft liegen in p
const { useRemote } = await loadWith('player/useRemote.js', { 'contexts.jsx': "export const REPEAT_NEXT = { off: 'all', all: 'one', one: 'off' };" });
function gear(queue = [], index = 0, more = {}) {
  const none = () => {};
  const p = { queue, index, track: queue[index], shuffle: false, repeat: 'off', playing: true, origin: null, queueOrigin: null, orderRef: { current: queue }, ...more };
  const R = { positionRef: { current: 5 }, trackRef: { current: null }, pendingLoad: { current: null }, remote: { current: {} }, commands: { current: {} } };
  Object.assign(p, { setQueue: (q) => (p.queue = q), setIndex: (i) => (p.index = i), setOrigin: (o) => (p.origin = o), setRepeat: none, seek: none, toggle: none, pauseNow: none, toggleShuffle: () => (p.shuffle = !p.shuffle), addToQueueHere: (list) => p.queue.push(...list), playNextHere: none });
  useRemote(R, p);
  return { p, remote: R.remote.current, commands: R.commands.current };
}
// Über den echten Dienst: Er lässt nur bekannte Felder durch. old: ein Dienst oder eine App von vorher, ohne die beiden Felder
async function move(from, old = false) {
  const devices = createDevices();
  devices.report('u', 'handy-0001', { name: 'Handy', kind: 'phone', state: { track: null } });
  assert.equal(devices.push('u', 'handy-0001', { name: 'load', arg: wire(from.remote.snapshot()) }), true);
  const [command] = await devices.wait('u', 'handy-0001', () => {}, 0);
  const arg = wire(command.arg);
  if (old) for (const t of arg.queue) for (const key of ['radioFrom', 'suggested']) delete t[key];
  const to = gear();
  assert.equal(to.remote.load(arg), true);
  return to;
}
const asked = async (queue) => {
  let names = null;
  await matchingTracks(queue, async () => ({ Items: [] }), async (list) => ((names ||= list), []));
  return names;
};
const mixed = () => [track('a', 'Eins', 'Eigen'), track('b', 'Zwei', 'Eigen'), { ...track('c', 'Drei', 'Fremd'), radioFrom: 'Zwei' }, { ...track('d', 'Vier', 'Fremd'), radioFrom: 'Zwei' }, { ...track('e', 'Fünf', 'Vorschlag'), suggested: true }].map((t, i) => ({ ...t, qid: `q${i}` }));

test('Umzug über den Dienst, auch zweimal: Die nächste Auswahl richtet sich weiter nur nach der eigenen Playlist', async () => {
  const first = gear(mixed(), 3, { origin: { label: 'Radio', name: 'Radio zu Zwei' }, queueOrigin: PLAYLIST });
  assert.deepEqual(await asked(first.p.queue), ['Eigen']);
  const second = await move(first);
  assert.deepEqual(second.p.queue.map((t) => t.radioFrom || (t.suggested ? 'Vorschlag' : '')), ['', '', 'Zwei', 'Zwei', 'Vorschlag']);
  assert.deepEqual(await asked(second.p.queue), ['Eigen']);
  // Die Reihe kommt weiter aus der Playlist, nur der laufende Titel ist „Radio zu …“
  assert.deepEqual(second.p.origin, PLAYLIST);
  const third = await move(gear(second.p.queue, second.p.index));
  assert.deepEqual(await asked(third.p.queue), ['Eigen']);
});

test('Umzug mit Zufall: Reihe und Reihenfolge ohne Zufall tragen dieselben Kennzeichen', async () => {
  const queue = mixed();
  const order = [queue[1], queue[0], ...queue.slice(2)];
  const to = await move(gear(queue, 0, { shuffle: true, orderRef: { current: order } }));
  assert.deepEqual(to.p.orderRef.current.map((t) => t.id).join(''), 'bacde');
  assert.deepEqual(await asked(to.p.orderRef.current), ['Eigen']);
});

test('Alter Dienst oder alte App: Der Umzug klappt, Angehängtes zählt dort wie bisher als selbst angemacht', async () => {
  const to = await move(gear(mixed(), 3, { queueOrigin: PLAYLIST }), true);
  assert.equal(to.p.index, 3);
  assert.ok(to.p.queue.every((t) => !('radioFrom' in t) && !('suggested' in t)));
  assert.deepEqual(await asked(to.p.queue), ['Eigen', 'Fremd', 'Vorschlag']);
});

test('Dienst: Kennzeichen nur als kurzer Text und echter Wahrheitswert', async () => {
  const devices = createDevices();
  devices.report('u', 'handy-0001', { name: 'Handy', kind: 'phone', state: { track: null } });
  const marks = [{ radioFrom: 'x'.repeat(500), suggested: true }, { radioFrom: { a: 1 }, suggested: 'ja' }, { radioFrom: '', suggested: 1 }, {}];
  devices.push('u', 'handy-0001', { name: 'load', arg: { queue: marks.map((mark, i) => ({ ...track(`t${i}`), ...mark })), index: 0 } });
  const [{ arg }] = await devices.wait('u', 'handy-0001', () => {}, 0);
  assert.deepEqual(arg.queue.map((t) => [t.radioFrom?.length, t.suggested]), [[100, true], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
});

const long = (own, added) => [...Array.from({ length: own }, (_, i) => track(`e${i}`, `E${i}`, 'Eigen')), ...Array.from({ length: added }, (_, i) => ({ ...track(`r${i}`, `R${i}`, 'Fremd'), radioFrom: 'E' }))].map((t) => ({ ...t, qid: t.id }));

test('Sehr viel angehängt: Beim Umzug kommen trotzdem genug eigene Titel mit, höchstens 100, der laufende und alles danach bleiben', async () => {
  const queue = long(60, 200);
  const to = await move(gear(queue, 250));
  assert.equal(to.p.queue.length, 100);
  assert.equal(to.p.queue.filter((t) => !t.radioFrom).length, OWN_KEPT);
  assert.equal(to.p.queue[to.p.index].id, queue[250].id);
  assert.deepEqual(to.p.queue.slice(to.p.index).map((t) => t.id), queue.slice(250).map((t) => t.id));
  assert.deepEqual(await asked(to.p.queue), ['Eigen']);
});

test('Ausschnitt: ohne Angehängtes wie bisher, was nicht mitkann zählt nicht, Grenze gilt immer', () => {
  const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);
  assert.deepEqual(sliceWithOwn(long(300, 0), 150, 130, 100), range(130, 230));
  assert.deepEqual(sliceWithOwn(long(5, 3), 6, 0, 100), range(0, 8));
  const queue = long(60, 200);
  queue[59] = { ...queue[59], spotify: true };
  const kept = sliceWithOwn(queue, 250, 160, 100, (t) => !t.spotify);
  assert.equal(kept.length, 100);
  assert.deepEqual(kept.slice(0, OWN_KEPT), range(29, 59));
  // Kein Platz und nichts Älteres zum Weglassen: lieber die kommenden Titel behalten
  assert.deepEqual(sliceWithOwn(queue, 70, 70, 100), range(70, 170));
});

test('App-Neustart: Die gemerkte Reihe behält Kennzeichen und genug eigene Titel', async () => {
  const { readSession, useSession } = await loadWith('player/useSession.js');
  const names = ['localStorage', 'window', 'document'];
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const memory = new Map();
  const target = { addEventListener() {}, removeEventListener() {} };
  const fakes = [{ getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) }, target, target];
  names.forEach((name, i) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: fakes[i] }));
  try {
    const queue = long(60, 200);
    globalThis.__effects = [];
    useSession({ positionRef: { current: 5 }, trackRef: { current: queue[250] } }, { queue, index: 250, origin: PLAYLIST });
    const stops = globalThis.__effects.splice(0).map((run) => run());
    stops.forEach((stop) => stop?.());
    const session = readSession();
    assert.equal(session.queue[session.index].id, queue[250].id);
    assert.equal(session.queue.length, OWN_KEPT + 60);
    assert.deepEqual(await asked(startState(session.queue, session.index).queue), ['Eigen']);
  } finally {
    names.forEach((name, i) => (before[i] ? Object.defineProperty(globalThis, name, before[i]) : delete globalThis[name]));
  }
});
