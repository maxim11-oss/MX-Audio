// Aufruf: node --test test/handyServer.test.js
// Am Handy läuft der Server-Teil (server/) in der Oberfläche, ohne Node. Fasst eine Datei schon beim Laden etwas an,
// das es nur in Node gibt, lädt gar nichts: 0.10.4 zeigte unter Android nur „offline“ (Buffer in mediaHead.js).
// Hier werden alle Dateien, die web/src/native/server.js einbindet, ohne Buffer geladen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = path.join(import.meta.dirname, '..');

test('Handy: Der Server-Teil lädt ohne Buffer', () => {
  const entry = fs.readFileSync(path.join(root, 'web/src/native/server.js'), 'utf8');
  const modules = [...entry.matchAll(/from '\.\.\/\.\.\/\.\.\/(server\/\w+\.js)'/g)].map((m) => pathToFileURL(path.join(root, m[1])).href);
  assert.ok(modules.length >= 10, `nur ${modules.length} Server-Dateien in native/server.js gefunden`);
  // Express (am Handy durch einen Ersatz getauscht) und Nodes fetch brauchen selbst Buffer: vorher laden
  const code = `await import('express'); await fetch('data:,'); delete globalThis.Buffer; for (const url of ${JSON.stringify(modules)}) await import(url);`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, run.stderr.slice(0, 1500));
});
