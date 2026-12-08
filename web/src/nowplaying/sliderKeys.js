// Tastenschritte für Regler mit feinem step (Position 0,5 s, Lautstärke 1 %): Pfeile springen um small,
// Bild hoch/runter um big; Pos1/Ende und alles andere bleiben dem Browser. Gibt den neuen Wert zurück
// oder null, wenn die Taste nichts zu tun hat (oder ein Umschalter gedrückt ist).
export function sliderKey(e, { value, min, max, small, big }) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const step = { ArrowRight: small, ArrowUp: small, ArrowLeft: -small, ArrowDown: -small, PageUp: big, PageDown: -big }[e.key];
  if (!step) return null;
  return Math.min(max, Math.max(min, value + step));
}

// Zeitangabe für Screenreader: „1:23 von 3:45“
export const positionText = (position, total, clock) => `${clock(position)} von ${clock(total)}`;
// Lautstärke für Screenreader: „37 Prozent“
export const volumeText = (volume) => `${Math.round(volume * 100)} Prozent`;
