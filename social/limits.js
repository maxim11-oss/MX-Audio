import net from 'node:net';
import { fail } from './store.js';

// Grenzen je Konto (Fenster in Millisekunden) und Eingabe-Aufbereitung. Alles nur im Arbeitsspeicher.

export const LIMITS = {
  requests: ['Anfragen', 120, 60_000],
  messages: ['Nachrichten', 20, 60_000],
  friendRequests: ['Freundschaftsanfragen', 10, 3_600_000],
  shares: ['Freigaben', 5, 3_600_000],
  uploads: ['Uploads', 300, 3_600_000],
};
export const MAX_FRIENDS = 100;
export const MAX_OPEN_REQUESTS = 20;
export const MAX_BODY = 10_000;
export const MAX_TEXT = 1000;

// Steuerzeichen (auch Zeilenumbruch und Tabulator), Zeilentrenner und Bidi-Zeichen, die Text umdrehen können
// Bidi-Zeichen und Zeilentrenner als Codepunkte, damit keine unsichtbaren Zeichen im Quelltext stehen
const INVISIBLE = [[0x061c], [0x200e, 0x200f], [0x2028, 0x2029], [0x202a, 0x202e], [0x2066, 0x2069]]
  .map(([from, to = from]) => String.fromCodePoint(from) + (to === from ? '' : `-${String.fromCodePoint(to)}`))
  .join('');
const HIDDEN = new RegExp(`[${INVISIBLE}]`, 'gu');
const CONTROL = new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(31)}${String.fromCharCode(127)}-${String.fromCharCode(159)}]`, 'g');

// multiline: Zeilenumbrüche bleiben (Chat). Sonst wird alles in eine Zeile gezogen (Profiltext).
export function cleanText(value, { multiline = false } = {}) {
  let text = String(value).replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  if (!multiline) text = text.replace(/\n+/g, ' ');
  text = text.replace(HIDDEN, '').replace(CONTROL, (char) => (multiline && char === '\n' ? char : ''));
  if (multiline) text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

export function createLimits({ now = Date.now, loginMax = 20, loginWindow = 10 * 60 * 1000 } = {}) {
  const buckets = new Map(); // Schlüssel → Zeitpunkte
  const recent = (key, window, t) => {
    const list = (buckets.get(key) || []).filter((at) => t - at < window);
    if (list.length) buckets.set(key, list);
    else buckets.delete(key);
    return list;
  };
  const wait = (list, window, t) => Math.max(1, Math.ceil((list[0] + window - t) / 1000));

  // Zählt einen Treffer; wirft 429 mit Retry-After, wenn das Fenster voll ist
  function enforce(key, [label, max, window]) {
    const t = now();
    const list = recent(`${label}:${key}`, window, t);
    if (list.length >= max) throw fail(429, 'Zu viele Anfragen, bitte kurz warten.', { retryAfter: wait(list, window, t) });
    list.push(t);
    buckets.set(`${label}:${key}`, list);
    if (buckets.size > 20000) for (const k of buckets.keys()) recent(k, 3_600_000, t);
  }

  // Fehlgeschlagene Anmeldungen je Adresse: nach zu vielen ist die Adresse eine Weile gesperrt
  const loginKey = (ip) => `login:${ip}`;
  return {
    enforce,
    loginBlocked(ip) {
      const t = now();
      const list = recent(loginKey(ip), loginWindow, t);
      return list.length >= loginMax ? wait(list, loginWindow, t) : 0;
    },
    loginFailed(ip) {
      const t = now();
      const list = recent(loginKey(ip), loginWindow, t);
      list.push(t);
      buckets.set(loginKey(ip), list);
    },
  };
}

// Die Adresse des Anfragenden. X-Forwarded-For gilt nur, wenn die direkte Gegenstelle der eingetragene Proxy ist;
// dann zählt der letzte Eintrag, den dieser Proxy selbst angehängt hat.
export function clientIp(req, trustedProxy = '') {
  const peer = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (trustedProxy && peer === trustedProxy) {
    const last = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim().replace(/^::ffff:/, '');
    if (net.isIP(last)) return last;
  }
  return peer;
}
