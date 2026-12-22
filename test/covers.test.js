// Aufruf: node --test test/covers.test.js
// Öffentliche Cover (server/covers.js): Ein Fehler unterwegs gilt nur kurz, ein fremdes Cover nie.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCovers } from '../server/covers.js';

const TRACK = { artist: 'Artist', album: 'Album', title: '' };
const URL_600 = 'https://is1-ssl.mzstatic.com/image/thumb/x/600x600bb.jpg';
const hit = (artistName, collectionName) => ({ artistName, collectionName, artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/x/100x100bb.jpg' });

// answer(n) beantwortet die n-te Anfrage an Apple (ab 1)
async function withApple(answer, run) {
  const original = globalThis.fetch;
  const state = { calls: 0, clock: 1000 };
  globalThis.fetch = async () => answer(++state.calls);
  try {
    await run(createCovers(async () => null, { now: () => state.clock }), state);
  } finally {
    globalThis.fetch = original;
  }
}

test('Fehler bei Apple: eine Minute Ruhe, dann wird neu gesucht', async () => {
  for (const fail of [() => new Response('', { status: 429 }), () => Promise.reject(new TypeError('Netz weg'))]) {
    await withApple(
      (n) => (n === 1 ? fail() : Response.json({ results: [hit('Artist', 'Album')] })),
      async (covers, state) => {
        assert.equal(await covers.find(TRACK), null);
        state.clock += 59_000;
        assert.equal(await covers.find(TRACK), null);
        assert.equal(state.calls, 1);
        state.clock += 2_000;
        assert.equal(await covers.find(TRACK), URL_600);
        assert.equal(state.calls, 2);
      }
    );
  }
});

test('Wirklich nichts gefunden: wird nicht noch einmal gesucht', async () => {
  await withApple(
    () => Response.json({ results: [] }),
    async (covers, state) => {
      assert.equal(await covers.find(TRACK), null);
      state.clock += 5 * 3600_000;
      assert.equal(await covers.find(TRACK), null);
      assert.equal(state.calls, 1);
    }
  );
});

test('Gleichzeitige Fragen nach demselben Album: eine Anfrage', async () => {
  await withApple(
    () => new Promise((resolve) => setTimeout(() => resolve(Response.json({ results: [hit('Artist', 'Album')] })), 20)),
    async (covers, state) => {
      assert.deepEqual(await Promise.all([covers.find(TRACK), covers.find(TRACK)]), [URL_600, URL_600]);
      assert.equal(state.calls, 1);
    }
  );
});

test('Cover eines anderen Künstlers oder Albums zählt nicht, eine Deluxe-Ausgabe schon', async () => {
  const find = async (...results) => {
    let url;
    await withApple(() => Response.json({ results }), async (covers) => (url = await covers.find(TRACK)));
    return url;
  };
  assert.equal(await find(hit('Jemand anders', 'Album')), null);
  assert.equal(await find(hit('Artist', 'Ganz was Neues')), null);
  assert.equal(await find(hit('Artist', 'Album (Deluxe)')), URL_600);
});
