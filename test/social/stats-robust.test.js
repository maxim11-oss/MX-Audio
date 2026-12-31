// Statistik (social/stats.js) bei großen Verläufen, bei Aussetzern von Jellyfin und um den Jahreswechsel.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createStats } from '../../social/stats.js';

const sqlite = await import('node:sqlite').catch(() => null);
const skip = !sqlite && 'kein node:sqlite';
const user = 'a'.repeat(32);
const friend = 'e'.repeat(32);
const id = (n) => `b${String(n).padStart(31, '0')}`;

// Jellyfin mit echtem SQLite. state.down: (pfad, sql) → true lässt diese Anfrage mit 500 scheitern
function jellyfin(rows, titles = 1000) {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('CREATE TABLE PlaybackActivity (DateCreated DATETIME NOT NULL, UserId TEXT, ItemId TEXT, ItemType TEXT, PlayDuration INT, ClientName TEXT)');
  const insert = db.prepare('INSERT INTO PlaybackActivity VALUES (?, ?, ?, ?, ?, ?)');
  const add = ([at, who, item, seconds = 200, client = null]) => insert.run(at, who, item, 'Audio', seconds, client);
  rows.forEach(add);
  const state = { down: () => false, sql: [], open: 0, most: 0 };
  const answer = (body) => ({ ok: true, status: 200, json: async () => body });
  const request = async (path, init) => {
    const sql = init ? JSON.parse(init.body).CustomQueryString : '';
    if (sql) state.sql.push(sql);
    if (state.down(path, sql)) return { ok: false, status: 500, json: async () => ({}) };
    if (sql) return answer({ results: db.prepare(state.now ? sql.replaceAll("'now', 'localtime'", `'${state.now}'`) : sql).all().map(Object.values) });
    if (path === '/Users') return answer([{ Id: user, Name: 'Ich' }, { Id: friend, Name: 'Freund' }]);
    if (path.startsWith('/Sessions')) return answer([]);
    state.open += 1;
    state.most = Math.max(state.most, state.open);
    await new Promise((resolve) => setImmediate(resolve));
    state.open -= 1;
    const ids = new URLSearchParams(path.split('?')[1]).get('ids').split(',');
    return answer({ Items: ids.filter((x) => Number(x.slice(1)) < titles).map((x) => ({ Id: x, Name: state.twin?.(x) || `Titel ${Number(x.slice(1))}`, RunTimeTicks: 200 * 1e7, Artists: ['K'], ArtistItems: [{ Id: 'c'.repeat(32), Name: 'K' }] })) });
  };
  return { db, add, state, stats: createStats(request) };
}
const OLD = '2026-12-09 12:00:00';

test('die Tabelle der nötigen Sekunden bekommt in jeder Abfrage einen Index', { skip }, async () => {
  const jf = jellyfin(Array.from({ length: 300 }, (_, i) => [OLD, i % 2 ? user : friend, id(i % 50)]));
  await jf.stats.own(user, 'all');
  await jf.stats.compare(user, 'all');
  await jf.stats.special(user, 'year');
  await jf.stats.plays(user, [id(1)]);
  await jf.stats.playsBy(user, [id(1)]);
  await jf.stats.recent(user);
  const joined = jf.state.sql.filter((sql) => sql.includes('AS need'));
  assert.ok(joined.length >= 8);
  for (const sql of joined) {
    const plan = jf.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((row) => row.detail).join(' | ');
    assert.match(plan, /USING AUTOMATIC COVERING INDEX \(column1=\?\)/, plan);
  }
});

test('Titel bleiben nach einem 500 von Jellyfin nicht für immer verschwunden', { skip }, async () => {
  const jf = jellyfin([[OLD, user, id(1)], [OLD, friend, id(1)]]);
  // Die Längen sind bekannt, erst das Nachschlagen für den Vergleich scheitert (jf versucht es zweimal)
  await jf.stats.plays(user, [id(1)]);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 11 * 60 * 1000 });
  try {
    jf.state.down = (path) => path.startsWith('/Items');
    await assert.rejects(jf.stats.compare(user, 'all'), /Fehler 500/);
    jf.state.down = () => false;
    const { users, group } = await jf.stats.compare(user, 'all');
    assert.deepEqual(users.map((u) => u.topTrack?.name), ['Titel 1', 'Titel 1']);
    assert.equal(group.top[0].plays, 2);
  } finally {
    mock.timers.reset();
  }
});

test('meldet Jellyfin kurz Fehler, gilt der letzte Stand weiter, danach der neue', { skip }, async () => {
  const jf = jellyfin([[OLD, user, id(1)]]);
  assert.equal((await jf.stats.own(user, 'all')).plays, 1);
  assert.equal((await jf.stats.compare(user, 'all')).users.length, 1);
  jf.add([OLD, user, id(2)]);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * 60 * 1000 });
  try {
    jf.state.down = () => true;
    assert.equal((await jf.stats.own(user, 'all')).plays, 1);
    const asked = jf.state.sql.length;
    assert.equal((await jf.stats.own(user, 'all')).plays, 1);
    assert.equal(jf.state.sql.length, asked, 'nicht bei jeder Anfrage gleich wieder versuchen');
    jf.state.down = () => false;
    mock.timers.tick(11 * 1000);
    assert.equal((await jf.stats.own(user, 'all')).plays, 2);
    // Nach langer Zeit wird kein alter Stand mehr als aktuell ausgegeben
    mock.timers.tick(31 * 60 * 1000);
    jf.state.down = () => true;
    await assert.rejects(jf.stats.own(user, 'all'), /Fehler 500/);
  } finally {
    mock.timers.reset();
  }
});

test('gleiche Anfragen zur gleichen Zeit rechnen einmal, und nie mehr als sechs Portionen zugleich', { skip }, async () => {
  const jf = jellyfin(Array.from({ length: 3000 }, (_, i) => [OLD, user, id(i)]), 5000);
  const all = await Promise.all([jf.stats.own(user, 'all'), jf.stats.own(user, 'all'), jf.stats.own(user, 'all')]);
  assert.deepEqual(all.map((data) => data.tracks), [3000, 3000, 3000]);
  assert.equal(jf.state.sql.length, 5);
  assert.ok(jf.state.most <= 6, `${jf.state.most} Portionen zugleich`);
});

test('um Mitternacht gilt der Stand von gestern nicht mehr (1. Januar)', { skip }, async () => {
  const jf = jellyfin([[OLD, user, id(1)]]);
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 31, 23, 59, 50) });
  try {
    await jf.stats.own(user, 'year');
    await jf.stats.compare(user, 'year');
    await jf.stats.special(user, 'year');
    const asked = () => jf.state.sql.filter((sql) => sql.includes("'start of year'")).length;
    const before = asked();
    mock.timers.tick(5000);
    await jf.stats.own(user, 'year');
    await jf.stats.compare(user, 'year');
    await jf.stats.special(user, 'year');
    assert.equal(asked(), before, 'noch 2026: gemerkt');
    mock.timers.tick(6000);
    await jf.stats.own(user, 'year');
    await jf.stats.compare(user, 'year');
    await jf.stats.special(user, 'year');
    assert.equal(asked(), before * 2, '2027: neu gerechnet');
  } finally {
    mock.timers.reset();
  }
});

test('letztes Jahr und letzter Monat: volle Kalenderzeiträume, an jedem Tag lückenlos vor dem laufenden', { skip }, async () => {
  // Die Abfragen rechnen mit der Uhr der Datenbank. Hier wird 'now' durch feste Tage ersetzt.
  const jf = jellyfin([[OLD, user, id(1)]]);
  const wheres = {};
  for (const range of ['year', 'month', 'lastYear', 'lastMonth']) {
    await jf.stats.own(user, range);
    wheres[range] = /AND DateCreated >= datetime.*?(?= GROUP BY)/.exec(jf.state.sql.at(-1))[0];
  }
  const inRange = (range, now, at) => {
    const sql = wheres[range].replaceAll("'now', 'localtime'", `'${now}'`);
    return jf.db.prepare(`SELECT 1 AS hit FROM (SELECT '${at}' AS DateCreated) WHERE 1 = 1 ${sql}`).all().length === 1;
  };
  const nye = '2026-12-31 23:59:59.9999999';
  const newYear = '2027-01-01 00:00:00.0000000';
  assert.equal(inRange('year', '2026-12-31 23:59:59', nye), true);
  assert.equal(inRange('year', '2027-01-01 00:00:01', nye), false);
  assert.equal(inRange('lastYear', '2027-01-01 00:00:01', nye), true);
  assert.equal(inRange('lastYear', '2027-01-01 00:00:01', '2026-01-01 00:00:00.0000000'), true);
  assert.equal(inRange('lastYear', '2027-01-01 00:00:01', '2025-12-31 23:59:59.9999999'), false);
  assert.equal(inRange('lastYear', '2027-01-01 00:00:01', newYear), false);
  assert.equal(inRange('year', '2027-01-01 00:00:01', newYear), true);
  assert.equal(inRange('lastMonth', '2027-01-31 12:00:00', nye), true);
  assert.equal(inRange('lastMonth', '2027-01-31 12:00:00', newYear), false);
  assert.equal(inRange('lastMonth', '2027-03-31 12:00:00', '2027-02-28 23:59:59.0000000'), true);
  assert.equal(inRange('lastMonth', '2027-03-31 12:00:00', '2027-01-31 23:59:59.0000000'), false);
});

test('nach einer abgerissenen SQL-Verbindung wird die Statistik erneut abgefragt', async () => {
  let calls = 0;
  const stats = createStats(async () => {
    if (++calls === 1) throw new TypeError('Verbindung abgerissen');
    return { ok: true, status: 200, json: async () => ({ results: [] }) };
  });
  assert.equal((await stats.own(user, 'all')).plays, 0);
  assert.ok(calls > 1);
});

test('der 30-Tage-Vergleich verwendet bei einem Aussetzer den letzten guten Stand', { skip }, async (t) => {
  const day = new Date(Date.now() - 86400_000).toISOString().slice(0, 10) + ' 12:00:00';
  const jf = jellyfin([[day, user, id(1)], [day, friend, id(1)]]);
  t.after(() => jf.db.close());
  const noon = new Date().setHours(12, 0, 0, 0);
  t.mock.timers.enable({ apis: ['Date'], now: noon });
  const before = await jf.stats.compare(user, '30');
  assert.equal(before.group.plays, 2);
  t.mock.timers.tick(61_000);
  jf.state.down = (path) => path === '/Users';
  assert.deepEqual(await jf.stats.compare(user, '30'), before);
});

test('Tagesrekorde ohne Importe, mit NULL-Client und mehreren Fassungen, ohne gelöschten Sieger', { skip }, async (t) => {
  const jf = jellyfin([]);
  t.after(() => jf.db.close());
  jf.state.now = '2027-01-02 12:00:00';
  jf.state.twin = (x) => x === id(2) ? 'Titel 1' : null;
  const day = '2026-12-10 10:00:00';
  for (const n of [1, 2, 1]) jf.add([OLD, user, id(n)]);
  jf.add([OLD, friend, id(1)]);
  jf.add([OLD, user, id(2), 99]);
  for (let i = 0; i < 4; i++) jf.add([day, user, id(1001)]);
  for (let i = 0; i < 7; i++) jf.add([day, user, id(3), 200, i % 2 ? 'Last.fm Import' : 'Nachtrag Import']);
  jf.add([day, friend, id(3), 200, 'Nachtrag Import']);
  const result = await jf.stats.special(user, 'lastYear');
  assert.equal(result.obsession.plays, 3);
  assert.equal(result.obsession.name, 'Titel 1');
  assert.equal(result.summit.date, '2026-12-09');
  assert.equal(result.summit.seconds, 800);
  assert.equal(result.server.seconds, 3200);
  assert.equal(result.server.tracks, 2);
  assert.equal(result.server.artists, 1);
  assert.equal(result.territory.plays, 10);
  assert.equal(result.territory.total, 12);
  const hidden = await jf.stats.special(user, 'lastYear', new Set([user, friend]));
  assert.deepEqual(hidden.obsession, result.obsession);
  assert.equal(hidden.territory, undefined);
  assert.equal(hidden.server, undefined);
  assert.equal(hidden.summit, undefined);
  const other = await jf.stats.special(friend, 'lastYear', new Set([friend]));
  assert.equal(other.obsession, null);
  assert.equal(other.territory, undefined);
  assert.deepEqual(other.summit, result.summit);
  assert.equal((await jf.stats.special(user, 'lastMonth')).summit.seconds, 800);
  assert.equal((await jf.stats.special(user, 'lastWeek')).obsession, null);
});

test('Zwei Wiederholungen, neun Wiedergaben und getrennte Hörtage reichen nicht', { skip }, async (t) => {
  const jf = jellyfin([[OLD, friend, id(3)]]);
  t.after(() => jf.db.close());
  jf.state.now = OLD;
  for (let i = 0; i < 9; i++) jf.add(['2026-12-08 10:00:00', user, id(i % 5)]);
  const result = await jf.stats.special(user, 'year');
  assert.equal(result.obsession, null);
  assert.equal(result.summit, undefined);
  assert.equal(result.territory, undefined);
  assert.equal(result.server.people.length, 2);
});
