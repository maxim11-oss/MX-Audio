import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Autostart unter Linux: Electron kann ihn dort nicht selbst eintragen. KDE, GNOME und andere starten beim Anmelden
// jede .desktop-Datei in ~/.config/autostart; der Schalter legt diese Datei an oder entfernt sie.
export function linuxAutostart({ command, args = [], name = 'MX Audio', env = process.env, home = os.homedir() }) {
  const file = path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'autostart', 'musikapp.desktop');
  // Regeln für Exec in .desktop-Dateien: in Anführungszeichen, darin ` " $ \ mit Rückstrich, % verdoppelt;
  // der Rückstrich selbst zählt als Zeichen der Datei noch einmal doppelt
  const quote = (value) => `"${String(value).replace(/[`"$\\]/g, '\\$&').replace(/\\/g, '\\\\').replace(/%/g, '%%')}"`;
  const entry = () =>
    ['[Desktop Entry]', 'Type=Application', `Name=${name}`, `Exec=${[quote(command), ...args].join(' ')}`, 'Terminal=false', 'StartupWMClass=musikapp', ''].join('\n');
  const read = () => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  };
  // Die Systemeinstellungen (KDE, GNOME) löschen die Datei nicht immer, sondern schalten sie darin ab
  const active = (text) => text !== null && !/^(Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/im.test(text);
  return {
    file,
    enabled: () => active(read()),
    set(on) {
      if (!on) {
        fs.rmSync(file, { force: true });
        return;
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, entry());
    },
    // Steht die Version im Dateinamen, heißt das AppImage nach einem Update anders und der Eintrag zeigt ins Leere.
    // Nur dann auf command umstellen: Eine andere, noch vorhandene Kopie der App bleibt eingetragen.
    refresh() {
      const text = read();
      const target = /^Exec="(.*)"(?: |$)/m.exec(text || '')?.[1];
      if (!active(text) || !target) return false;
      const old = target.replace(/%%/g, '%').replace(/\\\\/g, '\\').replace(/\\([`"$\\])/g, '$1');
      if (old === command || fs.existsSync(old)) return false;
      fs.writeFileSync(file, entry());
      return true;
    },
  };
}
