// Anmeldung: aus dem, was jemand ins Adressfeld tippt oder einfügt, die Adressen zum Ausprobieren machen, und aus
// einem Fehler einen Satz, der sagt, was zu tun ist. Ohne React und Browser, damit Tests es direkt laden können.

import { isLanHost } from '../../social/linkAddress.js';

// „http://pc:8096/web/index.html#!/home“ (aus dem Browser kopiert) → „http://pc:8096“; ein Unterordner davor bleibt.
// Leer, wenn keine Adresse übrig bleibt.
export function cleanAddress(text) {
  const typed = String(text || '').trim();
  const scheme = /^https?:\/\//i.exec(typed)?.[0].toLowerCase() || '';
  const rest = typed
    .slice(scheme.length)
    .replace(/[?#].*$/, '')
    .replace(/\/web(\/.*)?$/i, '')
    .replace(/\/+$/, '');
  if (!rest || /[\s\\@]|^[/:.]|:\/\//.test(rest) || !URL.canParse(`http://${rest}`)) return '';
  return scheme + rest;
}

// Namen, die es nur im Heimnetz gibt, und Adressen im VPN (100.64/10, etwa Tailscale); dort läuft Jellyfin ohne https
const HOME = /\.(localhost|home|intranet|localdomain|fritz\.box)$|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/i;

// Adressen in der Reihenfolge, in der sie versucht werden. Steht http(s):// davor, gilt genau das Eingegebene. Fehlt es,
// ergänzt die App, was meistens fehlt: im Heimnetz den Port 8096, im Internet das https. Dort nie von selbst http: Name und
// Passwort gingen sonst unverschlüsselt hinaus. Wer das will, tippt http:// davor.
export function addressesToTry(text) {
  const address = cleanAddress(text);
  if (!address) return [];
  if (/^https?:/.test(address)) return [address];
  const plain = `http://${address}`;
  const { hostname } = new URL(plain);
  const host = address.split('/')[0];
  const hasPort = /:\d+$/.test(host);
  if (!isLanHost(hostname) && !HOME.test(hostname)) return [`https://${address}`];
  return hasPort ? [plain] : [`http://${host}:8096${address.slice(host.length)}`, plain];
}

// Lohnt sich die nächste Adresse noch? Hat Jellyfin selbst geantwortet (Passwort falsch), ist die Adresse richtig.
export const wrongPlace = (err) => !(err?.status === 401 || err?.status === 400 || /Fehler (403|429|5\d\d)\b/.test(err?.message || ''));

// { field: welches Feld man ändern sollte (oder null), text, hint }
export function connectTrouble(err, address = '') {
  const message = String(err?.message || '');
  const where = address.replace(/^https?:\/\//, '');
  if (err?.status === 401) return { field: 'password', text: 'Benutzername oder Passwort stimmen nicht.', hint: 'Beim Passwort zählen Groß- und Kleinbuchstaben.' };
  if (err?.status === 400) return { field: 'server', text: message, hint: '' };
  const code = Number(/Jellyfin meldet Fehler (\d+)/.exec(message)?.[1]);
  if (code === 403) return { field: 'username', text: 'Dieses Konto darf sich hier nicht anmelden.', hint: 'Frag die Person, die den Server betreibt.' };
  if (code === 429) return { field: null, text: 'Zu viele Versuche hintereinander.', hint: 'Warte kurz und versuch es dann noch einmal.' };
  if (code >= 500) return { field: null, text: 'Der Server ist da, aber Jellyfin antwortet noch nicht.', hint: 'Vielleicht startet es gerade. Versuch es in einer Minute noch einmal.' };
  const noTls = /^https:/.test(address) ? ' Hat der Server kein https, tipp http:// davor. Dann geht dein Passwort unverschlüsselt durchs Internet.' : '';
  // Etwas anderes als Jellyfin: eine andere Seite (Fehler 404, 405) oder eine Antwort, die sich nicht lesen lässt (500 der App)
  if (code || err?.status === 500) return { field: 'server', text: `Unter ${where || 'dieser Adresse'} läuft kein Jellyfin.`, hint: `Prüf die Adresse. Am Ende steht meist :8096.${noTls}` };
  const reason = /nicht erreichbar \((.*)\)\.?$/.exec(message)?.[1];
  if (reason === undefined) return { field: null, text: message || 'Das hat nicht geklappt.', hint: '' };
  // „fetch failed“ sagt niemandem etwas; andere Gründe (Zertifikat, Zeitüberschreitung) helfen beim Eingrenzen
  const detail = /^(fetch failed|failed to fetch|load failed|unbekannt)$/i.test(reason) ? '' : ` (Grund: ${reason})`;
  return {
    field: 'server',
    text: `Der Server unter ${where || 'dieser Adresse'} antwortet nicht.`,
    hint: `Stimmt die Adresse, ist der Server an, und bist du im selben WLAN wie er?${detail}${noTls}`,
  };
}
