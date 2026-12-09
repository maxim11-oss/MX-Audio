import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startServer } from '../server/index.js';

// Der echte Server im Programmfenster-Betrieb, mit leerem Datenordner auf einem freien Port
function get(port, headers) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/desktop', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
  });
}

test('Server: /api nur von 127.0.0.1, Zeitlimit für Uploads, flush', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-start-'));
  const token = 'tok';
  const started = await startServer({ dataDir, port: 0, desktop: { get: () => ({}), set() {} }, token });
  try {
    const { port, server } = started;
    assert.equal(server.requestTimeout, 20 * 60_000);
    assert.equal(typeof started.flush, 'function');
    await started.flush();
    const ok = { host: `127.0.0.1:${port}`, 'x-mx-token': token };
    assert.equal(await get(port, ok), 200);
    assert.equal(await get(port, { ...ok, origin: `http://127.0.0.1:${port}` }), 200);
    // Herkunft von video.html
    assert.equal(await get(port, { ...ok, host: `localhost:${port}`, origin: `http://localhost:${port}` }), 403);
    assert.equal(await get(port, { ...ok, origin: `http://localhost:${port}` }), 403);
    assert.equal(await get(port, { host: `127.0.0.1:${port}` }), 403);
  } finally {
    started.server.close();
    started.server.closeAllConnections?.();
  }
});
