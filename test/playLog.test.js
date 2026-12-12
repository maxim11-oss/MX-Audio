// Aufruf: node --test test/playLog.test.js
// Wiedergabe-Protokoll (server/playLog.js): Unter Windows gibt es keine Konsole, die Datei ist der einzige Weg
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPlayLog } from '../server/playLog.js';

test('schreibt Zeilen mit Zeitstempel und wechselt bei voller Datei', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playlog-'));
  try {
    const log = createPlayLog(dir, { max: 200, echo: null });
    log.write('[Wiedergabe] eins');
    const first = fs.readFileSync(log.file, 'utf8');
    assert.match(first, /^\d{4}-\d\d-\d\dT[\d:.]+Z \[Wiedergabe\] eins\n$/);
    for (let i = 0; i < 6; i++) log.write(`[Wiedergabe] Zeile ${i} ${'x'.repeat(20)}`);
    assert.ok(fs.statSync(log.file).size <= 200);
    assert.ok(fs.existsSync(`${log.file}.1`));
    assert.match(fs.readFileSync(log.file, 'utf8'), /Zeile 5/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ohne Schreibrecht geht es still weiter', () => {
  const log = createPlayLog(path.join(os.tmpdir(), 'gibt-es-nicht', 'tief'), { echo: null });
  assert.doesNotThrow(() => log.write('[Wiedergabe] x'));
});
