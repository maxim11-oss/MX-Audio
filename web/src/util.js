// Kleine Helfer, die mehrere Teile der Oberfläche brauchen

// Der Nutzer möchte weniger Bewegung (Systemeinstellung)
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Anfangsbuchstabe für Profilbilder
export const initial = (name) => (String(name || '').trim()[0] || '?').toUpperCase();

// Text aus Jellyfin kann HTML enthalten (Absätze, Links aus MusicBrainz); hier zählt nur der reine Text
export const plainText = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// Kennung aus 24 Hex-Zeichen (Gerät, Nachricht)
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');
