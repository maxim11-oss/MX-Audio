import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRetry, updateErrorText } from '../server/updateRetry.js';

test('Update-Fehler stehen verständlich da', () => {
  const cases = [
    ['net::ERR_INTERNET_DISCONNECTED', 'Keine Verbindung zum Update-Server.'],
    [Object.assign(new Error('getaddrinfo ENOTFOUND git.example'), { code: 'ENOTFOUND' }), 'Keine Verbindung zum Update-Server.'],
    [Object.assign(new Error('HttpError: 401 Unauthorized'), { statusCode: 401 }), 'Der Update-Server lehnt die Anfrage gerade ab.'],
    [new Error('HttpError: 401 \n"method: GET url: https://…"'), 'Der Update-Server lehnt die Anfrage gerade ab.'],
    [Object.assign(new Error('Cannot find channel "latest-linux.yml"'), { code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' }), 'Auf dem Update-Server liegt gerade keine Version bereit.'],
    [new Error('HttpError: 502 Bad Gateway'), 'Der Update-Server hat ein Problem (Fehler 502).'],
    [Object.assign(new Error('sha512 checksum mismatch, expected a, got b'), { code: 'ERR_CHECKSUM_MISMATCH' }), 'Der Download kam beschädigt an.'],
    [Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }), 'Auf dem Laufwerk ist kein Platz mehr.'],
    [Object.assign(new Error('EACCES: permission denied, rename'), { code: 'EACCES' }), 'Die App darf ihre Programmdatei nicht ersetzen.'],
    [new Error('net::ERR_CERT_DATE_INVALID'), 'Die Verbindung zum Update-Server ist nicht sicher.'],
  ];
  for (const [err, text] of cases) assert.equal(updateErrorText(err), text, String(err?.message || err));
  assert.equal(updateErrorText(new Error('Etwas anderes\n    at x.js')), 'Etwas anderes');
  assert.equal(updateErrorText(null), 'Unbekannter Fehler');
});

test('nach einem Fehler folgen Versuche nach 5, 15 und 60 Minuten, ein Erfolg setzt zurück', () => {
  const timers = [];
  let runs = 0;
  const retry = createRetry(() => runs++, { setTimer: (run, ms) => timers.push({ run, ms }) && timers.at(-1), clearTimer: (timer) => timer && (timer.cleared = true) });
  const minutes = () => timers.map(({ ms }) => ms / 60000);
  retry.failed();
  retry.failed(); // derselbe Fehler, doppelt gemeldet
  assert.deepEqual(minutes(), [5]);
  for (let i = 0; i < 3; i++) {
    timers.at(-1).run();
    retry.failed();
    retry.failed();
  }
  assert.deepEqual(minutes(), [5, 15, 60], 'kein vierter kurzer Versuch');
  assert.equal(runs, 3);
  retry.succeeded();
  retry.failed();
  assert.deepEqual(minutes(), [5, 15, 60, 5]);
  retry.succeeded();
  assert.equal(timers.at(-1).cleared, true, 'ein Erfolg sagt den wartenden Versuch ab');
});
