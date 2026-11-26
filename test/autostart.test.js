import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { linuxAutostart } from '../server/autostart.js';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'autostart-'));

test('Schalter legt die Autostart-Datei an und entfernt sie wieder', () => {
  const config = folder();
  const start = linuxAutostart({ command: '/home/x/Applications/MX-Audio.AppImage', args: ['--hidden'], env: { XDG_CONFIG_HOME: config } });
  assert.equal(start.enabled(), false);
  start.set(true);
  assert.equal(start.file, path.join(config, 'autostart', 'musikapp.desktop'));
  assert.equal(start.enabled(), true);
  assert.match(fs.readFileSync(start.file, 'utf8'), /^Exec="\/home\/x\/Applications\/MX-Audio\.AppImage" --hidden$/m);
  start.set(false);
  assert.equal(start.enabled(), false);
  start.set(false); // zweimal ausschalten ist kein Fehler
  fs.rmSync(config, { recursive: true, force: true });
});

test('ohne XDG_CONFIG_HOME gilt ~/.config', () => {
  const start = linuxAutostart({ command: '/a', env: {}, home: '/home/x' });
  assert.equal(start.file, '/home/x/.config/autostart/musikapp.desktop');
});

test('Sonderzeichen im Pfad bleiben ein einziges Argument', () => {
  const config = folder();
  const start = linuxAutostart({ command: '/tmp/Meine Apps/100% $neu.AppImage', env: { XDG_CONFIG_HOME: config } });
  start.set(true);
  assert.ok(fs.readFileSync(start.file, 'utf8').includes('Exec="/tmp/Meine Apps/100%% \\\\$neu.AppImage"\n'));
  fs.rmSync(config, { recursive: true, force: true });
});
