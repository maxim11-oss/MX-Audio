// Ist eine Adresse von außen erreichbar? Gebraucht von der App (server/social.js, server/friends.js) und vom Dienst
// (links.js): Ein öffentlicher Link mit einer Heimnetz-Adresse nützt niemandem und verrät sie nur.

// Adresse im Heimnetz: private IPv4-Bereiche, Loopback, lokales IPv6, Namen ohne Punkt oder auf .local/.lan/.home.arpa/.internal
export function isLanHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (host.includes(':')) return host === '::1' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host);
  return !host.includes('.') || /\.(local|lan|home\.arpa|internal)$/.test(host);
}

// Auch nicht öffentlich, aber kein Heimnetz im Sinn von isLanHost: 0.0.0.0, 100.64/10 (VPN wie Tailscale), IPv4 in
// IPv6-Schreibweise, Namen des Routers
const isHidden = (host) => /^0\./.test(host) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(host) || /^\[::/.test(host) || /(^|\.)fritz\.box$|\.(localhost|home|localdomain)$/.test(host);

// Die Jellyfin-Adresse als Anfang eines öffentlichen Links (ohne Schrägstrich am Ende) oder null
export function publicAddress(value) {
  const text = String(value ?? '').trim();
  if (text.length > 300 || !URL.canParse(text)) return null;
  const url = new URL(text);
  const host = url.hostname.replace(/\.$/, '');
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) return null;
  if (isLanHost(host) || isHidden(host)) return null;
  return (url.origin + url.pathname).replace(/\/+$/, '');
}
