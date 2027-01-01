import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { dropBody } from './limits.js';

// Die öffentliche Seite eines geteilten Links (links.js), ohne Anmeldung und ohne JavaScript:
//   GET /l/<Kennung>            Seite mit Cover, Titel, Titelliste und Suchlinks zu YouTube, Spotify und Apple Music
//   GET /l/<Kennung>/cover.jpg  das gespeicherte Cover
// Alles andere unter /l, auch zurückgezogene und unbekannte Kennungen, bekommt dieselbe Antwort. Vom eigenen Server
// kommt keine Musik: Ob ein Titel bei einem Anbieter genau derselbe ist, weiß der Dienst nicht, deshalb nur Suchlinks.

export const isLinkPath = (pathname) => pathname === '/l' || pathname.startsWith('/l/');

const VISITS = ['Öffentliche Links', 120, 60_000]; // Seiten und Cover je Adresse

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const e = escapeHtml;

const PROVIDERS = [
  ['YouTube', (q) => `https://www.youtube.com/results?search_query=${q}`],
  ['Spotify', (q) => `https://open.spotify.com/search/${q}`],
  ['Apple Music', (q) => `https://music.apple.com/de/search?term=${q}`],
];
const listen = (title, artist) => {
  const query = encodeURIComponent(`${artist} ${title}`.trim());
  return `<p class="go">${PROVIDERS.map(([name, url]) => `<a href="${e(url(query))}" rel="noopener noreferrer">${name}</a>`).join('')}</p>`;
};

// Maße und Farben wie in der App (DESIGN.md): schwarzer Grund, oben die Coverfarbe, Knöpfe als Pillen
const CSS = `
*{box-sizing:border-box;margin:0}
html{background:#000;color:#fff;color-scheme:dark;-webkit-text-size-adjust:100%}
body{min-height:100vh;padding:max(28px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(28px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left));background:linear-gradient(var(--tint),#000 440px) no-repeat;font:15px/1.5 "Instrument Sans",system-ui,-apple-system,sans-serif}
main,footer{max-width:820px;margin:0 auto}
header{display:grid;justify-items:center;gap:22px;text-align:center}
header>div{min-width:0;max-width:100%}
.cover{display:block;width:min(72vw,300px);height:auto;aspect-ratio:1;object-fit:cover;border-radius:6px;box-shadow:0 12px 36px rgb(0 0 0/.45)}
.none{display:grid;place-items:center;background:#282828}
.none svg{width:34%}
h1{font-size:26px;line-height:1.2;letter-spacing:-.02em;overflow-wrap:anywhere}
.by{margin-top:6px;font-size:16px;overflow-wrap:anywhere}
.meta,.hint,small,.time,footer{color:#c6c6c6}
.meta{margin-top:2px;font-size:14px}
.go{display:flex;flex-wrap:wrap;gap:10px}
.go a{display:grid;place-items:center;flex:1 1 auto;min-height:44px;padding:0 18px;border:1px solid rgb(255 255 255/.1);border-radius:999px;background:#1f1f1f;color:#fff;font-weight:600;text-decoration:none;white-space:nowrap}
.on{margin:26px 0 10px;font-size:14px;color:#c6c6c6;text-align:center}
.hint{margin:26px 0 6px;font-size:14px}
ol{margin:22px 0 0;padding:0;list-style:none}
.hint+ol{margin-top:0}
summary{display:grid;grid-template-columns:26px minmax(0,1fr) auto;align-items:center;gap:12px;min-height:56px;padding:6px 0;cursor:pointer;list-style:none;border-radius:4px}
summary::-webkit-details-marker{display:none}
summary b,summary small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
summary b{font-weight:500}
small{font-size:13px}
.nr{color:#c6c6c6;text-align:right}
.nr,.time{font-size:14px;font-variant-numeric:tabular-nums}
details[open] b{white-space:normal;overflow-wrap:anywhere}
details .go{padding:4px 0 14px 38px}
details .go a{flex:0 1 auto;padding:0 15px;font-size:14px}
.more{padding:14px 0 0 38px;color:#c6c6c6}
footer{display:flex;align-items:center;justify-content:center;gap:8px;padding-top:40px;font-size:13px}
footer svg{width:20px}
a:focus-visible,summary:focus-visible{outline:2px solid #1ed760;outline-offset:2px}
@media(hover:hover){.go a:hover{background:#2a2a2a}summary:hover{background:#1a1a1a}}
@media(min-width:761px){
body{padding-top:56px}
header{grid-template-columns:232px minmax(0,1fr);align-items:end;justify-items:start;gap:28px;text-align:left}
.cover{width:232px}
h1{font-size:40px}
.on{text-align:left}
footer{justify-content:flex-start}
.go a{flex:0 0 auto}
summary{padding:6px 12px}
details .go{padding-left:50px}
.more{padding-left:50px}
}`;

const LOGO = '<svg viewBox="28 28 144 144" aria-hidden="true"><rect x="51" y="62" width="22" height="76" rx="11" fill="#fff"/><rect x="89" y="103.800" width="22" height="34.200" rx="11" fill="#fff"/><rect x="127" y="62" width="22" height="76" rx="11" fill="#fff"/></svg>';
// Ohne eigenes Symbol holte der Browser /favicon.ico von Jellyfin
const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="28 28 144 144"><rect x="28" y="28" width="144" height="144" rx="32" fill="#000"/><g fill="#fff"><rect x="51" y="62" width="22" height="76" rx="11"/><rect x="89" y="103.800" width="22" height="34.200" rx="11"/><rect x="127" y="62" width="22" height="76" rx="11"/></g></svg>')}`;

const KIND = { track: 'Song', album: 'Album', playlist: 'Playlist' };
const timeOf = (ms) => (ms ? `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}` : '');

function documentOf({ title, head = '', body, tint }) {
  const css = `:root{--tint:${/^#[0-9a-f]{6}$/.test(tint || '') ? tint : '#282828'}}${CSS}`;
  const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${e(title)}</title>
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#000000">
<meta name="format-detection" content="telephone=no">
${head}<link rel="icon" href="${ICON}">
<style>${css}</style>
</head>
<body>
${body}
<footer>${LOGO}<span>Geteilt aus MX Audio</span></footer>
</body>
</html>
`;
  const csp = `default-src 'none'; img-src 'self' data:; style-src 'sha256-${crypto.createHash('sha256').update(css).digest('base64')}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return { html, csp };
}

// link: siehe read() in links.js; id steht schon in der Adresse, die der Besucher hat
export function linkDocument(id, link) {
  const count = link.tracks.length + link.more;
  const meta = [KIND[link.type], link.year, link.type !== 'track' && `${count} Titel`].filter(Boolean).join(' · ');
  const title = [link.title, link.artist].filter(Boolean).join(' · ');
  const tags = [
    ['og:site_name', 'MX Audio'],
    ['og:type', { track: 'music.song', album: 'music.album', playlist: 'music.playlist' }[link.type]],
    ['og:title', link.title],
    ['og:description', [link.artist, meta].filter(Boolean).join(' · ')],
    ['og:url', link.url],
    ['og:locale', 'de_DE'],
    ...(link.cover
      ? [
          ['og:image', `${link.url}/cover.jpg`],
          ['og:image:type', 'image/jpeg'],
          ['og:image:width', link.cover.width],
          ['og:image:height', link.cover.height],
          ['og:image:alt', `Cover: ${link.title}`],
        ]
      : []),
  ];
  const head = `${tags.map(([name, value]) => `<meta property="${name}" content="${e(value)}">\n`).join('')}<meta name="description" content="${e(title)}">\n<meta name="twitter:card" content="summary">\n`;
  const cover = link.cover ? `<img class="cover" src="${id}/cover.jpg" width="${link.cover.width}" height="${link.cover.height}" alt="">` : `<div class="cover none">${LOGO}</div>`;
  // Der Name einer Playlist findet bei den Anbietern nichts, dort hat jeder Titel seine eigenen Knöpfe
  const top = link.type === 'playlist' ? '<p class="hint">Tippe auf einen Titel, um ihn anzuhören.</p>' : `<p class="on">Anhören bei</p>${listen(link.title, link.artist)}`;
  const rows = link.tracks.map(([name, artist, ms], i) => `<li><details><summary><span class="nr">${i + 1}</span><span><b>${e(name)}</b>${artist && artist !== link.artist ? `<small>${e(artist)}</small>` : ''}</span><span class="time">${timeOf(ms)}</span></summary>${listen(name, artist)}</details></li>`);
  const list = rows.length ? `<ol>${rows.join('\n')}</ol>${link.more ? `<p class="more">und ${link.more} weitere Titel</p>` : ''}` : '';
  const body = `<main>
<header>${cover}<div><h1>${e(link.title)}</h1>${link.artist ? `<p class="by">${e(link.artist)}</p>` : ''}<p class="meta">${e(meta)}</p></div></header>
${top}
${list}
</main>`;
  return documentOf({ title, head, body, tint: link.tint });
}

const message = (title, line) => documentOf({ title, body: `<main><header><div class="cover none">${LOGO}</div><div><h1>${title}</h1><p class="by">${line}</p></div></header></main>` });
const GONE = message('Diesen Link gibt es nicht', 'Vielleicht wurde er zurückgezogen oder nicht vollständig kopiert.');
const BUSY = message('Gerade zu viele Aufrufe', 'Versuch es in einer Minute noch einmal.');
const BROKEN = message('Das hat nicht geklappt', 'Versuch es gleich noch einmal.');

// Ein Anschluss bekommt bei IPv6 ein ganzes /64: Die Begrenzung zählt dessen erste vier Gruppen
export function visitorKey(ip) {
  if (!ip.includes(':')) return ip;
  const [front, back] = ip.toLowerCase().split('::');
  const groups = front.split(':').filter(Boolean);
  const rest = back === undefined ? [] : back.split(':').filter(Boolean);
  while (back !== undefined && groups.length + rest.length < 8) groups.push('0');
  return [...groups, ...rest].slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':');
}

export function createLinkPages({ links, enforce, log = console }) {
  return function serve(req, res, pathname, ip) {
    const answer = (status, body, headers) => {
      dropBody(req, res, 2000);
      res.writeHead(status, {
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cross-Origin-Resource-Policy': 'same-origin',
        ...headers,
        'Content-Length': body.length,
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const page = (status, { html, csp }, headers = {}) => {
      const zip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      const body = zip ? gzipSync(html) : Buffer.from(html);
      answer(status, body, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp, 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...(zip && { 'Content-Encoding': 'gzip' }), ...headers });
    };
    try {
      enforce(`link:${visitorKey(ip)}`, VISITS);
      const [, id, file] = /^\/l\/([^/]+)(\/cover\.jpg)?$/.exec(pathname) || [];
      const link = id && ['GET', 'HEAD'].includes(req.method) ? links.read(id) : null;
      if (link && !file) return page(200, linkDocument(id, link));
      const cover = link && links.readCover(id);
      if (cover) return answer(200, cover, { 'Content-Type': 'image/jpeg', 'Content-Security-Policy': "default-src 'none'", 'Cache-Control': 'private, max-age=300' });
      page(404, GONE);
    } catch (err) {
      if (err.status === 429) return page(429, BUSY, { 'Retry-After': String(err.retryAfter) });
      // Der Grund steht nur im Protokoll: Fehlertexte können Pfade und Adressen des Servers enthalten
      log.error(`Öffentlicher Link: ${err.message}`);
      page(500, BROKEN);
    }
  };
}
