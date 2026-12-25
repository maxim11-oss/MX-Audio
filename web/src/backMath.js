// Rechnung zur Zurück-Bewegung (backMotion.js), ohne Dokument, damit sie sich testen lässt

const SMALLEST = 0.9; // so klein wird die Seite bei ganzem Fingerweg
const EDGE_GAP = 8; // so viel Rand bleibt auf der Seite, zu der sie rückt

// Der Finger bewegt am Anfang viel, zum Ende wenig: So spürt man die Geste sofort, und die Seite läuft nicht davon
export function dragged(progress) {
  const p = Math.min(1, Math.max(0, progress || 0));
  return 1 - (1 - p) ** 2;
}

// Lage der Seite (Ursprung oben links) bei diesem Fingerweg. edge: der Rand, von dem gewischt wird
export function pageAt(progress, edge, width, height) {
  const p = dragged(progress);
  const scale = 1 - (1 - SMALLEST) * p;
  const spare = width * (1 - scale);
  const away = Math.max(0, spare - EDGE_GAP * p);
  return { x: edge === 'right' ? spare - away : away, y: (height * (1 - scale)) / 2, scale };
}

// Wohin die Seite muss, damit ihr Cover (gerade bei from) auf der Karte (to) landet
export function homeOf(now, from, to) {
  const scale = (now.scale * to.width) / from.width;
  const inside = { x: (from.left - now.x) / now.scale, y: (from.top - now.y) / now.scale };
  return { x: to.left - inside.x * scale, y: to.top - inside.y * scale, scale };
}
