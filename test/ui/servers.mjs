// Server der Teststände (checklistStack.mjs und stack.mjs) starten und beenden: App-Server und Vite. Jeder nimmt einen
// freien Port, und der Teststand spricht nur mit dem Prozess, den er selbst gestartet hat. So laufen beliebig viele
// Teststände nebeneinander, auch aus derselben Arbeitskopie.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { endProcess, guardProcesses } from './cleanup.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Freier Port vom Betriebssystem; nie die Ports der installierten App und des Dienstes. Zwischen Nachsehen und Benutzen
// kann ihn jemand anderes nehmen, darum prüft startOn(), wer dort wirklich antwortet
export async function freePort() {
  for (;;) {
    const port = await new Promise((resolve) => {
      const probe = net.createServer();
      probe.once('error', () => resolve(0));
      probe.listen(0, '127.0.0.1', () => {
        const { port: got } = probe.address();
        probe.close(() => resolve(got));
      });
    });
    if (port && port !== 4310 && port !== 4311 && port !== 4320) return port;
  }
}

// Startet einen Node-Prozess und wartet, bis er selbst seine Adresse meldet (nicht, bis irgendwer auf dem Port antwortet).
// Endet er vorher, etwa weil der Port inzwischen belegt ist, gibt es einen neuen Versuch mit neuem Port
async function startOn(what, argsFor, envFor, ms = 90000) {
  guardProcesses();
  let said = '';
  for (let attempt = 1; attempt <= 4; attempt++) {
    const wanted = await freePort();
    const child = spawn(process.execPath, argsFor(wanted), { cwd: ROOT, env: { ...process.env, NO_COLOR: '1', ...envFor(wanted) }, stdio: ['ignore', 'pipe', 'pipe'] });
    said = '';
    const port = await new Promise((resolve) => {
      const done = (value) => (clearTimeout(timer), resolve(value));
      const timer = setTimeout(done, ms, null);
      const read = (chunk) => {
        // Nur der Anfang zählt; danach weiterlesen, damit die Leitung nicht vollläuft
        if (said.length < 20000) said += chunk;
        const hit = /http:\/\/127\.0\.0\.1:(\d+)/.exec(said);
        if (hit) done(Number(hit[1]));
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      child.once('exit', () => done(null));
    });
    if (port) return { child, port, url: `http://127.0.0.1:${port}`, stop: () => endProcess(child) };
    await endProcess(child, { signal: 'SIGKILL' });
  }
  throw new Error(`${what} startet nicht: ${said.slice(-2000)}`);
}

// App-Server mit eigenem Datenordner, angemeldet als user (ohne user: noch niemand)
export async function startApp({ data, jellyfin, user, env = {} }) {
  fs.mkdirSync(data, { recursive: true });
  const app = await startOn('App-Server', () => ['server/index.js'], (port) => ({ PORT: String(port), DATA_DIR: data, JELLYFIN_URL: jellyfin, LIDARR_URL: '', LIDARR_API_KEY: '', LASTFM_USER: '', LASTFM_API_KEY: '', DISCORD_CLIENT_ID: '', MX_NO_MUSICBRAINZ: '1', MX_NO_RELATED: '1', ...env }));
  if (!user) return app;
  const login = await fetch(`${app.url}/api/music/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server: jellyfin, username: user, password: 'test' }),
  });
  if (!login.ok) {
    await app.stop();
    throw new Error(`Anmeldung ${user}: ${login.status} ${await login.text()}`);
  }
  return app;
}

// Vite legt vorgebaute Pakete in node_modules/.vite ab. Starten zwei Läufe gleichzeitig mit leerem oder veraltetem Ablageort,
// schrieben beide hinein, und Seiten luden mitten im Test neu. Darum startet je Arbeitskopie immer nur einer zugleich
async function viteTurn(start) {
  const file = path.join(ROOT, 'node_modules/.mx-ui-vite.lock');
  const end = Date.now() + 120000;
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    let owner = 0;
    try {
      owner = Number(fs.readFileSync(file, 'utf8'));
      // Gibt es den Besitzer noch? (Signal 0 prüft nur.) Noch leer heißt: gerade angelegt
      if (owner) process.kill(owner, 0);
    } catch (err) {
      if (err.code === 'ESRCH') fs.rmSync(file, { force: true });
    }
    if (Date.now() > end) throw new Error(`Vite: ${file} ist seit zwei Minuten belegt (Prozess ${owner})`);
    await sleep(50);
  }
  try {
    return await start();
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// Vite für einen App-Server. buildDir: schon gebaute Oberfläche statt Entwicklungsserver
export async function startWeb({ app, buildDir = null, env = {} }) {
  const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
  const start = () => startOn('Vite', (port) => [vite, ...(buildDir ? ['preview', '--outDir', buildDir] : []), '--config', 'web/vite.config.js', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], () => ({ MX_API: app, ...env }));
  if (buildDir) return start();
  return viteTurn(async () => {
    const web = await start();
    // Erst wenn das erste vorgebaute Paket ausgeliefert wird, ist die Ablage fertig geschrieben
    const main = await fetch(`${web.url}/src/main.jsx`).then((r) => r.text());
    const dep = /"(\/node_modules\/\.vite\/deps\/[^"]+)"|"(\/@fs\/[^"]*\.vite\/deps\/[^"]+)"/.exec(main);
    if (dep) await fetch(web.url + (dep[1] || dep[2])).then((r) => r.arrayBuffer());
    return web;
  });
}
