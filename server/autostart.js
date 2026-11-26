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
  return {
    file,
    enabled: () => fs.existsSync(file),
    set(on) {
      if (!on) {
        fs.rmSync(file, { force: true });
        return;
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, entry());
    },
  };
}
