// Darf die App unter Linux das Symbol ihres Startmenü-Eintrags ersetzen, wenn eine Farbe gewählt wird?
// Das Standard-Symbol, eigene aus dem Datenordner und "taskbar-musikapp.png" (auf gleiche Größe gebracht für die
// Taskleiste): Ohne das letzte bliebe die Farbwahl dort wirkungslos. Jedes andere selbst gesetzte bleibt stehen.
// current: Wert der Zeile "Icon=", etwa "musikapp" oder ein Pfad
// ownDir:  Datenordner der App; dorthin legt sie ihre eigenen Icons
export function appIconPermission(current, ownDir) {
  return current === 'musikapp' || current.startsWith(`${ownDir}/`) || current.endsWith('/taskbar-musikapp.png');
}
