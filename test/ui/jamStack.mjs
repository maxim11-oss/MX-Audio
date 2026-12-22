// Teststand für die Jam (test/ui/jam.test.mjs): ein nachgebautes Jellyfin, der Dienst social/ und je Konto ein eigener
// App-Server mit Oberfläche (wie drei Leute mit eigenem Gerät). Alles auf freien Ports und im Temp-Verzeichnis.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { befriend, startMock, startService } from '../social/helpers.js';
import { startFakeJellyfin } from './fakeJellyfin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

async function waitUrl(url, what, ms = 90000) {
  const end = Date.now() + ms;
  while (!(await fetch(url).then((r) => r.status < 500).catch(() => false))) {
    if (Date.now() > end) throw new Error(`${what} startet nicht`);
    await sleep(150);
  }
}

export async function startJamStack(names, { env } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-jam-'));
  const mock = await startMock();
  const fake = await startFakeJellyfin(mock);
  const socialDir = path.join(dir, 'social');
  let service = await startService({ url: fake.url }, { dir: socialDir, env });
  fake.socialBase = service.base;
  const children = [];
  const run = (args, more) => children.push(spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...more }, stdio: 'ignore' }));
  process.once('exit', () => {
    children.forEach((child) => child.kill());
    service.stop();
  });
  const web = {};
  for (const name of names) {
    const appPort = await freePort();
    const webPort = await freePort();
    const data = path.join(dir, name);
    fs.mkdirSync(data);
    run(['server/index.js'], { PORT: String(appPort), DATA_DIR: data, JELLYFIN_URL: fake.url, LIDARR_URL: '', LIDARR_API_KEY: '', LASTFM_USER: '', LASTFM_API_KEY: '', DISCORD_CLIENT_ID: '', MX_NO_MUSICBRAINZ: '1', MX_NO_RELATED: '1' });
    await waitUrl(`http://127.0.0.1:${appPort}/api/music/status`, 'App-Server');
    const login = await fetch(`http://127.0.0.1:${appPort}/api/music/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ server: fake.url, username: name, password: 'test' }),
    });
    if (!login.ok) throw new Error(`Anmeldung: ${login.status}`);
    run([path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--config', 'web/vite.config.js', '--port', String(webPort), '--strictPort', '--host', '127.0.0.1'], { MX_API: `http://127.0.0.1:${appPort}` });
    web[name] = `http://127.0.0.1:${webPort}`;
    await waitUrl(web[name], 'Vite');
  }
  return {
    web,
    fake,
    get service() {
      return service;
    },
    befriend: (a, b) => befriend(service, a, b),
    // Der Dienst fällt aus und startet mit denselben Daten neu (die Jam liegt nur im Arbeitsspeicher)
    async restartService(downMs = 500) {
      await service.stop();
      await sleep(downMs);
      service = await startService({ url: fake.url }, { dir: socialDir, env });
      fake.socialBase = service.base;
    },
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
