import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiHostAllowed, fetchSiteAllowed, hostOriginAllowed, permissionAllowed, sameOrigin, tokenAllowed } from '../server/guard.js';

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

test('/api: nur 127.0.0.1, nicht localhost (Herkunft von video.html)', () => {
  assert.equal(apiHostAllowed({ host: `127.0.0.1:${P}`, origin: undefined }), true);
  assert.equal(apiHostAllowed({ host: `127.0.0.1:${P}`, origin: `http://127.0.0.1:${P}` }), true);
  assert.equal(apiHostAllowed({ host: `localhost:${P}`, origin: `http://localhost:${P}` }), false);
  assert.equal(apiHostAllowed({ host: `localhost:${P}`, origin: undefined }), false);
  assert.equal(apiHostAllowed({ host: `127.0.0.1:${P}`, origin: `http://localhost:${P}` }), false);
  assert.equal(apiHostAllowed({ host: `localhost:${P}`, origin: `http://localhost:${P}`, anyPort: true }), true);
});

test('Berechtigungen: nur, was die App braucht, nach der Herkunft des fragenden Rahmens', () => {
  const home = 'http://127.0.0.1:4310';
  assert.equal(permissionAllowed('clipboard-sanitized-write', home + '/x', home), true);
  assert.equal(permissionAllowed('screen-wake-lock', home + '/', home), true);
  assert.equal(permissionAllowed('screen-wake-lock', 'https://www.youtube.com/embed/x', home), false);
  // DRM mit realistischen URLs samt Pfad (Request-Handler) und als reine Herkunft (Check-Handler)
  for (const name of ['mediaKeySystem', 'protected-media-identifier']) {
    assert.equal(permissionAllowed(name, 'https://sdk.scdn.co/embedded/index.html', home), true, name);
    assert.equal(permissionAllowed(name, 'https://open.spotify.com/', home), true, name);
    assert.equal(permissionAllowed(name, 'https://sdk.scdn.co', home), true, name);
    assert.equal(permissionAllowed(name, home + '/', home), true, name);
    assert.equal(permissionAllowed(name, 'https://evil.example/', home), false, name);
    assert.equal(permissionAllowed(name, 'https://spotify.com.evil.example/x', home), false, name);
    assert.equal(permissionAllowed(name, 'http://open.spotify.com/', home), false, name);
    assert.equal(permissionAllowed(name, undefined, home), false, name);
  }
  assert.equal(permissionAllowed('fullscreen', 'https://www.youtube.com/embed/abc?x=1', home), true);
  assert.equal(permissionAllowed('fullscreen', 'https://www.youtube-nocookie.com/embed/abc', home), true);
  // fremde Rahmen sind nicht die eigene Seite
  assert.equal(permissionAllowed('clipboard-sanitized-write', 'https://www.youtube.com/embed/abc', home), false);
  assert.equal(permissionAllowed('fullscreen', 'https://ads.example/frame', home), false);
  for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture', 'midi', 'openExternal'])
    assert.equal(permissionAllowed(permission, home, home), false, permission);
});
