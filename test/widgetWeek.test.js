// Aufruf: node --test test/widgetWeek.test.js
// Was die Widgets auf dem Startbildschirm von Android bekommen (web/src/widgetWeek.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetWeek } from '../web/src/widgetWeek.js';

const track = (name, plays, extra = {}) => ({ plays, item: { Name: name, AlbumId: 'a1', AlbumPrimaryImageTag: 't', ...extra } });

test('Minuten, Tage von Montag bis Sonntag und der Top-Song', () => {
  const data = {
    seconds: 5400.4,
    perDay: [
      { date: '2026-12-07', plays: 3, seconds: 600 },
      { date: '2026-12-09', plays: 9, seconds: 1800.4 },
      { date: '2026-12-13', plays: 12, seconds: 3000 },
    ],
    topTracks: [track('OKINAWA', 22), track('VOGUE', 9)],
  };
  assert.deepEqual(widgetWeek(data, new Date('2026-12-13T22:00:00')), {
    week: '2026-12-07',
    seconds: 5400,
    days: '600,0,1800,0,0,0,3000',
    song: 'OKINAWA',
    plays: 22,
    coverId: 'a1',
  });
});

test('Montag ohne Wiedergaben: neue, leere Woche', () => {
  const empty = widgetWeek({ seconds: 0, perDay: [], topTracks: [] }, new Date('2026-12-14T08:00:00'));
  assert.deepEqual(empty, { week: '2026-12-14', seconds: 0, days: '0,0,0,0,0,0,0', song: '', plays: 0, coverId: '' });
});

test('Alter Stand aus dem Zwischenspeicher bleibt bei seiner Woche', () => {
  const old = widgetWeek({ seconds: 60, perDay: [{ date: '2026-12-12', plays: 1, seconds: 60 }], topTracks: [track('X', 1)] }, new Date('2026-12-14T08:00:00'));
  assert.equal(old.week, '2026-12-07');
  assert.equal(old.days, '0,0,0,0,0,60,0');
});

test('Album ohne Bild: kein Cover', () => {
  assert.equal(widgetWeek({ perDay: [], topTracks: [track('X', 1, { AlbumPrimaryImageTag: null })] }).coverId, '');
  assert.equal(widgetWeek(null, new Date('2026-12-13T12:00:00')).week, '2026-12-07');
});
