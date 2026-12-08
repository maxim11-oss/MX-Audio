import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchSiteAllowed, hostOriginAllowed, permissionAllowed, sameOrigin, tokenAllowed } from '../server/guard.js';

const P = 4310;
const ok = (host, origin, extra = {}) => hostOriginAllowed({ host, origin, port: P, ...extra });

test('Host und Origin: nur der eigene Port, Schema und Name genau', () => {
  assert.equal(ok(`127.0.0.1:${P}`, undefined), true);
  assert.equal(ok(`localhost:${P}`, `http://localhost:${P}`), true);
  assert.equal(ok(`127.0.0.1:${P}`, `http://127.0.0.1:${P}`), true);
  // anderer lokaler Port (Vite, fremde Tools), auch als Host
  assert.equal(ok(`127.0.0.1:${P}`, 'http://localhost:5173'), false);
  assert.equal(ok(`127.0.0.1:${P}`, `http://127.0.0.1:${P}0`), false);
  assert.equal(ok('127.0.0.1:5173', undefined), false);
  assert.equal(ok('127.0.0.1', undefined), false);
  // Rebinding und fremde Namen
  assert.equal(ok(`evil.example:${P}`, undefined), false);
  assert.equal(ok(`127.0.0.1.evil.example:${P}`, undefined), false);
  assert.equal(ok(`localhost.evil.example:${P}`, undefined), false);
  assert.equal(ok(`127.0.0.1:${P}@evil.example`, undefined), false);
  assert.equal(ok(undefined, undefined), false);
  // Schema, null, Pfad, Benutzerteil
  assert.equal(ok(`127.0.0.1:${P}`, `https://127.0.0.1:${P}`), false);
  assert.equal(ok(`127.0.0.1:${P}`, 'null'), false);
  assert.equal(ok(`127.0.0.1:${P}`, 'file://'), false);
  assert.equal(ok(`127.0.0.1:${P}`, `http://127.0.0.1:${P}/x`), false);
  assert.equal(ok(`127.0.0.1:${P}`, `http://evil.example@127.0.0.1:${P}`), false);
  assert.equal(ok(`127.0.0.1:${P}`, 'http://evil.example'), false);
  assert.equal(ok(`127.0.0.1:${P}`, 'http://127.0.0.1'), false);
});

test('Host und Origin: anyPort (Entwicklung) lässt jeden lokalen Port, aber keinen fremden Namen', () => {
  assert.equal(ok('127.0.0.1:5174', 'http://localhost:5174', { anyPort: true }), true);
  assert.equal(ok('evil.example:5174', undefined, { anyPort: true }), false);
  assert.equal(ok('127.0.0.1:5174', 'http://evil.example:5174', { anyPort: true }), false);
});

test('Sec-Fetch-Site: nur same-origin, none oder ohne Kopfzeile', () => {
  for (const site of [undefined, 'same-origin', 'none']) assert.equal(fetchSiteAllowed(site), true);
  for (const site of ['cross-site', 'same-site', '']) assert.equal(fetchSiteAllowed(site), false);
});

test('Token: nur das erwartete, ohne erwartetes keine Prüfung', () => {
  assert.equal(tokenAllowed('abc', 'abc'), true);
  assert.equal(tokenAllowed('abd', 'abc'), false);
  assert.equal(tokenAllowed('ab', 'abc'), false);
  assert.equal(tokenAllowed(undefined, 'abc'), false);
  assert.equal(tokenAllowed(undefined, undefined), true);
});

test('Adressen: gleicher Ursprung statt Präfix', () => {
  const home = 'http://127.0.0.1:4310';
  assert.equal(sameOrigin('http://127.0.0.1:4310/musik?x=1', home), true);
  assert.equal(sameOrigin('http://127.0.0.1:43100/', home), false);
  assert.equal(sameOrigin('http://127.0.0.1:4310.evil.example/', home), false);
  assert.equal(sameOrigin('https://127.0.0.1:4310/', home), false);
  assert.equal(sameOrigin('kaputt', home), false);
});

test('Berechtigungen: nur, was die App braucht', () => {
  const home = 'http://127.0.0.1:4310';
  assert.equal(permissionAllowed('clipboard-sanitized-write', [home + '/x'], home), true);
  assert.equal(permissionAllowed('protected-media-identifier', ['https://sdk.scdn.co', home], home), true);
  assert.equal(permissionAllowed('protected-media-identifier', ['https://evil.example'], home), false);
  assert.equal(permissionAllowed('protected-media-identifier', ['https://spotify.com.evil.example'], home), false);
  assert.equal(permissionAllowed('fullscreen', ['https://www.youtube.com'], home), true);
  for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture', 'midi', 'openExternal'])
    assert.equal(permissionAllowed(permission, [home], home), false, permission);
});
