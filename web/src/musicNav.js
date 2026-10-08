// Öffnet eine Ansicht im Musikbereich von außen (Suche, Vollbild-Player). Ist der Bereich noch nicht
// geladen, holt er sich die Ansicht beim Start ab.
let pending = null;

export function openInMusic(view) {
  pending = view;
  window.dispatchEvent(new Event('hub:music-open'));
}

export function takeMusicView() {
  const view = pending;
  pending = null;
  return view;
}
