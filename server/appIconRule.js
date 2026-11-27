// Darf die App unter Linux das Symbol ihres Startmenü-Eintrags ersetzen, wenn eine Farbe gewählt wird?
// Nur das Standard-Symbol und eigene aus dem Datenordner: Ein selbst gesetztes Symbol bleibt stehen.
// current: Wert der Zeile "Icon=", etwa "musikapp" oder ein Pfad
// ownDir:  Datenordner der App; dorthin legt sie ihre eigenen Icons
export function appIconPermission(current, ownDir) {
  return current === 'musikapp' || current.startsWith(`${ownDir}/`);
}
