import crypto from 'node:crypto';

// Wer den eingebauten Server und das Fenster ansprechen darf. Reine Funktionen ohne Electron und Express,
// damit sie sich testen lassen (test/guard.test.js).

const LOOPBACK = /^(127\.0\.0\.1|localhost)$/i;

// "127.0.0.1:4310" oder "localhost:4310" in Name und Port zerlegen; alles andere (auch IPv6, Benutzerteil, Pfad) null
function splitHost(host) {
  const m = /^([a-z0-9.]+)(?::(\d{1,5}))?$/i.exec(String(host || ''));
  if (!m || !LOOPBACK.test(m[1])) return null;
  return { name: m[1], port: m[2] === undefined ? null : Number(m[2]) };
}

// Host-Kopfzeile (gegen DNS-Rebinding) und Origin (gegen fremde Webseiten): Schema, Name UND Port müssen die
// der App sein. anyPort: jeder Port auf der eigenen Maschine (nur für die Arbeit an der Oberfläche, wo der
// Vite-Server von einem anderen Port aus durchreicht).
export function hostOriginAllowed({ host, origin, port, anyPort = false }) {
  const h = splitHost(host);
  if (!h || h.port === null || (!anyPort && h.port !== port)) return false;
  if (origin === undefined || origin === '') return true;
  // Origin ist immer "schema://name:port" ohne Pfad; "null" (Dateien, Sandbox) und alles Fremde fällt durch
  const m = /^http:\/\/([a-z0-9.]+)(?::(\d{1,5}))?$/i.exec(String(origin));
  if (!m || !LOOPBACK.test(m[1]) || m[2] === undefined) return false;
  return anyPort || Number(m[2]) === port;
}

// Zusätzliche Hürde für /api: Browser melden mit Sec-Fetch-Site, woher die Anfrage kommt. Zugelassen sind das
// eigene Fenster (same-origin), Eingabe in die Adresszeile (none) und Programme ohne die Kopfzeile (curl, Node).
export function fetchSiteAllowed(site) {
  return site === undefined || site === 'same-origin' || site === 'none';
}

// Das Sitzungs-Token, das main.js beim Start erzeugt und nur dem eigenen Fenster mitgibt. Ohne erwartetes
// Token (Entwicklung, Tests) gibt es keine Prüfung.
export const newToken = () => crypto.randomBytes(24).toString('hex');
export function tokenAllowed(given, expected) {
  if (!expected) return true;
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Gleiche Herkunft (Schema, Name, Port) wie die eigene Adresse, genau verglichen statt per Präfix
export function sameOrigin(url, home) {
  try {
    return new URL(url).origin === new URL(home).origin;
  } catch {
    return false;
  }
}

// Berechtigungsanfragen des Fensters: nur, was die App braucht. Vollbild und Zwischenablage (Kopieren per
// Klick) für die eigene Seite und den Videorahmen; Widevine (protected-media-identifier) auch für Spotifys
// Player. Alles andere (Kamera, Mikrofon, Standort, Benachrichtigungen, Bildschirm …) wird abgelehnt.
const SPOTIFY = /^https:\/\/([a-z0-9-]+\.)*(spotify\.com|scdn\.co|spotifycdn\.com)$/i;
export function permissionAllowed(permission, origins, home) {
  const own = origins.some((origin) => origin && sameOrigin(origin, home));
  const spotify = origins.some((origin) => SPOTIFY.test(String(origin || '').replace(/\/$/, '')));
  if (permission === 'fullscreen') return own || origins.some((o) => /^https:\/\/(www\.)?youtube(-nocookie)?\.com\/?$/.test(String(o || '')));
  if (permission === 'clipboard-sanitized-write') return own;
  if (permission === 'protected-media-identifier') return own || spotify;
  return false;
}
