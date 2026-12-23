import crypto from 'node:crypto';

// Skripte, die eingebettet in der Seite stehen dürfen, nennt die Richtlinie mit ihrer Prüfsumme. Sie wird aus der
// ausgelieferten Seite berechnet, damit eine Änderung am Startskript (web/index.html) nichts bricht.
const INLINE = /<script(?![^>]*\ssrc\s*=)[^>]*>([\s\S]*?)<\/script\s*>/gi;

export function inlineHashes(html) {
  // Der Browser macht aus CRLF ein LF, bevor er rechnet (Bau unter Windows)
  const page = String(html).replace(/\r\n?/g, '\n');
  return [...page.matchAll(INLINE)].map(([, code]) => `'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`);
}

// Skripte nur aus der App selbst und von Spotifys Player (web/src/spotify.js); eingeschleuste laufen nicht. YouTube steckt
// in einem eigenen Rahmen (video.html) und braucht hier nichts. Bilder, Musik, Verbindungen und Rahmen bleiben frei:
// Jellyfin und Cover liegen auf beliebigen Hosts.
export function pagePolicy(html) {
  const scripts = ["'self'", ...new Set(inlineHashes(html)), 'https://sdk.scdn.co/spotify-player.js'];
  return [`script-src ${scripts.join(' ')}`, "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
}
