// Aufruf: node --test test/offlineReports.test.js
// Nachmelden, wenn der Speicher voll ist: Der bestätigte Beginn lässt sich nicht merken, darf aber nicht jede Minute neu
// hinausgehen (Jellyfin zählt jeden Beginn als Wiedergabe).
import test from 'node:test';
import assert from 'node:assert/strict';
import { flushReports } from '../web/src/player/offlineReports.js';
import { ACCOUNT_KEY, LATER_KEY } from '../web/src/player/storage.js';

test('Speicher voll, Netz wechselt zweimal: ein Beginn, ein Ende', async (t) => {
  const song = { itemId: 'a'.repeat(32), positionMs: 180000, paused: false, account: 'x|a' };
  let saved = JSON.stringify([song]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => (key === LATER_KEY ? saved : key === ACCOUNT_KEY ? 'x|a' : null),
    setItem(key, value) {
      if (value.length > saved.length) throw Object.assign(new Error('voll'), { name: 'QuotaExceededError' });
      saved = value;
    },
  } });
  t.after(() => delete globalThis.localStorage);
  const calls = [];
  const heard = [];
  let stopWorks = false;
  const send = async (event) => {
    calls.push(event);
    if (event === 'stop' && !stopWorks) throw Object.assign(new Error('weg'), { status: 502 });
  };
  const flush = () => flushReports(send, (id) => heard.push(id), () => true);
  await flush();
  await flush();
  stopWorks = true;
  await flush();
  await flush();
  assert.deepEqual(calls, ['start', 'stop', 'stop', 'stop']);
  assert.deepEqual(heard, [song.itemId]);
  assert.equal(saved, '[]');
});
