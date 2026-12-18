// Herz (web/src/hearts.js). Entwurf von Qwen3-Coder (lokal), von Claude korrigiert.
// Aufruf: node --test test/hearts.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHearts } from '../web/src/hearts.js';

const s = 10_000_000; // Jellyfin-Ticks je Sekunde
const id = (c) => c.repeat(32);
const entry = (Id, Name, Artists, sec) => ({ Id, Name, Artists, RunTimeTicks: sec * s });
const track = (tid, name, artist, sec) => ({ id: tid, name, artists: [{ name: artist }], durationMs: sec * 1000 });

// Jellyfin im Kleinen: Ids mit Herz, alle bekannten Einträge, Uhr zum Vorstellen
function setup(entries, favorites = []) {
  const byId = new Map(entries.map((e) => [e.Id, e]));
  const server = new Set(favorites);
  const calls = [];
  const clock = { t: 0 };
  const listNow = () => {
    const Items = [...server].map((x) => byId.get(x));
    return { Items, TotalRecordCount: Items.length };
  };
  const io = {
    fail: false,
    stale: null, // feste (veraltete) Liste statt der aktuellen
    save: async (x, on) => {
      calls.push([x, on]);
      if (io.fail) throw new Error('Jellyfin meldet Fehler 500.');
      server[on ? 'add' : 'delete'](x);
    },
    load: async () => io.stale ?? listNow(),
  };
  const hearts = createHearts({ save: (...a) => io.save(...a), load: () => io.load(), now: () => clock.t });
  return { hearts, server, calls, clock, io, listNow };
}

const A = id('a');
const B = id('b');
const songAlbum = entry(A, 'Party With The Boys', ['Don Toliver'], 155);
const songSingle = entry(B, 'Party With The Boys', ['Don Toliver'], 155);
const single = track(B, 'Party With The Boys', 'Don Toliver', 155);

test('Herz setzen: sofort grün, bei Jellyfin gespeichert, nach dem Neuladen weiter grün', async () => {
  const { hearts, server } = setup([songAlbum, songSingle]);
  await hearts.reload();
  assert.equal(hearts.isFavorite(single), false);
  const done = hearts.toggle(single);
  assert.equal(hearts.isFavorite(single), true, 'sofort');
  assert.equal((await done).ok, true);
  assert.deepEqual([...server], [B]);
  await hearts.reload();
  assert.equal(hearts.isFavorite(single), true);
});

test('Veraltete Liste nach dem Speichern: Herz bleibt grün (der alte Fehler)', async () => {
  const { hearts, io, listNow, server } = setup([songAlbum, songSingle]);
  await hearts.reload();
  io.stale = listNow(); // Stand von vor dem Speichern
  await hearts.toggle(single);
  assert.deepEqual([...server], [B]);
  await hearts.reload();
  assert.equal(hearts.isFavorite(single), true);
});

test('Anderes Gerät entfernt das Herz später: Jellyfin hat das Wort', async () => {
  const { hearts, server, clock } = setup([songAlbum, songSingle]);
  await hearts.reload();
  await hearts.toggle(single);
  clock.t = 10_000;
  server.delete(B);
  await hearts.reload();
  assert.equal(hearts.isFavorite(single), false);
});

test('Single und Album: Herz auf dem Album zeigt grün, Druck nimmt beide weg, nächster setzt nur die Single', async () => {
  const { hearts, server } = setup([songAlbum, songSingle], [A]);
  await hearts.reload();
  assert.equal(hearts.isFavorite(single), true);
  await hearts.toggle(single);
  assert.equal(hearts.isFavorite(single), false);
  assert.deepEqual([...server], []);
  await hearts.toggle(single);
  assert.equal(hearts.isFavorite(single), true);
  assert.deepEqual([...server], [B]);
});

test('Fehler beim Speichern: Herz geht zurück, Ergebnis meldet den Fehler', async () => {
  const { hearts, io, server } = setup([songAlbum, songSingle]);
  await hearts.reload();
  io.fail = true;
  const result = await hearts.toggle(single);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /500/);
  assert.equal(hearts.isFavorite(single), false);
  assert.deepEqual([...server], []);
});

test('Schnell zweimal gedrückt: Anfragen in Klick-Reihenfolge, am Ende kein Herz', async () => {
  const { hearts, server, calls } = setup([songAlbum, songSingle]);
  await hearts.reload();
  const first = hearts.toggle(single);
  const second = hearts.toggle(single);
  assert.equal(hearts.isFavorite(single), false);
  await Promise.all([first, second]);
  assert.deepEqual(calls, [[B, true], [B, false]]);
  assert.equal(hearts.isFavorite(single), false);
  assert.deepEqual([...server], []);
});

test('Vor dem ersten Laden zählt, was der Titel mitbringt', () => {
  const { hearts } = setup([songAlbum, songSingle]);
  assert.equal(hearts.isFavorite({ ...single, favorite: true }), true);
  assert.equal(hearts.isFavorite(single), false);
});
