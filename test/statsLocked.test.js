import test from 'node:test';
import assert from 'node:assert/strict';
import { createStats } from '../social/stats.js';

// „Playback Reporting“ antwortet mit 500 „database is locked“, sobald zwei Abfragen gleichzeitig laufen (10.12.:
// Wiedergaben und Statistik in der App leer). Der Dienst schickt darum nie zwei auf einmal und überbrückt kurze Sperren.
const sqlite = await import('node:sqlite').catch(() => null);
test('Abfragen laufen nacheinander und überstehen „database is locked“', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('CREATE TABLE PlaybackActivity (DateCreated TEXT, UserId TEXT, ItemId TEXT, ItemType TEXT, PlayDuration INTEGER)');
  const user = 'a'.repeat(32);
  const song = 'b'.repeat(32);
  for (let i = 0; i < 3; i++) db.prepare('INSERT INTO PlaybackActivity VALUES (?, ?, ?, ?, ?)').run('2026-12-09 12:00:00', user, song, 'Audio', 200);

  let running = 0;
  let most = 0;
  let calls = 0;
  const stats = createStats(async (path, init) => {
    if (path.startsWith('/user_usage_stats/')) {
      calls++;
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      // jede dritte Anfrage: gesperrt, wie das Plugin es meldet
      if (calls % 3 === 0) return { ok: false, status: 500, json: async () => ({}) };
      const sql = JSON.parse(init.body).CustomQueryString;
      return { ok: true, status: 200, json: async () => ({ results: db.prepare(sql).all().map(Object.values) }) };
    }
    const ids = new URLSearchParams(path.split('?')[1]).get('ids')?.split(',') || [];
    return { ok: true, status: 200, json: async () => ({ Items: ids.map((id) => ({ Id: id, Name: id, RunTimeTicks: 200 * 1e7 })) }) };
  });

  const data = await stats.own(user, 'all');
  assert.equal(data.plays, 3);
  assert.equal(most, 1, 'nie zwei Abfragen gleichzeitig');
  assert.ok(calls > 5, 'gesperrte Abfragen wurden wiederholt');
});

test('dauerhaft gesperrt: Fehler kommt an, die Schlange läuft danach weiter', async () => {
  let locked = true;
  const stats = createStats(async (path) => {
    if (path.startsWith('/user_usage_stats/')) {
      if (locked) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ results: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ Items: [] }) };
  });
  await assert.rejects(stats.own('a'.repeat(32), 'all'), /Fehler 500/);
  locked = false;
  const data = await stats.own('a'.repeat(32), 'week');
  assert.equal(data.plays, 0);
});
