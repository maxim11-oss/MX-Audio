import test from 'node:test';
import assert from 'node:assert/strict';
import { dateRange, storyInfo } from '../web/src/wrapped/info.js';
import { plain } from '../web/src/wrapped/type.js';
import { scenesFor } from '../web/src/wrapped/scenes.js';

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
  assert.deepEqual(ids({ seconds: 0, plays: 1 }), ['auftakt', 'uebersicht']);
  const artists = ['A', 'B', 'C'].map((name) => ({ name, plays: 3, seconds: 600 }));
  assert.deepEqual(ids({ seconds: 600, plays: 9, topTracks: [track('Eins', 3), track('Zwei', 2, 'c')], topArtists: artists }), ['auftakt', 'minuten', 'song', 'kuenstler', 'lineup', 'uebersicht']);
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
    assert.deepEqual(scenesFor(info).map((scene) => scene.id), ['auftakt', 'tage', 'album', 'uebersicht']);
  }
});
