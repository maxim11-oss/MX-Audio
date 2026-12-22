// Teststand für die Prüfliste (test/ui/checklist.test.mjs): Mock-Jellyfin für Konten und Verlauf, davor das
// nachgebaute Jellyfin mit Bibliothek und Störungen, der Dienst social/ (Freunde, MX Connect), ein App-Server als Alice
// mit eigenem Datenordner und ein Vite-Server. Alles auf freien Ports, Datenordner im Temp-Verzeichnis, nichts davon
// berührt den echten Server, das echte Konto oder ~/.config/musikapp.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { befriend, startMock, startService, USERS } from '../social/helpers.js';
import { guardProcesses, remove, removeLater } from './cleanup.mjs';
import { startFakeJellyfin } from './fakeJellyfin.mjs';
import { startApp, startWeb } from './servers.mjs';

// login: false lässt den App-Server unangemeldet (Anmeldung über die Oberfläche).
// buildDir: schon gebaute Oberfläche (vite build --outDir …) statt Entwicklungsserver, für Messungen wie am Gerät
export async function startStack({ buildDir = null, login = true } = {}) {
  // Bricht der Testlauf ab, sollen keine Server übrig bleiben
  guardProcesses();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-checklist-'));
  removeLater(dir);
  const mock = await startMock();
  const fake = await startFakeJellyfin(mock);
  const service = await startService({ url: fake.url }, { dir: path.join(dir, 'social'), env: { NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${new URL('testLimits.mjs', import.meta.url)}`.trim() } });
  // Protokoll des Dienstes (helpers.js legt es neben den Datenordner)
  removeLater(path.join(os.tmpdir(), `mx-social-log-${process.pid}-${service.port}.txt`));
  fake.socialBase = service.base;
  const app = await startApp({ data: path.join(dir, 'app'), jellyfin: fake.url, user: login ? 'alice' : null });
  const web = await startWeb({ app: app.url, buildDir, env: { VITE_MX_LASTFM: '1' } });
  return {
    web: web.url,
    app: app.url,
    mock,
    fake,
    service,
    users: USERS,
    befriend: (a, b) => befriend(service, a, b),
    async stop() {
      await Promise.all([web.stop(), app.stop(), service.stop()]);
      await fake.close();
      await mock.close();
      remove(dir);
    },
  };
}
