// Aufruf: node --test test/format.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, serverTime } from '../web/src/format.js';

test('serverTime: ohne Zone gilt die Ortszeit, mit Zone die Zone', () => {
  assert.equal(serverTime('2026-11-30 20:05:12.0475856').getTime(), new Date(2026, 10, 30, 20, 5, 12, 47).getTime());
  assert.equal(serverTime('2026-07-01 20:05:12').getTime(), new Date(2026, 6, 1, 20, 5, 12).getTime());
  assert.equal(serverTime('2026-11-30T20:05:12Z').getTime(), Date.UTC(2026, 10, 30, 20, 5, 12));
  assert.ok(Number.isNaN(serverTime('').getTime()));
});

// Prüfliste 0.9.70: Profil „Zuletzt gehört“ stand in der Zukunft („in 59 Minuten“)
test('Zuletzt gehört: ein Eintrag von vor 5 Minuten heißt „vor 5 Minuten“, nie „in …“', () => {
  const pad = (n) => String(n).padStart(2, '0');
  for (const minutes of [5, 59, 90, 60 * 26]) {
    const d = new Date(Date.now() - minutes * 60000);
    // So steht es in Playback Reporting: Ortszeit ohne Zone, sieben Nachkommastellen
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.1234567`;
    const text = ago(serverTime(stamp));
    assert.match(text, /^vor |^gestern$/, `${minutes} Minuten: ${text}`);
  }
  assert.equal(ago(serverTime(new Date(Date.now() - 5 * 60000 - 1000).toISOString())), 'vor 5 Minuten');
});
