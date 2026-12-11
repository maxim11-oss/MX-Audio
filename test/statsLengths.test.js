// Aufruf: node --test test/statsLengths.test.js
// Die Längen der gehörten Titel (social/stats.js, lengthsFile) liegen auf der Platte: Nach einem Neustart werden sie
// nicht neu bei Jellyfin geholt. Ohne lengthsFile bleibt alles im Speicher wie bisher (der Vergleichsdienst).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStats } from '../social/stats.js';

const sqlite = await import('node:sqlite').catch(() => null);
const user = 'a'.repeat(32);
const song = 'b'.repeat(32);
const gone = 'c'.repeat(32);

// Ein Titel mit 200 s Länge wurde 60 s gehört: zählt nur, wenn die Länge bekannt ist (nötig wären 100 s; ohne
// bekannte Länge reichen 20 s). Die Zahl verrät also, ob die Länge bekannt war.
function jellyfin({ withLengths = true } = {}) {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('CREATE TABLE PlaybackActivity (DateCreated TEXT, UserId TEXT, ItemId TEXT, ItemType TEXT, PlayDuration INTEGER)');
  const add = db.prepare('INSERT INTO PlaybackActivity VALUES (?, ?, ?, ?, ?)');
  add.run('2026-12-09 12:00:00', user, song, 'Audio', 60);
  add.run('2026-12-09 12:00:00', user, gone, 'Audio', 60);
  const asked = [];
  const request = async (path, init) => {
    if (path.startsWith('/user_usage_stats/')) {
      const sql = JSON.parse(init.body).CustomQueryString;
      return { ok: true, status: 200, json: async () => ({ results: db.prepare(sql).all().map(Object.values) }) };
    }
    const ids = new URLSearchParams(path.split('?')[1]).get('ids')?.split(',') || [];
    asked.push(ids);
    return { ok: true, status: 200, json: async () => ({ Items: ids.filter((id) => id === song).map((id) => ({ Id: id, Name: id, RunTimeTicks: withLengths ? 200 * 1e7 : undefined })) }) };
  };
  return { request, asked };
}
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lengths-')), 'lengths.json');

test('Längen bleiben nach einem Neustart erhalten, ohne neu bei Jellyfin zu fragen', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const file = tmp();
  const first = jellyfin();
  const a = await createStats(first.request, { lengthsFile: file }).own(user, 'all');
  // 60 s von 200 s zählen nicht (nötig: 100 s); der Titel ohne bekannte Länge zählt ab 20 s
  assert.equal(a.plays, 1);
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(saved.lengths, { [song]: 200 });

  // Neustart: Jellyfin liefert keine Längen mehr, die Datei muss reichen
  const second = jellyfin({ withLengths: false });
  const b = await createStats(second.request, { lengthsFile: file }).own(user, 'all');
  assert.equal(b.plays, 1);
  // ohne Datei würde der Titel nach 20 s zählen
  const c = await createStats(second.request).own(user, 'all');
  assert.equal(c.plays, 2);
});

test('Ohne lengthsFile wird nichts geschrieben; ein Titel, den Jellyfin nicht kennt, wird nicht jede Minute neu gefragt', { skip: !sqlite && 'kein node:sqlite' }, async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lengths-'));
  const jf = jellyfin();
  const stats = createStats(jf.request);
  await stats.own(user, 'all');
  assert.deepEqual(fs.readdirSync(dir), []);
  const before = jf.asked.length;
  // Eine Minute später rechnet die Regel neu: nur der Titel in der Auswertung selbst wird gefragt, nicht noch einmal
  // wegen der Länge
  mock.timers.tick(61 * 1000);
  await stats.own(user, '365');
  assert.equal(jf.asked.length - before, 1);
});

test('Kaputte Längen-Datei wird ignoriert und neu aufgebaut', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const file = tmp();
  fs.writeFileSync(file, '{"v":1,"lengths":{"nix":3,"' + song + '":-5}');
  const jf = jellyfin();
  assert.equal((await createStats(jf.request, { lengthsFile: file }).own(user, 'all')).plays, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).lengths, { [song]: 200 });
});
