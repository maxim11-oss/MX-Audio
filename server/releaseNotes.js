// Neuerungen eines Updates aus latest.yml (electron-updater gibt sie als info.releaseNotes weiter): ein Text mit
// einer Zeile je Neuerung („- …“, siehe scripts/release-notes.mjs) oder eine Liste [{ version, note }].
// Ergebnis: höchstens 12 kurze Zeilen ohne HTML, leer, wenn nichts dabei ist.
export function notesFrom(releaseNotes) {
  const text = Array.isArray(releaseNotes) ? releaseNotes.map((entry) => entry?.note || '').join('\n') : String(releaseNotes || '');
  return text
    .replace(/<\/(li|p)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+\.)\s+/, '').trim())
    .filter(Boolean)
    .slice(0, 12)
    .map((line) => line.slice(0, 240));
}
