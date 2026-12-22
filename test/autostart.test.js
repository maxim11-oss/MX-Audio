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

test('Später Windows-Start bleibt inaktiv, Autostart im Tray, bewusster zweiter Start öffnet', async () => {
  const { launchMode } = await import('../server/windowActions.js');
  const late = { platform: 'win32', elapsed: 3 };
  assert.equal(launchMode(late), 'inactive');
  assert.equal(launchMode({ ...late, elapsed: 0.3 }), 'show');
  assert.equal(launchMode({ ...late, hidden: true }), 'tray');
  assert.equal(launchMode({ ...late, hidden: true, requested: true }), 'show');
  assert.equal(launchMode({ ...late, platform: 'linux' }), 'show');
});

test('nach einem Update mit neuem Dateinamen startet der Autostart die neue Datei', () => {
  const config = folder();
  const env = { XDG_CONFIG_HOME: config };
  // Mit Leerzeichen, Prozent, Dollar und Anführungszeichen: Der alte Pfad muss richtig zurückgelesen werden
  const old = path.join(config, 'Meine 100% "$Apps" 0.10.23.AppImage');
  const next = path.join(config, 'MX-Audio-0.10.24.AppImage');
  const before = linuxAutostart({ command: old, args: ['--hidden'], env });
  const after = linuxAutostart({ command: next, args: ['--hidden'], env });
  assert.equal(after.refresh(), false, 'ausgeschaltet bleibt aus');
  assert.equal(after.enabled(), false);

  fs.writeFileSync(old, '');
  before.set(true);
  assert.equal(after.refresh(), false, 'die eingetragene Datei gibt es noch: Eintrag bleibt');
  assert.equal(before.refresh(), false);

  fs.rmSync(old);
  assert.equal(after.refresh(), true);
  assert.ok(fs.readFileSync(after.file, 'utf8').includes(`Exec="${next}" --hidden\n`));
  fs.rmSync(config, { recursive: true, force: true });
});

test('in den Systemeinstellungen abgeschalteter Autostart zählt als aus und bleibt aus', () => {
  const config = folder();
  const start = linuxAutostart({ command: '/neu.AppImage', env: { XDG_CONFIG_HOME: config } });
  for (const line of ['Hidden=true', 'X-GNOME-Autostart-enabled=false']) {
    linuxAutostart({ command: '/weg.AppImage', env: { XDG_CONFIG_HOME: config } }).set(true);
    fs.appendFileSync(start.file, `${line}\n`);
    const disabled = fs.readFileSync(start.file, 'utf8');
    assert.equal(start.enabled(), false, line);
    assert.equal(start.refresh(), false, line);
    assert.equal(fs.readFileSync(start.file, 'utf8'), disabled, line);
    assert.equal(start.enabled(), false, line);
    start.set(true);
    assert.equal(start.enabled(), true, 'der Schalter in der App schaltet wieder ein');
  }
  fs.rmSync(config, { recursive: true, force: true });
});
