import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRestartEnv, waitForLock } from '../server/restart.js';

// Umgebung der alten App am 10.12. (gekürzt): AppRun hat die Pfade des alten Pakets vorangestellt, Electron hat
// XDG_CURRENT_DESKTOP auf Unity gesetzt
const OLD = '/tmp/.mount_MX-Aud7ZgG61';
const env = {
  HOME: '/home/maxim',
  APPIMAGE: '/home/maxim/Applications/MX-Audio.AppImage',
  APPDIR: OLD,
  ARGV0: '/home/maxim/Applications/MX-Audio.AppImage',
  PATH: `${OLD}:${OLD}/usr/sbin:/usr/local/bin:/usr/bin`,
  LD_LIBRARY_PATH: `${OLD}/usr/lib:`,
  XDG_DATA_DIRS: `${OLD}/usr/share/:./share/:/usr/share/gnome:/usr/local/share/:/usr/share/:/usr/share/gnome/:/usr/local/share/:/usr/share/`,
  GSETTINGS_SCHEMA_DIR: `${OLD}/usr/share/glib-2.0/schemas:`,
  XDG_CURRENT_DESKTOP: 'Unity',
  CHROME_DESKTOP: 'Musikapp.desktop',
  ORIGINAL_XDG_CURRENT_DESKTOP: 'KDE',
  ELECTRON_OZONE_PLATFORM_HINT: 'wayland',
  SOMETHING: `${OLD}/resources`,
};

test('Neustart nach dem Update: Umgebung wie bei einem Start vom Desktop', () => {
  const clean = cleanRestartEnv(env);
  assert.equal(clean.PATH, '/usr/local/bin:/usr/bin');
  assert.equal(clean.LD_LIBRARY_PATH, undefined, 'nur Pfade des alten Pakets: ganz weg');
  assert.equal(clean.GSETTINGS_SCHEMA_DIR, undefined);
  assert.equal(clean.XDG_DATA_DIRS, '/usr/share/gnome:/usr/local/share/:/usr/share/:/usr/share/gnome/');
  assert.equal(clean.XDG_CURRENT_DESKTOP, 'KDE');
  assert.equal(clean.ORIGINAL_XDG_CURRENT_DESKTOP, undefined);
  assert.equal(clean.CHROME_DESKTOP, undefined, 'geerbt lässt es die neue Version beim Start abstürzen');
  assert.equal(clean.APPDIR, undefined);
  assert.equal(clean.SOMETHING, undefined);
  // bleibt: der Updater braucht APPIMAGE, Eigenes des Nutzers bleibt unberührt
  assert.equal(clean.APPIMAGE, env.APPIMAGE);
  assert.equal(clean.HOME, '/home/maxim');
  assert.equal(clean.ELECTRON_OZONE_PLATFORM_HINT, 'wayland');
  assert.equal(env.APPDIR, OLD, 'die übergebene Umgebung bleibt unverändert');
});

test('auch ohne AppImage wird CHROME_DESKTOP entfernt und der Desktop zurückgesetzt', () => {
  assert.deepEqual(cleanRestartEnv({ PATH: '/usr/bin', XDG_CURRENT_DESKTOP: 'Unity', ORIGINAL_XDG_CURRENT_DESKTOP: 'undefined' }), { PATH: '/usr/bin' });
  assert.deepEqual(cleanRestartEnv({ PATH: '/usr/bin', CHROME_DESKTOP: 'Musikapp.desktop' }), { PATH: '/usr/bin' });
});

test('neue Version wartet auf die Startsperre der alten', async () => {
  let tries = 0;
  const waits = [];
  const wait = async (ms) => waits.push(ms);
  assert.equal(await waitForLock(() => ++tries === 4, { wait }), true);
  assert.equal(tries, 4);
  assert.deepEqual(waits, [250, 250, 250]);

  tries = 0;
  assert.equal(await waitForLock(() => (tries++, false), { timeoutMs: 1000, stepMs: 250, wait }), false);
  assert.equal(tries, 5, 'nach 1 s gibt sie auf');
});
