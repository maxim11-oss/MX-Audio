// Ein langsamer Start soll einem inzwischen laufenden Spiel nicht den Fokus nehmen.
export function launchMode({ hidden, requested, platform, elapsed }) {
  if (requested) return 'show';
  if (hidden) return 'tray';
  return platform === 'win32' && elapsed > 1.5 ? 'inactive' : 'show';
}

// Fensterbefehl der Maus (Zurück, Vor) → Richtung für die Seite (web/src/mouseNav.js), sonst null.
// Ausgeführt und entdoppelt wird nur in der Seite, damit ein Druck nicht auf zwei Wegen zweimal zählt.
export function mouseCommand(command) {
  return command === 'browser-backward' ? 'back' : command === 'browser-forward' ? 'forward' : null;
}
