import test from 'node:test';
import assert from 'node:assert/strict';
import { createStats, secondsNeeded, STRICT_SINCE } from '../social/stats.js';

test('nötige Sekunden: 90 %, beim Überblenden etwas Luft, nie unter 20', () => {
  assert.equal(secondsNeeded(200), 180);
  assert.equal(secondsNeeded(300), 270);
  // Kurzer Titel mit 12 Sekunden Überblenden: Ende wird bei 88 s gemeldet, 90 % wären 90 s
  assert.equal(secondsNeeded(100), 85);
  assert.equal(secondsNeeded(25), 20);
});

// Die Abfragen laufen gegen echtes SQLite mit der Tabelle des Plugins „Playback Reporting“
const sqlite = await import('node:sqlite').catch(() => null);
test('ab dem Stichtag zählt nur, was zu 90 % lief', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('CREATE TABLE PlaybackActivity (DateCreated TEXT, UserId TEXT, ItemId TEXT, ItemType TEXT, PlayDuration INTEGER)');
  const user = 'a'.repeat(32);
  const [long, short, unknown, gone] = ['b', 'c', 'd', 'e'].map((c) => c.repeat(32));
  const before = '2026-12-02 18:00:00';
  const after = STRICT_SINCE.replace('00:00:00', '12:00:00');
  const insert = db.prepare('INSERT INTO PlaybackActivity VALUES (?, ?, ?, ?, ?)');
  for (const [at, item, seconds] of [
    [before, long, 30], // alte Regel: zählt
    [before, long, 10], // zu kurz, auch früher nicht
    [after, long, 30], // abgebrochen: zählt nicht mehr
    [after, long, 185], // 92 % von 200 s: zählt
    [after, short, 86], // 100-s-Titel, mit Überblenden beendet: zählt
    [after, unknown, 25], // Länge unbekannt: 20 Sekunden reichen
    [after, gone, 25], // aus der Bibliothek gelöscht: ebenso
  ]) {
    insert.run(at, user, item, 'Audio', seconds);
  }
  const library = { [long]: 200, [short]: 100, [unknown]: 0 };
  const stats = createStats(async (path, init) => {
    if (path.startsWith('/user_usage_stats/')) {
      const sql = JSON.parse(init.body).CustomQueryString;
      return { ok: true, status: 200, json: async () => ({ results: db.prepare(sql).all().map(Object.values) }) };
    }
    const ids = new URLSearchParams(path.split('?')[1]).get('ids')?.split(',') || [];
    const Items = ids.filter((id) => id in library).map((id) => ({ Id: id, Name: id, RunTimeTicks: library[id] * 1e7 || undefined }));
    return { ok: true, status: 200, json: async () => ({ Items }) };
  });

  const data = await stats.own(user, 'all');
  assert.equal(data.plays, 5);
  const recent = await stats.recent(user);
  assert.equal(recent.length, 4, 'gelöschter Titel fehlt im Verlauf, sonst dieselben Einträge');
});

// PlayDuration läuft bei Pause weiter (echte Einträge bis 19 Stunden). Gezählt wird höchstens die Titellänge,
// ohne bekannte Länge höchstens 10 Minuten; Künstler und Alben kennen auch selten gehörte Titel (früher LIMIT 600).
test('Hördauer höchstens so lang wie der Titel, Künstler aus allen Titeln', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('CREATE TABLE PlaybackActivity (DateCreated TEXT, UserId TEXT, ItemId TEXT, ItemType TEXT, PlayDuration INTEGER)');
  const user = 'a'.repeat(32);
  const [song, unknown] = ['b', 'c'].map((c) => c.repeat(32));
  const at = STRICT_SINCE.replace('00:00:00', '12:00:00');
  const insert = db.prepare('INSERT INTO PlaybackActivity VALUES (?, ?, ?, ?, ?)');
  insert.run(at, user, song, 'Audio', 150); // ganz gehört
  insert.run(at, user, song, 'Audio', 69842); // über Nacht pausiert: zählt 150 s
  insert.run(at, user, unknown, 'Audio', 5000); // Länge unbekannt: höchstens 600 s
  // 700 weitere Titel je einmal, alle vom selben Künstler
  const many = Array.from({ length: 700 }, (_, i) => `f${String(i).padStart(31, '0')}`);
  for (const id of many) insert.run(at, user, id, 'Audio', 200);
  const library = { [song]: 150, ...Object.fromEntries(many.map((id) => [id, 200])) };
  const artist = { Id: '9'.repeat(32), Name: 'Viele' };
  const stats = createStats(async (path, init) => {
    if (path.startsWith('/user_usage_stats/')) {
      const sql = JSON.parse(init.body).CustomQueryString;
      return { ok: true, status: 200, json: async () => ({ results: db.prepare(sql).all().map(Object.values) }) };
    }
    const ids = new URLSearchParams(path.split('?')[1]).get('ids')?.split(',') || [];
    const Items = ids.filter((id) => id in library).map((id) => ({ Id: id, Name: id, RunTimeTicks: library[id] * 1e7, ...(id.startsWith('f') ? { ArtistItems: [artist] } : {}) }));
    return { ok: true, status: 200, json: async () => ({ Items }) };
  });

  const data = await stats.own(user, 'all');
  assert.equal(data.plays, 703);
  assert.equal(data.seconds, 150 + 150 + 600 + 700 * 200);
  assert.equal(data.topArtists.find((a) => a.name === 'Viele')?.plays, 700, 'alle 700 Titel, nicht nur die ersten 600');
});

// Spalte „Wiedergaben“ auf Album- und Playlistseiten: mit everyone alle Konten zusammen (wie die weltweiten Zahlen bei
// Spotify), ohne die, die sich aus dem Vergleich herausgenommen haben; das eigene Konto zählt immer
test('Wiedergaben je Titel: eigene oder vom ganzen Server', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('CREATE TABLE PlaybackActivity (DateCreated TEXT, UserId TEXT, ItemId TEXT, ItemType TEXT, PlayDuration INTEGER)');
  const [me, friend, shy] = ['a', '1', '2'].map((c) => c.repeat(32));
  const song = 'b'.repeat(32);
  const at = STRICT_SINCE.replace('00:00:00', '12:00:00');
  const insert = db.prepare('INSERT INTO PlaybackActivity VALUES (?, ?, ?, ?, ?)');
  for (const [user, times] of [[me, 2], [friend, 3], [shy, 4]]) for (let i = 0; i < times; i++) insert.run(at, user, song, 'Audio', 200);
  insert.run(at, friend, song, 'Audio', 30); // abgebrochen: zählt auch hier nicht
  const stats = createStats(async (path, init) => {
    if (path.startsWith('/user_usage_stats/')) {
      const sql = JSON.parse(init.body).CustomQueryString;
      return { ok: true, status: 200, json: async () => ({ results: db.prepare(sql).all().map(Object.values) }) };
    }
    return { ok: true, status: 200, json: async () => ({ Items: [{ Id: song, Name: 'Song', RunTimeTicks: 200 * 1e7 }] }) };
  });

  assert.deepEqual(await stats.plays(me, [song]), { [song]: 2 });
  assert.deepEqual(await stats.plays(me, [song], { everyone: true }), { [song]: 9 });
  assert.deepEqual(await stats.plays(me, [song], { everyone: true, skip: new Set([shy]) }), { [song]: 5 });
  // Wer sich selbst herausgenommen hat, sieht trotzdem seine eigenen Wiedergaben mitgezählt
  assert.deepEqual(await stats.plays(shy, [song], { everyone: true, skip: new Set([shy]) }), { [song]: 9 });
});
