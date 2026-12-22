// Warteschlange mit eigener Kennung je Eintrag (Audit 15.12., Punkt 5): doppelte Titel, Zufall, Verschieben, Rückgängig.
// Entwurf Qwen3-Coder (Gliederung), Erwartungen von Claude korrigiert. Aufruf: node --test test/queueEntries.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendEntries, dropUpcoming, fresh, insertEntries, moveEntry, orderWithNext, removeEntry, restoreAfter, sameTrackAgain, shuffleOff, shuffleOn, startState, withIds } from '../web/src/queueEntries.js';

const ids = (s) => s.queue.map((t) => t.id).join('');
const reversed = (l) => [...l].reverse();

test('fresh: derselbe Titel zweimal ergibt zwei Einträge, das Original bleibt unverändert', () => {
  const track = { id: 'a' };
  const [one] = fresh([track]);
  const [two] = fresh([track]);
  assert.ok(one.qid && two.qid);
  assert.notEqual(one.qid, two.qid);
  assert.equal(track.qid, undefined);
});

test('withIds: doppelte Objekte werden getrennt, eindeutige Reihen bleiben dasselbe Array', () => {
  const a = { id: 'a' };
  const twice = withIds([a, a]);
  assert.notEqual(twice[0].qid, twice[1].qid);
  const unique = [{ id: 'a', qid: 'q1' }, { id: 'a', qid: 'q2' }];
  assert.equal(withIds(unique), unique);
  const clash = withIds([{ id: 'a', qid: 'q1' }, { id: 'b', qid: 'q1' }]);
  assert.equal(clash[0].qid, 'q1');
  assert.notEqual(clash[1].qid, 'q1');
});

test('Zufall aus: die Stelle bleibt beim zweiten von zwei gleichen Titeln', () => {
  const [a, b1, c, b2] = fresh([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'b' }]);
  const order = [a, b1, c, b2];
  // Gemischt läuft das zweite b
  const mixed = { queue: [b2, c, a, b1], index: 0 };
  const back = shuffleOff(mixed, order);
  assert.equal(ids(back), 'abcb');
  assert.equal(back.index, 3);
  assert.equal(back.queue[back.index].qid, b2.qid);
});

test('Zufall aus: neue Einträge, die nicht in der Reihenfolge stehen, kommen hinten dran', () => {
  const [a, b, x] = fresh([{ id: 'a' }, { id: 'b' }, { id: 'x' }]);
  const back = shuffleOff({ queue: [b, x, a], index: 0 }, [a, b]);
  assert.equal(ids(back), 'abx');
  assert.equal(back.index, 1);
});

test('Zufall an: der laufende Eintrag steht vorn', () => {
  const state = startState(fresh([{ id: 'a' }, { id: 'b' }, { id: 'c' }]), 1);
  const mixed = shuffleOn(state, reversed);
  assert.equal(ids(mixed), 'bca');
  assert.equal(mixed.index, 0);
});

test('Verschieben: die Stelle folgt dem laufenden Eintrag', () => {
  const state = startState(fresh([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]), 1);
  const before = moveEntry(state, 3, 0);
  assert.equal(ids(before), 'dabc');
  assert.equal(before.index, 2);
  const after = moveEntry(state, 0, 3);
  assert.equal(ids(after), 'bcda');
  assert.equal(after.index, 0);
  const behind = moveEntry(state, 3, 2);
  assert.equal(ids(behind), 'abdc');
  assert.equal(behind.index, 1);
  assert.equal(moveEntry(state, 1, 3), state);
});

test('Verschieben eines doppelten Titels trifft genau diesen Eintrag', () => {
  const [a, b1, c, b2] = fresh([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'b' }]);
  const moved = moveEntry({ queue: [a, b1, c, b2], index: 1 }, 3, 2);
  assert.deepEqual(moved.queue.map((t) => t.qid), [a.qid, b1.qid, b2.qid, c.qid]);
  assert.equal(moved.index, 1);
});

test('Entfernen: vor dem laufenden senkt die Stelle, den laufenden nicht', () => {
  const state = startState(fresh([{ id: 'a' }, { id: 'b' }, { id: 'c' }]), 1);
  const removed = removeEntry(state, 0);
  assert.equal(ids(removed), 'bc');
  assert.equal(removed.index, 0);
  assert.equal(removeEntry(state, 1), state);
  assert.equal(removeEntry(state, 2).index, 1);
});

test('Einfügen und Anhängen: leere Reihe startet bei 0, davor verschiebt die Stelle', () => {
  const empty = startState([], -1);
  assert.equal(insertEntries(empty, 0, fresh([{ id: 'a' }])).index, 0);
  assert.equal(appendEntries(empty, fresh([{ id: 'a' }])).index, 0);
  const state = startState(fresh([{ id: 'a' }, { id: 'b' }, { id: 'c' }]), 2);
  const inserted = insertEntries(state, 0, fresh([{ id: 'd' }]));
  assert.equal(ids(inserted), 'dabc');
  assert.equal(inserted.index, 3);
  const next = insertEntries(state, state.index + 1, fresh([{ id: 'x' }, { id: 'y' }]));
  assert.equal(ids(next), 'abcxy');
  assert.equal(next.index, 2);
});

test('Rückgängig nach dem Leeren bringt auch einen doppelten laufenden Titel zurück', () => {
  const [a, b, b2, c] = fresh([{ id: 'a' }, { id: 'b' }, { id: 'b' }, { id: 'c' }]);
  const state = { queue: [a, b, b2, c], index: 1 };
  const removed = state.queue.slice(state.index + 1);
  const cleared = dropUpcoming(state);
  assert.equal(ids(cleared), 'ab');
  const back = restoreAfter(cleared, b.qid, removed);
  assert.equal(ids(back), 'abbc');
  assert.equal(back.index, 1);
  // Zweimal Rückgängig fügt nichts doppelt ein
  assert.equal(restoreAfter(back, b.qid, removed), back);
});

test('Als Nächstes in der Reihenfolge ohne Zufall: hinter den laufenden Eintrag, nicht hinter den gleichen Titel davor', () => {
  const [b1, a, b2] = fresh([{ id: 'b' }, { id: 'a' }, { id: 'b' }]);
  const [x] = fresh([{ id: 'x' }]);
  assert.equal(orderWithNext([b1, a, b2], b2, [x]).map((t) => t.id).join(''), 'babx');
  assert.equal(orderWithNext([b1, a], undefined, [x]).map((t) => t.id).join(''), 'bax');
});

test('Gespeicherter Stand: Stelle wird auf die Reihe begrenzt, Einträge bekommen Kennungen', () => {
  const state = startState([{ id: 'a' }, { id: 'b' }], 5);
  assert.equal(state.index, 1);
  assert.ok(state.queue.every((t) => t.qid));
});

test('derselbe Titel als nächster Eintrag gilt als neu, eine ersetzte Reihe und das Verschieben nicht', () => {
  const [one, two, other] = fresh([{ id: 'a' }, { id: 'a' }, { id: 'b' }]);
  const queue = [one, two, other];
  assert.equal(sameTrackAgain(one, two, queue), true);
  assert.equal(sameTrackAgain(two, one, queue), true);
  assert.equal(sameTrackAgain(one, one, [other, one, two]), false); // nur verschoben
  assert.equal(sameTrackAgain(one, other, queue), false); // anderer Titel, wechselt über die Id
  assert.equal(sameTrackAgain(one, two, [two, other]), false); // neue Reihe von außen
  assert.equal(sameTrackAgain(null, one, queue), false);
  assert.equal(sameTrackAgain(one, null, queue), false);
});
