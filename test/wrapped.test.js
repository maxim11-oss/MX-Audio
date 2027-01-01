import { cleanRecap } from '../social/recap.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateRange, storyInfo } from '../web/src/wrapped/info.js';
import { plain } from '../web/src/wrapped/type.js';
import { programs, scenesFor } from '../web/src/wrapped/scenes.js';
import { genitive, inDays, yearInfo, yearScenes } from '../web/src/wrapped/year.js';
import { recapDays } from '../web/src/pages/stats/recapDays.js';
import { buildRecap, recapForFriend } from '../web/src/pages/stats/statsMath.js';

const monday = new Date(2026, 11, 14, 9);
const track = (name, plays, id = 'a') => ({ plays, item: { Id: id, Name: name, AlbumArtist: 'Band', Album: 'Album', AlbumId: 'b', AlbumPrimaryImageTag: 't', ProductionYear: 2020, RunTimeTicks: 2e9 } });

test('Zeitraum in Worten, auch über den Monatswechsel', () => {
  assert.equal(dateRange(new Date(2026, 11, 7), new Date(2026, 11, 13)), '7. bis 13. Dezember');
  assert.equal(dateRange(new Date(2026, 10, 30), new Date(2026, 11, 6)), '30. November bis 6. Dezember');
  assert.equal(storyInfo('week', {}, monday, true).dateText, 'KW 50, 7. bis 13. Dezember');
  assert.equal(storyInfo('month', {}, monday).title, 'Dein Dezember');
});

test('Hörzeit als Ziffern und in Worten', () => {
  const at = (seconds) => {
    const { digits, timeText } = storyInfo('week', { seconds }, monday, true);
    return [digits.join(':'), timeText];
  };
  assert.deepEqual(at(1847 * 60), ['30:47', '30 Stunden und 47 Minuten']);
  assert.deepEqual(at(61 * 60), ['1:01', '1 Stunde und 1 Minute']);
  assert.deepEqual(at(120 * 60), ['2:00', '2 Stunden']);
  assert.deepEqual(at(47 * 60), ['47', '47 Minuten']);
});

test('Stunden landen beim richtigen Wochentag (Server zählt ab Sonntag)', () => {
  const info = storyInfo('week', { heat: [{ weekday: 0, hour: 23, seconds: 60 }, { weekday: 1, hour: 23, seconds: 30 }, { weekday: 9, hour: 2, seconds: 999 }] }, monday, true);
  assert.equal(info.week[6][23], 60);
  assert.equal(info.week[0][23], 30);
  assert.equal(info.peak, 23);
  assert.equal(info.listener, 'Nachteule');
  assert.equal(info.hours.reduce((a, b) => a + b, 0), 90);
});

test('Nur Szenen mit Daten', () => {
  const ids = (data) => scenesFor(storyInfo('week', data, monday, true)).map((scene) => scene.id);
  assert.deepEqual(ids({ seconds: 0, plays: 1 }), ['intro', 'summary']);
  const artists = ['A', 'B', 'C'].map((name) => ({ name, plays: 3, seconds: 600 }));
  assert.deepEqual(ids({ seconds: 600, plays: 9, topTracks: [track('Eins', 3), track('Zwei', 2, 'c')], topArtists: artists }), ['intro', 'minutes', 'track', 'artist', 'summary']);
});

test('Namen für die große Schrift', () => {
  assert.equal(plain("I Hope You're Happy (feat. Darius Rucker)"), "I Hope You're Happy");
  assert.equal(plain('Elefanten 🐘🐘🐘'), 'Elefanten');
  assert.equal(plain('🐘'), '🐘');
  assert.equal(plain('One More Night in the City (Extended Edition with a Long Subtitle)'), 'One More Night in the City');
});

test('Hörtage folgen dem Kalender und das Top-Album bleibt auch ohne Bild', () => {
  const data = {
    perDay: [{ date: '2026-12-12', seconds: 3600 }, { date: '2026-12-01', seconds: 1800 }],
    topAlbums: [{ name: 'Album', artist: 'Band', plays: 4, hasImage: false }],
  };
  const week = storyInfo('week', data, monday, true);
  const month = storyInfo('month', data, monday);
  assert.deepEqual(week.days.values, [0, 0, 0, 0, 0, 3600, 0]);
  assert.equal(week.days.peak, 5);
  assert.equal(month.days.offset, 1);
  assert.equal(month.days.values.length, 31);
  assert.equal(month.days.peak, 11);
  for (const info of [week, month]) {
    assert.equal(info.album.image, null);
    assert.deepEqual(scenesFor(info).map((scene) => scene.id), ['intro', 'days', 'album', 'summary']);
  }
});

// Jahresrückblick wie aus buildRecap: zwei Hörserien (3 und 4 Tage), eine davon über den Monatswechsel
function yearOf(extra = {}) {
  const listened = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-04-29', '2026-04-30', '2026-05-01', '2026-05-02'];
  const { months: _months, count, ...days } = recapDays(listened.map((date, i) => ({ date, seconds: 600 + i })), new Date(2026, 11, 21));
  return {
    ...days, activeDays: count, seconds: 40634 * 60, estimated: false, songs: 12, genres: [], month: null,
    weekday: { index: 4, label: 'Freitag', seconds: 605 },
    artists: ['A', 'B'].map((name) => ({ name, plays: 3, time: 600 })), albums: [{ name: 'Album', artist: 'A', plays: 4 }],
    tracks: [{ name: 'Eins', artist: 'A', plays: 3, item: { Id: 'x', AlbumId: 'y' } }], ...extra,
  };
}

test('Jahr: Hörzeit in Tagen und Genitiv', () => {
  assert.deepEqual([0, 1, 60, 1441, 40634].map(inDays), ['0 Minuten', '1 Minute', '1 Stunde', '1 Tag und 1 Minute', '28 Tage, 5 Stunden und 14 Minuten']);
  assert.deepEqual(['Bob', 'Max', 'Hans'].map(genitive), ['Bobs', "Max'", "Hans'"]);
});

test('Jahr: Serie und Rekordtag sitzen in den 365 Tagen an ihrer Stelle', () => {
  const recap = yearOf();
  const { streak, best } = yearInfo(recap);
  assert.equal(streak.length, 4);
  assert.ok(recap.daily.slice(streak.at, streak.at + 4).every(Boolean));
  assert.equal(recap.daily[streak.at - 1], 0);
  assert.equal(recap.daily[streak.at + 4], 0);
  assert.equal(best.index, streak.at + 3);
});

test('Jahr eines Freundes: nirgends „Dein“, auch nicht im Vorlesetext', () => {
  const info = yearInfo(recapForFriend(yearOf()), 'Bob');
  assert.equal(info.title, 'Bobs Jahr in Musik');
  const said = JSON.stringify(info) + yearScenes(info).map((scene) => scene.text(info)).join(' ');
  assert.doesNotMatch(said, /\b([Dd]eine?|[Mm]ein|[Dd]u)\b/);
  assert.equal(yearInfo(yearOf()).posterTitle, 'Mein Jahr in Musik');
});

test('Jahr: Kennung ohne Bild lädt nichts, die Szene zeichnet eine Platte', () => {
  const image = (tag) => yearInfo(yearOf({ tracks: [{ name: 'Eins', plays: 1, item: { Id: 'x', AlbumId: 'y', ...tag } }] })).tracks[0].image;
  assert.equal(image({}), null);
  assert.equal(image({ AlbumPrimaryImageTag: 't' }), 'y');
});

test('Jahr: nur Szenen mit Daten', () => {
  const ids = (recap) => yearScenes(yearInfo(recap)).map((scene) => scene.id);
  assert.deepEqual(ids(yearOf()), ['intro', 'minutes', 'activity', 'track', 'streak', 'album', 'rhythm', 'artist', 'summary']);
  const empty = recapDays([], new Date(2026, 11, 21));
  assert.deepEqual(ids(yearOf({ ...empty, seconds: 0, weekday: null, artists: [], albums: [], tracks: [] })), ['intro', 'summary']);
});

test('Alle Schriftfarben haben mindestens 4,5:1 Kontrast zum Grund des Konturfeldes', () => {
  const light = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const luminance = (hex) => {
    const [r, g, b] = hex.match(/../g).map((part) => light(parseInt(part, 16)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const { id: name, ink, ramp: [paper] } of Object.values(programs).flat()) {
    const [low, high] = [paper, ink].map((hex) => luminance(hex.slice(1))).sort((a, b) => a - b);
    assert.ok((high + 0.05) / (low + 0.05) >= 4.5, name);
  }
});

test('Jahr: Titel eines Albums ohne Cover haben kein Bild (die Karte zeigt den Ersatz)', () => {
  const image = (item) => yearInfo(yearOf({ tracks: [{ name: 'Lied', artist: 'Band', plays: 3, item }] })).tracks[0].image;
  assert.equal(image({ Id: 'a', AlbumId: 'b', AlbumPrimaryImageTag: 't' }), 'b');
  assert.equal(image({ Id: 'a', AlbumId: 'b' }), null);
});

const people = [{ name: 'Rot', seconds: 600 }, { name: 'Blau', seconds: 900 }];
const special = {
  obsession: { name: 'Titel', artist: 'Band', plays: 14, date: '2026-12-03', image: 'f'.repeat(32), people },
  producer: { name: 'Echo', titles: 3, checked: 7, covers: ['c'.repeat(32), 'https://example.org'], people },
  summit: { date: '2026-12-03', seconds: 1500, people },
  server: { seconds: 1500, tracks: 3, artists: 2, people },
  territory: { name: 'Band', plays: 10, total: 10 },
};

test('Die besonderen Szenen gehören zu ihrem Zeitraum, die Übersicht bleibt der Schluss', () => {
  const ids = (info) => scenesFor(info).map((scene) => {
    assert.ok(scene.text(info));
    return scene.id;
  }).filter((id) => Object.hasOwn(special, id) || id === 'summary');
  assert.deepEqual(ids(storyInfo('week', special)), ['obsession', 'summary']);
  assert.deepEqual(ids(storyInfo('month', special)), ['obsession', 'summit', 'summary']);
  assert.deepEqual(ids(yearInfo(yearOf(special))), ['obsession', 'producer', 'summit', 'territory', 'server', 'summary']);
  assert.deepEqual(ids(yearInfo(yearOf())), ['summary']);
  assert.equal(yearInfo(yearOf(special)).territory.percent, '100 %');
});

test('Chat behält nur die beiden persönlichen Szenen und prüft auch deren Unterfelder', () => {
  for (const clean of [recapForFriend, cleanRecap]) {
    const shared = clean(yearOf(special));
    assert.deepEqual(shared.producer, { name: 'Echo', titles: 3, checked: 7, covers: ['c'.repeat(32)] });
    assert.equal(shared.obsession.plays, 14);
    assert.doesNotMatch(JSON.stringify(shared), /people|territory|summit|server|example.org/);
    const guest = yearInfo(shared, 'Gast');
    assert.doesNotMatch(yearScenes(guest).map((scene) => scene.text(guest)).join(' '), /\b(dein\w*|du)\b/i);
    const bad = clean(yearOf({ obsession: { ...special.obsession, date: '2026-02-31' }, producer: { ...special.producer, checked: 2 } }));
    assert.equal(bad.obsession, undefined);
    assert.equal(bad.producer, undefined);
    assert.equal(clean(yearOf({ obsession: { ...special.obsession, image: 'https://example.org' } })).obsession.image, null);
  }
});

test('Letzter Monat und Vorjahr: Rückblick auf den abgeschlossenen Zeitraum', () => {
  const newYear = new Date(2027, 0, 1, 9);
  const december = storyInfo('month', {}, newYear, true);
  assert.equal(december.title, 'Dein Dezember');
  assert.equal(december.dateText, 'Dezember 2026');
  assert.equal(storyInfo('month', {}, newYear).dateText, 'Januar 2027');

  const year = buildRecap(
    { plays: 2, seconds: 120, tracks: 1, perDay: [{ date: '2026-01-01', seconds: 60 }, { date: '2026-12-31', seconds: 60 }], topTracks: [], topArtists: [], topAlbums: [] },
    null,
    new Date(2026, 11, 31, 12),
  );
  assert.equal(year.activeDays, 2);
  assert.equal(year.period, '1. Jan. 2026 – 31. Dez. 2026');
});
