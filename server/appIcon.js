import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appIconPermission } from './appIconRule.js';

// Windows zeigt in der Taskleiste das Symbol der Verknüpfung, nicht das des Fensters. Stellt alle Verknüpfungen
// in folders, die dieses Programm (target) starten, auf icon. shell ist die aus Electron. Gibt die Anzahl zurück.
export function setShortcutIcons({ shell, folders, target, icon }) {
  let changed = 0;
  for (const folder of folders) {
    let names;
    try {
      names = fs.readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names.filter((entry) => entry.toLowerCase().endsWith('.lnk'))) {
      const file = path.join(folder, name);
      try {
        const link = shell.readShortcutLink(file);
        if (link.target.toLowerCase() !== target.toLowerCase()) continue;
        // 'update' lässt alles Übrige stehen, auch die Kennung, über die Windows Fenster und Verknüpfung verbindet
        if (shell.writeShortcutLink(file, 'update', { target: link.target, icon, iconIndex: 0 })) changed += 1;
      } catch (err) {
        console.warn(`Verknüpfung ${name} ließ sich nicht ändern:`, err?.message || err);
      }
    }
  }
  return changed;
}

// KDE nimmt das Symbol in der Taskleiste nicht vom Fenster, sondern aus der Zeile "Icon=" des Eintrags im
// Startmenü. Diese Zeile schreibt die App um, wenn appIconRule.js es erlaubt. Gibt zurück, ob geändert wurde.
export function setLauncherIcon({ icon, ownDir, home = os.homedir() }) {
  const file = path.join(home, '.local', 'share', 'applications', 'musikapp.desktop');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return false; // ohne eigenen Eintrag gibt es nichts zu ändern
  }
  // Nur die erste Zeile: Weitere gehören zu Zusatzaktionen des Eintrags
  const current = text.match(/^Icon=(.*)$/m)?.[1];
  if (current === undefined || current === icon || !appIconPermission(current, ownDir)) return false;
  fs.writeFileSync(file, text.replace(/^Icon=.*$/m, () => `Icon=${icon}`));
  return true;
}
