// Aufruf: node --test test/listStorage.test.js
// Titelliste am Handy (web/src/native/listStorage.js): Cache Storage, geschrieben im Leerlauf, nach drop kommt nichts zurück.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listStorage } from '../web/src/native/listStorage.js';

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

// Cache Storage als Attrappe; hold() lässt den nächsten Schreibvorgang hängen, bis release() kommt
function fakeCaches(t) {
  const boxes = new Map();
  const state = { boxes, puts: 0, hold: null };
  globalThis.caches = {
    async open(name) {
      if (!boxes.has(name)) boxes.set(name, new Map());
      const box = boxes.get(name);
      return {
        match: async (key) => box.get(key)?.clone(),
        put: async (key, res) => {
          state.puts++;
          await state.hold;
          // Wie im Browser: Ein put in einen gelöschten Cache bringt ihn nicht zurück, davor geschriebenes schon
          box.set(key, res);
          boxes.set(name, box);
        },
      };
    },
    delete: async (name) => boxes.delete(name),
  };
  t.after(() => delete globalThis.caches);
  return state;
}

test('Speichern und nach dem Neustart lesen; ohne Inhalt null', async (t) => {
  fakeCaches(t);
  assert.equal(await listStorage().load(), null);
  await listStorage().save({ v: 1, items: ['ä'] });
  assert.deepEqual(await listStorage().load(), { v: 1, items: ['ä'] });
});

test('Mehrere Stände kurz hintereinander: nur der letzte wird geschrieben', async (t) => {
  const state = fakeCaches(t);
  const storage = listStorage();
  await Promise.all([storage.save({ n: 1 }), storage.save({ n: 2 })]);
  assert.equal(state.puts, 1);
  assert.deepEqual(await storage.load(), { n: 2 });
});

test('drop: ein wartendes und ein schon laufendes Speichern schreiben nichts zurück', async (t) => {
  const state = fakeCaches(t);
  const storage = listStorage();
  const waiting = storage.save({ n: 1 });
  await storage.drop();
  await waiting;
  assert.equal(state.puts, 0);
  assert.equal(await storage.load(), null);

  let release;
  state.hold = new Promise((resolve) => (release = resolve));
  const running = storage.save({ n: 2 });
  while (!state.puts) await tick(10);
  const dropped = storage.drop();
  release();
  await Promise.all([running, dropped]);
  assert.equal(await storage.load(), null);
});

test('Kein Cache Storage: kein Speicher; gesperrter oder voller meldet sich als Fehler und blockiert nichts', async (t) => {
  assert.equal(listStorage(), undefined);
  const state = fakeCaches(t);
  const storage = listStorage();
  const open = globalThis.caches.open;
  globalThis.caches.open = async () => Promise.reject(new Error('gesperrt'));
  await assert.rejects(storage.load());
  await assert.rejects(storage.save({ n: 1 }));
  globalThis.caches.open = open;
  await storage.save({ n: 2 });
  assert.equal(state.puts, 1);
});
