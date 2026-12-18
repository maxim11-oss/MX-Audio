// Welche Zeile eines zeitgestempelten Songtexts gerade gesungen wird. Rein, ohne React, damit sie sich testen lässt.
// lines: [{ at: Sekunden, text }], aufsteigend. Gibt den Index zurück, -1 vor der ersten Zeile.
// Eine Spur voraus (lead), damit die Zeile mit dem Gesang aufleuchtet und nicht danach.
export function activeLineAt(lines, position, lead = 0.25) {
  let current = -1;
  for (let i = 0; i < lines.length && lines[i].at <= position + lead; i++) current = i;
  return current;
}

// Was die Zeile über dem Titel zeigt: null (nichts), 'pause' (leere Zeile, Zwischenspiel) oder der Text
export function liveLineText(lines, active) {
  if (active < 0 || !lines[active]) return null;
  const text = lines[active].text?.trim();
  return text || 'pause';
}
