import test from 'node:test';
import assert from 'node:assert/strict';
import { isoWeek, mondayOf, monthSpan, rangeSpan, weekSpan } from '../server/week.js';
import { createStats } from '../social/stats.js';

// Die Abfragen selbst laufen gegen SQLite wie Jellyfins Playback Reporting.
const sqlite = await import('node:sqlite').catch(() => null);
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const span = (...args) => {
  const { start, end } = weekSpan(...args);
  return [day(start), day(end)];
};

test('Montag der Woche: Montag, Dienstag und Sonntag', () => {
  for (const at of ['2026-11-30T00:00:00', '2026-12-01T21:00:00', '2026-12-06T23:59:59']) assert.equal(day(mondayOf(at)), '2026-11-30');
  assert.equal(day(mondayOf('2026-12-07T00:00:00')), '2026-12-07');
});

test('Woche und 2 Wochen, auch davor und über Jahreswechsel und Zeitumstellung', () => {
  const now = new Date('2026-12-01T21:00:00');
  assert.deepEqual(span('7', now), ['2026-11-30', '2026-12-07']);
  assert.deepEqual(span('7', now, true), ['2026-11-23', '2026-11-30']);
  assert.deepEqual(span('14', now), ['2026-11-23', '2026-12-07']);
  assert.deepEqual(span('14', now, true), ['2026-11-09', '2026-11-23']);
  assert.deepEqual(span(7, new Date('2027-01-01T12:00:00')), ['2026-12-28', '2027-01-04']);
  assert.deepEqual(isoWeek(new Date('2027-01-01T12:00:00')), { week: 53, year: 2026 });
  assert.deepEqual(span(7, new Date('2026-10-25T12:00:00')), ['2026-10-19', '2026-10-26']);
  assert.equal(weekSpan('30', now), null);
  assert.equal(weekSpan('all', now), null);
});

test('Letzte volle Woche zählt ihren Montag und Sonntag, aber keinen Titel aus der laufenden Woche', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const db = new sqlite.DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE PlaybackActivity (DateCreated TEXT, UserId TEXT, ItemId TEXT, ItemType TEXT, PlayDuration INTEGER)');
    const user = 'a'.repeat(32);
    const song = 'b'.repeat(32);
    const insert = db.prepare('INSERT INTO PlaybackActivity VALUES (?, ?, ?, ?, ?)');
    for (const [at, seconds] of [
      ['2026-12-27 23:59:59', 120], ['2026-12-28 00:00:00', 150],
      ['2027-01-03 23:59:59', 180], ['2027-01-04 00:00:00', 200],
    ]) insert.run(at, user, song, 'Audio', seconds);
    const stats = createStats(async (_path, init) => {
      const results = init?.body ? db.prepare(JSON.parse(init.body).CustomQueryString.replaceAll("'now', 'localtime'", "'2027-01-04 00:10:00'")).all().map(Object.values) : [];
      return { ok: true, status: 200, json: async () => ({ results, Items: [{ Id: song, Name: 'Song', RunTimeTicks: 2100000000 }] }) };
    });
    const previous = await stats.own(user, 'lastWeek');
    assert.equal(previous.range, 'lastWeek');
    assert.equal(previous.seconds, 330);
    assert.deepEqual(previous.perDay.map(({ date }) => date), ['2026-12-28', '2027-01-03']);
    assert.equal(previous.topTracks[0].plays, 2);
  } finally {
    db.close();
  }
});

test('SQL der Statistik beginnt am Montag', { skip: !sqlite && 'kein node:sqlite' }, async () => {
  const asked = [];
  const stats = createStats(async (path, init) => {
    if (init?.body) asked.push(JSON.parse(init.body).CustomQueryString);
    return { ok: true, status: 200, json: async () => ({ results: [], Items: [] }) };
  });
  // Die erste Abfrage holt die Titel für die 90-%-Regel; gemeint ist die mit dem Zeitraum
  const ranged = () => asked.find((sql) => sql.includes("datetime('now'"));
  await stats.own('a'.repeat(32), '7');
  const week = ranged();
  asked.length = 0;
  await stats.own('a'.repeat(32), '14');
  const two = ranged();
  const db = new sqlite.DatabaseSync(':memory:');
  const startOf = (sql, now) => {
    const expr = /DateCreated >= (datetime\(.*?\))$/.exec(sql.trim())[1].replace("'now', 'localtime'", `'${now}'`);
    return db.prepare(`SELECT ${expr} AS at`).get().at;
  };
  for (const now of ['2026-11-30 00:00:01', '2026-12-01 21:00:00', '2026-12-06 23:59:59']) {
    assert.equal(startOf(week, now), '2026-11-30 00:00:00');
    assert.equal(startOf(two, now), '2026-11-23 00:00:00');
  }
  assert.equal(startOf(week, '2026-12-07 00:00:00'), '2026-12-07 00:00:00');

  // Kalendermonat (Monatsbilder): immer ab dem Ersten 0 Uhr, auch am Ersten selbst und über den Jahreswechsel
  asked.length = 0;
  await stats.own('a'.repeat(32), 'month');
  const month = ranged();
  assert.equal(startOf(month, '2026-12-01 00:00:01'), '2026-12-01 00:00:00');
  assert.equal(startOf(month, '2026-12-31 23:59:59'), '2026-12-01 00:00:00');
  assert.equal(startOf(month, '2027-01-07 12:00:00'), '2027-01-01 00:00:00');
});

test('Kalendermonat: Erster bis Erster des nächsten Monats', () => {
  const month = (at) => {
    const { start, end } = monthSpan(new Date(at));
    return [day(start), day(end)];
  };
  assert.deepEqual(month('2026-12-07T21:00:00'), ['2026-12-01', '2027-01-01']);
  assert.deepEqual(month('2026-12-01T00:00:00'), ['2026-12-01', '2027-01-01']);
  assert.deepEqual(month('2027-02-28T23:59:59'), ['2027-02-01', '2027-03-01']);
});

test('Statistik-Zeiträume: Monat und Jahr sind Kalenderzeiträume, die Woche beginnt am Montag', () => {
  const span = (...args) => {
    const { start, end } = rangeSpan(...args);
    return [day(start), day(end)];
  };
  const now = new Date('2026-12-20T21:00:00');
  assert.deepEqual(span('month', now), ['2026-12-01', '2027-01-01']);
  assert.deepEqual(span('year', now), ['2026-01-01', '2027-01-01']);
  assert.deepEqual(span('month', new Date('2027-01-15T12:00:00'), true), ['2026-12-01', '2027-01-01']);
  assert.deepEqual(span('year', now, true), ['2025-01-01', '2026-01-01']);
  assert.deepEqual(span('7', now), [day(weekSpan('7', now).start), day(weekSpan('7', now).end)]);
  assert.equal(rangeSpan('30', now), null);
  assert.equal(rangeSpan('all', now), null);
});

test('Hörserie über die Zeitumstellung, doppelte Tage, Lücken und ungültige Daten', async () => {
  const { recapDays } = await import('../web/src/pages/stats/recapDays.js');
  const days = ['2026-03-30', '2026-03-29', '2026-03-28', '2026-03-30', '2026-04-01', '2026-02-31'];
  const result = recapDays([...days.map((date) => ({ date, seconds: 60 })), { date: '2026-03-31', seconds: 0 }], new Date(2026, 3, 1));
  assert.deepEqual(result.streak, { length: 3, start: '2026-03-28', end: '2026-03-30' });
  assert.equal(result.count, 4);
  assert.deepEqual(result.weekdays, [120, 0, 60, 0, 0, 60, 60]);
  assert.equal(result.months.get('2026-03'), 240);
  assert.equal(recapDays([]).streak, null);
});

test('365 Striche vom ersten bis zum letzten Tag, keine Werte außerhalb des Rückblicks', async () => {
  const { recapDays, yearRing } = await import('../web/src/pages/stats/recapDays.js');
  const result = recapDays([null, { date: '2024-01-01', seconds: 9999 }, { date: '2024-01-02', seconds: 50 },
    { date: '2024-02-29', seconds: 900 }, { date: '2024-12-31', seconds: 15 }, { date: '2025-01-01', seconds: 9999 }], new Date(2024, 11, 31));
  assert.equal(result.daily.length, 365);
  assert.equal(result.daily[0], 50);
  assert.equal(result.daily.at(-1), 15);
  assert.deepEqual(result.best, { date: '2024-02-29', seconds: 900 });
  const lines = yearRing(result.daily);
  assert.equal(lines.filter((line) => line.active).length, 3);
  assert.ok(lines.every((line) => Number.isFinite(line.x2)));
  assert.equal(lines[0].y2 < lines[1].y2, true);
});
