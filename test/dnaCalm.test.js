// Aufruf: node --test test/dnaCalm.test.js
// SongDNA lädt eine gemerkte, aber veraltete Liste in der Anlaufzeit (calm) nicht neu: Die Oberfläche feuert beim Start
// ~25 Anfragen. Mit der alten Liste antwortet es solange; ohne Liste lädt es wie immer. Schwere Abfragen laufen über
// die gemeinsame Schlange (heavy.js), nie zwei zugleich.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDna } from '../server/dna.js';
import { createHeavy } from '../server/heavy.js';

// Geprüft werden Zeitgeber mit unref (sie halten das Programm nicht am Leben). Node 22 (GitHub Actions) bricht einen
// Test, der nur auf so einen wartet, sonst ab; dieser hier hält den Lauf solange offen.
const alive = setInterval(() => {}, 1000);
after(() => clearInterval(alive));

const credits = { enrich: (item) => item, findRelease: async () => null, musicbrainz: async () => null };
const items = [
  { Id: 't1', Type: 'Audio', Name: 'Love Me', Artists: ['Lil Wayne', 'Drake'], AlbumId: 'al1', Album: 'A', ProductionYear: 2013, ArtistItems: [{ Name: 'Lil Wayne', Id: 'a1' }] },
  { Id: 't2', Type: 'Audio', Name: 'Zwei', Artists: ['Drake'], AlbumId: 'al1', Album: 'A', ProductionYear: 2013 },
];
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dna-'));
function counting() {
  const calls = { list: 0 };
  const library = (pathname, params) => {
    if (params.ids) return Promise.resolve({ Items: items.filter((x) => x.Id === params.ids) });
    calls.list++;
    return Promise.resolve({ Items: items, TotalRecordCount: items.length });
  };
  return { calls, library };
}

test('Veraltete Liste von der Platte: in der Anlaufzeit kein Neuladen, danach im Hintergrund', async () => {
  const where = dir();
  const first = counting();
  const a = createDna(where, credits);
  await a.person('drake', first.library);
  await a.flush();
  assert.equal(first.calls.list, 1);

  // Neustart in der Anlaufzeit: Die Seite kommt aus der Platte, Jellyfin wird nicht nach der Liste gefragt
  const second = counting();
  const calm = createDna(where, credits, { indexAge: -1, calm: 60 * 60 * 1000 });
  const view = await calm.person('drake', second.library);
  assert.ok(view.songs.length >= 2);
  assert.equal(second.calls.list, 0);

  // Ohne Anlaufzeit läuft das Neuladen wie bisher
  const third = counting();
  const normal = createDna(where, credits, { indexAge: -1, calm: 0 });
  await normal.person('drake', third.library);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(third.calls.list, 1);
});

test('Ohne gemerkte Liste lädt SongDNA auch in der Anlaufzeit', async () => {
  const lib = counting();
  const dna = createDna(dir(), credits, { calm: 60 * 60 * 1000 });
  const view = await dna.person('drake', lib.library);
  assert.ok(view.songs.length >= 2);
  assert.equal(lib.calls.list, 1);
});

test('Schwere Abfragen laufen nacheinander, auch wenn eine hängt (nur begrenzt)', async () => {
  const heavy = createHeavy(50);
  let running = 0;
  let most = 0;
  const job = (ms) => async () => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, ms));
    running--;
    return ms;
  };
  assert.deepEqual(await Promise.all([heavy(job(20)), heavy(job(10)), heavy(job(5))]), [20, 10, 5]);
  assert.equal(most, 1);
  // Ein Fehler hält die Schlange nicht auf
  await assert.rejects(heavy(() => Promise.reject(new Error('kaputt'))));
  assert.equal(await heavy(async () => 'weiter'), 'weiter');
  // Eine Arbeit, die nie fertig wird, blockiert die nächste nur 50 ms
  heavy(() => new Promise(() => {}));
  const started = Date.now();
  assert.equal(await heavy(async () => 'dran'), 'dran');
  assert.ok(Date.now() - started < 1000);
});
