import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_AGE, orderActivity } from '../web/src/activityOrder.js';

const user = (name, secondsAgo, playing = false, paused = false) => ({ id: name, name, now: { item: {}, playing, paused, secondsAgo } });
const names = (list) => orderActivity(list).map((u) => u.name);

test('Freunde-Aktivität: hört gerade, pausiert, dann der jüngste Titel; Gleichstand nach Namen', () => {
  const list = [user('alt', 9000), user('pause', 0, true, true), user('neu', 60), user('Zoe', 0, true), user('Änne', 0, true)];
  const before = [...list];
  assert.deepEqual(names(list), ['Änne', 'Zoe', 'pause', 'neu', 'alt']);
  assert.deepEqual(list, before, 'die Eingabe bleibt unverändert');
});

test('Freunde-Aktivität: wer zu lange nichts gehört hat, fällt weg', () => {
  assert.deepEqual(names([user('eben noch', MAX_AGE), user('zu lange', MAX_AGE + 1)]), ['eben noch']);
  assert.deepEqual(names([]), []);
});
