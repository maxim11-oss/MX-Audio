import net from 'node:net';
import { fail } from './store.js';

// Grenzen je Konto (Fenster in Millisekunden) und Eingabe-Aufbereitung. Alles nur im Arbeitsspeicher.

export const LIMITS = {
  requests: ['Anfragen', 120, 60_000],
  messages: ['Nachrichten', 20, 60_000],
  friendRequests: ['Freundschaftsanfragen', 10, 3_600_000],
  shares: ['Freigaben', 5, 3_600_000],
  uploads: ['Uploads', 300, 3_600_000],
  // Die alten Routen (Statistik, Pins, Bibliothek, Geräte, Last.fm …): großzügig, denn mehrere Geräte melden sich
  // regelmäßig. Die Wartenden (Long-Poll) zählen nicht mit.
  api: ['Anfragen (alt)', 600, 60_000],
  // fresh=1 umgeht den Zwischenspeicher und kostet Jellyfin mehrere Abfragen
  fresh: ['Frische Abfragen', 10, 60_000],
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

// Zeitlimits des HTTP-Servers. requestTimeout gilt für das Empfangen einer ganzen Anfrage: Ein 300-MB-Upload über
// eine langsame Leitung braucht länger als Nodes Standard (5 Minuten), die App erlaubt 15 Minuten.
export const SERVER_TIMEOUTS = { requestTimeout: 20 * 60_000, headersTimeout: 30_000, keepAliveTimeout: 5_000, maxConnections: 1000 };
export function hardenServer(server, overrides = {}) {
  const t = { ...SERVER_TIMEOUTS, ...Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined)) };
  server.requestTimeout = t.requestTimeout;
  server.headersTimeout = t.headersTimeout;
  server.keepAliveTimeout = t.keepAliveTimeout;
  server.maxConnections = t.maxConnections;
  return server;
}

// loginMax: falsche Anmeldungen je Adresse UND Zugang, bevor genau dieser Zugang von dieser Adresse aus gesperrt wird.
// Andere Zugänge (und damit alle gültigen Konten hinter derselben Adresse) bleiben unberührt.
export function createLimits({ now = Date.now, loginMax = 20, loginWindow = 10 * 60 * 1000 } = {}) {
  const buckets = new Map(); // Schlüssel → Zeitpunkte
  const recent = (key, window, t) => {
    const list = (buckets.get(key) || []).filter((at) => t - at < window);
    if (list.length) buckets.set(key, list);
    else buckets.delete(key);
    return list;
  };
  const wait = (list, window, t) => Math.max(1, Math.ceil((list[0] + window - t) / 1000));

  // Alte Einträge wegräumen, damit viele verschiedene Schlüssel den Speicher nicht füllen
  const prune = (t) => {
    if (buckets.size > 20000) for (const k of [...buckets.keys()]) recent(k, k.startsWith('login:') ? loginWindow : 3_600_000, t);
  };

  // Zählt einen Treffer; wirft 429 mit Retry-After, wenn das Fenster voll ist
  function enforce(key, [label, max, window]) {
    const t = now();
    const list = recent(`${label}:${key}`, window, t);
    if (list.length >= max) throw fail(429, 'Zu viele Anfragen, bitte kurz warten.', { retryAfter: wait(list, window, t) });
    list.push(t);
    buckets.set(`${label}:${key}`, list);
    prune(t);
  }

  // Fehlgeschlagene Anmeldungen je Adresse und Zugang (tokenKey: Hash des Zugangs, nie der Zugang selbst)
  const pairKeyOf = (ip, tokenKey) => `login:${ip}:${tokenKey}`;
  return {
    enforce,
    loginBlocked(ip, tokenKey = '') {
      const t = now();
      const pair = recent(pairKeyOf(ip, tokenKey), loginWindow, t);
      return pair.length >= loginMax ? wait(pair, loginWindow, t) : 0;
    },
    loginFailed(ip, tokenKey = '') {
      const t = now();
      const key = pairKeyOf(ip, tokenKey);
      const list = recent(key, loginWindow, t);
      list.push(t);
      buckets.set(key, list);
      prune(t);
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
