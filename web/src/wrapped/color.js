export const INK = '#fff2d6';
export const SOFT = 'rgba(255,242,214,.68)';
export const FAINT = 'rgba(255,242,214,.2)';
export const BLACK = { r: 16, g: 14, b: 16 };

export const rgba = ({ r, g, b }, a = 1) => `rgba(${r},${g},${b},${a})`;

// Weicher Auslauf in eine Farbe. Zwei Farbpunkte ergeben eine sichtbare Kante am Anfang und am Ende; mit einer
// S-Kurve über viele Punkte sieht man nicht, wo das Foto aufhört
// end: bis dort deckend weiter, in einem Zug. Zwei Flächen aneinander ergaben auf halben Pixeln eine feine Linie
export function melt(ctx, color, y0, y1, width, max = 1, end = Math.max(y0, y1)) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (let i = 0; i <= 12; i++) {
    const v = i / 12;
    g.addColorStop(v, rgba(color, max * v * v * v * (v * (v * 6 - 15) + 10)));
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, Math.min(y0, y1), width, end - Math.min(y0, y1));
}
