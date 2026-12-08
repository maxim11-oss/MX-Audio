// Teststand für die Prüfliste (test/ui/checklist.test.mjs): Mock-Jellyfin für Konten und Verlauf, davor das
// nachgebaute Jellyfin mit Bibliothek und Störungen, der Dienst social/ (Freunde, MX Connect), ein App-Server als Alice
// mit eigenem Datenordner und ein Vite-Server. Alles auf freien Ports, Datenordner im Temp-Verzeichnis, nichts davon
// berührt den echten Server, das echte Konto oder ~/.config/musikapp.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { befriend, startMock, startService, USERS } from '../social/helpers.js';
import { startFakeJellyfin } from './fakeJellyfin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort() {
  for (;;) {
    const port = await new Promise((resolve) => {
      const probe = net.createServer();
      probe.once('error', () => resolve(0));
      probe.listen(0, '127.0.0.1', () => {
        const { port: got } = probe.address();
        probe.close(() => resolve(got));
      });
    });
    if (port && port !== 4310 && port !== 4320) return port;
  }
}

async function waitUrl(url, what, ms = 90000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await fetch(url).then((r) => r.status < 500).catch(() => false)) return;
    if (Date.now() > end) throw new Error(`${what} startet nicht`);
    await sleep(150);
  }
}

// buildDir: schon gebaute Oberfläche (vite build --outDir …) statt Entwicklungsserver, für Messungen wie am Gerät
export async function startStack({ buildDir = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-checklist-'));
  const mock = await startMock();
  const fake = await startFakeJellyfin(mock);
  const service = await startService({ url: fake.url }, { dir: path.join(dir, 'social') });
  fake.socialBase = service.base;
  // Verlauf für das Profil („Zuletzt gehört“): Playback Reporting speichert Ortszeit ohne Zone
  const children = [];
  const appPort = await freePort();
  const webPort = await freePort();
  const run = (args, env) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'ignore' });
    children.push(child);
    return child;
  };
  // Bricht der Testlauf ab, sollen keine Server übrig bleiben
  process.once('exit', () => {
    children.forEach((child) => child.kill());
    service.stop();
  });
  const data = path.join(dir, 'app');
  fs.mkdirSync(data, { recursive: true });
  run(['server/index.js'], { PORT: String(appPort), DATA_DIR: data, JELLYFIN_URL: fake.url, LIDARR_URL: '', LIDARR_API_KEY: '', LASTFM_USER: '', LASTFM_API_KEY: '', DISCORD_CLIENT_ID: '', MX_NO_MUSICBRAINZ: '1' });
  await waitUrl(`http://127.0.0.1:${appPort}/api/music/status`, 'App-Server');
  const login = await fetch(`http://127.0.0.1:${appPort}/api/music/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server: fake.url, username: 'alice', password: 'test' }),
  });
  if (!login.ok) throw new Error(`Anmeldung: ${login.status} ${await login.text()}`);
  const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
  run([vite, ...(buildDir ? ['preview', '--outDir', buildDir] : []), '--config', 'web/vite.config.js', '--port', String(webPort), '--strictPort', '--host', '127.0.0.1'], { MX_API: `http://127.0.0.1:${appPort}`, VITE_MX_LASTFM: '1' });
  const web = `http://127.0.0.1:${webPort}`;
  await waitUrl(web, 'Vite');
  return {
    web,
    app: `http://127.0.0.1:${appPort}`,
    mock,
    fake,
    service,
    users: USERS,
    befriend: (a, b) => befriend(service, a, b),
    async stop() {
      for (const child of children) child.kill();
      await service.stop();
      await fake.close();
      await mock.close();
      await sleep(200);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
