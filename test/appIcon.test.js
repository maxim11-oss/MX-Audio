import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setLauncherIcon, setShortcutIcons } from '../server/appIcon.js';
import { appIconId, appIconName } from '../web/src/appIcons.js';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mx-icon-'));

test('Icon: Unbekanntes wird zum ersten, jede Farbe hat ihre Dateien', () => {
  assert.equal(appIconId('gibtsnicht'), 'orange');
  assert.equal(appIconId(undefined), 'orange');
  assert.equal(appIconName('orange'), 'icon');
  for (const type of ['png', 'ico']) {
    assert.ok(fs.existsSync(path.join(import.meta.dirname, '..', 'build', `${appIconName('blau')}.${type}`)));
  }
});

test('Windows: nur Verknüpfungen auf dieses Programm bekommen das Icon', () => {
  const folder = temp();
  const targets = { 'MX Audio.lnk': 'C:\\Apps\\MUSIKAPP.exe', 'Anderes.lnk': 'C:\\Apps\\anderes.exe', 'Kaputt.lnk': null };
  for (const name of [...Object.keys(targets), 'notiz.txt']) fs.writeFileSync(path.join(folder, name), '');
  const written = [];
  const shell = {
    readShortcutLink: (file) => {
      const target = targets[path.basename(file)];
      if (!target) throw new Error('unlesbar');
      return { target };
    },
    writeShortcutLink: (file, operation, details) => written.push([path.basename(file), operation, details]) > 0,
  };
  const changed = setShortcutIcons({ shell, folders: [folder, path.join(folder, 'fehlt')], target: 'C:\\Apps\\Musikapp.exe', icon: 'C:\\x.ico' });
  assert.equal(changed, 1);
  assert.deepEqual(written, [['MX Audio.lnk', 'update', { target: 'C:\\Apps\\MUSIKAPP.exe', icon: 'C:\\x.ico', iconIndex: 0 }]]);
});

test('Linux: ersetzt Standard, eigene und das Taskleisten-Icon, ein anderes selbst gesetztes bleibt', () => {
  const home = temp();
  const folder = path.join(home, '.local', 'share', 'applications');
  const file = path.join(folder, 'musikapp.desktop');
  fs.mkdirSync(folder, { recursive: true });
  const set = (current) => {
    fs.writeFileSync(file, `[Desktop Entry]\nIcon=${current}\n`);
    return setLauncherIcon({ icon: '/daten/icon-blau.png', ownDir: '/daten', home });
  };
  assert.equal(set('musikapp'), true);
  assert.match(fs.readFileSync(file, 'utf8'), /^Icon=\/daten\/icon-blau\.png$/m);
  assert.equal(set('/daten/icon.png'), true);
  assert.equal(set('/anderswo/taskbar-musikapp.png'), true);
  assert.equal(set('/anderswo/mein-symbol.png'), false);
  // Für den Startmenü-Eintrag liegt jede Farbe auch mit Rand bereit, so groß wie die Nachbarn in der Taskleiste
  for (const id of ['orange', 'blau']) assert.ok(fs.existsSync(path.join(import.meta.dirname, '..', 'build', `${appIconName(id)}-linux.png`)));
});
