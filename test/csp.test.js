// Aufruf: node --test test/csp.test.js
// Die Richtlinie der Hauptseite (server/csp.js) lässt nur eigene Skripte zu; das Startskript aus web/index.html kennt sie
// an seiner Prüfsumme.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inlineHashes, pagePolicy } from '../server/csp.js';
import { startServer } from '../server/index.js';

const root = path.join(import.meta.dirname, '..');
const sum = (code) => `'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`;
const directives = (policy) => new Map(policy.split(';').map((entry) => {
  const [name, ...values] = entry.trim().split(/\s+/);
  return [name, values];
}));

test('die Prüfsumme stimmt und ändert sich mit dem Skript', () => {
  assert.deepEqual(inlineHashes('<script>let a = "Grüße";</script>'), [sum('let a = "Grüße";')]);
  assert.deepEqual(inlineHashes('<script>let a = 2;</script>'), [sum('let a = 2;')]);
});

test('CRLF und LF ergeben dieselbe Prüfsumme (der Browser rechnet mit LF)', () => {
  const lf = '<script>\nlet a = 1;\n</script>';
  assert.deepEqual(inlineHashes(lf.replaceAll('\n', '\r\n')), inlineHashes(lf));
});

test('nur eingebettete Skripte bekommen je eine Prüfsumme', () => {
  const html = '<script src="/a.js"></script>\n<script>eins()</script>\n<script type="module" crossorigin SRC = "/b.js"></script>\n<script>zwei()</script>';
  assert.deepEqual(inlineHashes(html), [sum('eins()'), sum('zwei()')]);
});

test('erlaubt sind eigene Skripte und der Spotify-Player, sonst nichts', () => {
  const policy = directives(pagePolicy('<script>eins()</script>'));
  assert.deepEqual(policy.get('script-src'), ["'self'", sum('eins()'), 'https://sdk.scdn.co/spotify-player.js']);
  assert.deepEqual(policy.get('object-src'), ["'none'"]);
  assert.deepEqual(policy.get('base-uri'), ["'self'"]);
  assert.deepEqual(policy.get('form-action'), ["'self'"]);
});

test('web/index.html: genau ein eingebettetes Skript, und die Richtlinie kennt es', () => {
  const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
  const sums = inlineHashes(html);
  assert.equal(sums.length, 1);
  assert.ok(directives(pagePolicy(html)).get('script-src').includes(sums[0]));
});

test('der Server schickt die Richtlinie passend zur gebauten Seite', { skip: fs.existsSync(path.join(root, 'web/dist/index.html')) ? false : 'Oberfläche nicht gebaut' }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-csp-'));
  const { port, server } = await startServer({ dataDir, port: 0 });
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    const html = await res.text();
    assert.match(res.headers.get('content-type'), /^text\/html/);
    assert.match(html, /<div id="root">/);
    assert.equal(res.headers.get('content-security-policy'), pagePolicy(html));
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
