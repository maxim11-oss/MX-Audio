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
import { build } from 'vite';
import web from '../web/vite.config.js';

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

// Der echte Server-Teil des Handys, gepackt wie in der App, zweimal gestartet: gleicher Speicher, neuer Prozess
test('Handy: Nach dem Neustart kommt die Titelliste aus dem Speicher, Jellyfin wird nicht nach der ganzen gefragt', async (t) => {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    resolve: web.resolve,
    define: web.define,
    build: { write: false, minify: false, target: 'esnext', lib: { entry: path.join(root, 'web/src/native/server.js'), formats: ['es'], fileName: 'server' }, rolldownOptions: { output: { codeSplitting: false } } },
  });
  const url = `data:text/javascript;base64,${Buffer.from([result].flat()[0].output[0].code).toString('base64')}`;
  const session = { server: 'http://jf', jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' };
  const memory = new Map([['musikapp.file:/data/musikapp.json', JSON.stringify(session)]]);
  const box = new Map();
  const asked = [];
  const real = { fetch: globalThis.fetch };
  Object.assign(globalThis, {
    window: { screen: { width: 400, height: 800 } },
    localStorage: { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: (key) => memory.delete(key) },
    caches: { open: async () => ({ match: async (key) => box.get(key)?.clone(), put: async (key, res) => box.set(key, res) }), delete: async () => box.clear() },
    fetch: async (address) => {
      if (String(address).includes('includeItemTypes=Audio')) asked.push(String(address));
      return Response.json({ Items: [{ Id: 'b'.repeat(32), Name: 'Titel', Artists: ['K'], Type: 'Audio' }], TotalRecordCount: 1 });
    },
  });
  t.after(() => {
    globalThis.fetch = real.fetch;
    for (const name of ['window', 'localStorage', 'caches']) delete globalThis[name];
  });
  const start = async (turn) => (await import(`${url}#${turn}`)).handle;

  const first = await start(1);
  assert.equal((await first('GET', '/music/library')).data.tracks.length, 1);
  assert.equal(asked.length, 1);
  for (let i = 0; i < 100 && !box.size; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(box.size, 1);

  const second = await start(2);
  assert.equal((await second('GET', '/music/library')).data.tracks[0].title, 'Titel');
  assert.equal(asked.length, 1);
  await second('GET', '/music/library?fresh=1');
  assert.match(asked[1], /minDateLastSaved=/);
  // Abmelden löscht auch den Speicher am Handy
  await second('POST', '/music/disconnect');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(box.size, 0);
});
