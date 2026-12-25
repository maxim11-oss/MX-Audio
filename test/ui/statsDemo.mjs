// Demo-Daten für Bilder der Statistik (statsShots.mjs, statsMotion.mjs): ein glaubwürdiger Hörer mit erfundenen Künstlern
// und gezeichneten Covern, dazu drei Freunde. Rechnet mit denselben Feldern wie GET /music/stats und /music/friends.
// Kein Teil von npm test, keine echten Hördaten.
import { newDevice } from './dnaProbe.mjs';

// Der Tag auf den Bildern: standardmäßig zwei Tage zurück, damit eine angebrochene Woche zu sehen ist
export const SHIFT = Number(process.env.DAY_SHIFT ?? -2) * 86400000;
const today = () => new Date(Date.now() + SHIFT);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const id = (kind, n) => `${kind}${n.toString(16).padStart(2, '0')}`.padEnd(32, '0');

const ARTISTS = ['Nordlicht', 'Mara Voss', 'Kupferstadt', 'Die Stille Post', 'Okto & Ida', 'Halbmond', 'Jonas Reuter', 'Veranda', 'Glasfaser', 'Pelle Sand'];
const ALBUMS = [['Polarnacht', 0], ['Zimmer mit Aussicht', 1], ['Rost', 2], ['Von Hand zu Hand', 3], ['Acht Arme', 4], ['Ebbe', 5], ['Lange Wege', 6], ['Sommer auf Holz', 7], ['Lichtgeschwindigkeit', 8], ['Treibgut', 9], ['Kälteste Woche', 0], ['Leise Türen', 1]];
const TRACKS = [['Tromsø', 0], ['Fensterplatz', 1], ['Kesselhaus', 2], ['Nordwärts, bis nichts mehr kommt', 0], ['Flüstern', 3], ['Tinte', 4], ['Springflut', 5], ['A7', 6], ['Dielen', 7], ['Leise Türen', 11], ['Latenz', 8], ['Boje', 9]];
const COLORS = ['#1f5f7a', '#b4543a', '#c98a2b', '#5a6b4d', '#6a4a8c', '#2d4f9e', '#7a3b46', '#a8763e', '#2a8a80', '#3f5566', '#30466b', '#8f4a5e'];
const INK = ['#d9f0ef', '#ffe3cf', '#2a1405', '#e9e3cf', '#f3c6d8', '#ffd76a', '#f0c9a8', '#23303b', '#0c2422', '#e8b04a', '#bfe0ff', '#ffd9c2'];

// Gezeichnete Cover: je Album ein anderes einfaches Motiv
function coverSvg(n) {
  const a = COLORS[n % 12];
  const b = INK[n % 12];
  const art = [
    `<path d="M0 220 90 120 150 190 210 90 300 210V300H0Z" fill="${b}"/><circle cx="225" cy="60" r="20" fill="${b}"/>`,
    `<rect x="70" y="50" width="160" height="200" fill="${b}"/><path d="M150 50V250M70 150H230" stroke="${a}" stroke-width="12"/>`,
    `<g fill="${b}">${[0, 1, 2, 3, 4].map((i) => `<rect x="${30 + i * 50}" y="${200 - i * 34}" width="34" height="${100 + i * 34}"/>`).join('')}</g>`,
    `<circle cx="110" cy="150" r="70" fill="${b}"/><circle cx="190" cy="150" r="70" fill="none" stroke="${b}" stroke-width="12"/>`,
    `<g stroke="${b}" stroke-width="16" fill="none" stroke-linecap="round">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<path d="M150 130Q${40 + i * 32} 200 ${20 + i * 37} 280"/>`).join('')}</g><circle cx="150" cy="110" r="52" fill="${b}"/>`,
    `<path d="M190 60a95 95 0 1 0 0 180a75 75 0 1 1 0-180Z" fill="${b}"/>`,
    `<path d="M120 300 145 100h10l25 200Z" fill="${b}"/><path d="M0 100H300" stroke="${b}" stroke-width="6"/>`,
    `<g fill="${b}">${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="0" y="${20 + i * 48}" width="${300 - i * 34}" height="22"/>`).join('')}</g>`,
    `<g stroke="${b}" stroke-width="7">${Array.from({ length: 16 }, (_, i) => `<path d="M150 150 ${150 + 190 * Math.cos((i * Math.PI) / 8)} ${150 + 190 * Math.sin((i * Math.PI) / 8)}"/>`).join('')}</g><circle cx="150" cy="150" r="44" fill="${a}"/>`,
    `<path d="M0 190Q75 150 150 190T300 190V300H0Z" fill="${b}"/><circle cx="150" cy="120" r="34" fill="${b}"/>`,
    `<g fill="${b}">${Array.from({ length: 7 }, (_, i) => `<circle cx="${40 + i * 37}" cy="150" r="${6 + i * 4}"/>`).join('')}</g>`,
    `<path d="M95 40h110v220H95Z" fill="none" stroke="${b}" stroke-width="12"/><circle cx="180" cy="155" r="9" fill="${b}"/>`,
  ][n % 12];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="${a}"/>${art}</svg>`;
}
// Künstlerbild: Kopf und Schultern im Gegenlicht
const faceSvg = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="${INK[(n * 5 + 1) % 12]}"/><circle cx="${210 - n * 9}" cy="90" r="110" fill="${COLORS[(n * 7 + 3) % 12]}"/><path d="M45 300q8-92 105-92t105 92Z" fill="#15171b"/><ellipse cx="150" cy="${138 + (n % 3) * 4}" rx="${46 + (n % 4) * 3}" ry="60" fill="#23262c"/></svg>`;

const PICTURES = Object.fromEntries([...ALBUMS.map((_, i) => [id('b', i), coverSvg(i)]), ...ARTISTS.map((_, i) => [id('a', i), faceSvg(i)])]);

const item = (i) => {
  const [name, album] = TRACKS[i];
  const [title, artist] = ALBUMS[album];
  return { Id: id('c', i), Name: name, Type: 'Audio', Artists: [ARTISTS[artist]], AlbumArtist: ARTISTS[artist], AlbumId: id('b', album), Album: title, AlbumPrimaryImageTag: 'x', RunTimeTicks: (178 + i * 13) * 1e7, ArtistItems: [{ Id: id('a', artist), Name: ARTISTS[artist] }], AlbumArtists: [{ Id: id('a', artist), Name: ARTISTS[artist] }], ImageTags: {}, UserData: { PlayCount: 5, IsFavorite: i % 4 === 0 } };
};

// Sekunden eines Tages: Wochenende mehr, dazwischen stille Tage. Aus dem Datum, damit jeder Zeitraum dieselben Tage sieht
function secondsOn(date) {
  const n = Math.floor(date.getTime() / 86400000);
  const noise = ((n * 7919) % 97) / 97;
  if (noise < 0.07) return 0;
  const weekend = date.getDay() % 6 === 0 ? 1.7 : 1;
  const season = 1 + 0.45 * Math.sin(n / 38);
  return Math.round((2100 + noise * 6900) * weekend * season);
}

export function demoStats(range, { thin = false } = {}) {
  const now = today();
  const first = { 7: () => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7), 12), month: () => new Date(now.getFullYear(), now.getMonth(), 1, 12), year: () => new Date(now.getFullYear(), 0, 1, 12), 90: () => new Date(now.getTime() - 89 * 86400000), lastWeek: () => new Date(now.getTime() - 9 * 86400000) }[range]?.() || new Date(2024, 8, 14, 12);
  const perDay = [];
  for (let day = first; day <= now; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 12)) {
    const seconds = secondsOn(day);
    if (seconds) perDay.push({ date: iso(day), seconds, plays: Math.max(1, Math.round(seconds / 206)) });
  }
  if (thin) perDay.splice(0, perDay.length, { date: iso(now), seconds: 1260, plays: 6 });
  const seconds = perDay.reduce((n, d) => n + d.seconds, 0);
  const plays = perDay.reduce((n, d) => n + d.plays, 0);
  const share = (i, k) => Math.max(1, Math.round((plays * k) / (i + 1.6) ** 0.9));
  const heat = [];
  for (let weekday = 0; weekday < 7; weekday++)
    for (let hour = 0; hour < 24; hour++) {
      const evening = Math.exp(-((hour - 20) ** 2) / 14);
      const way = weekday % 6 ? Math.exp(-((hour - 7.5) ** 2) / 2) * 0.8 : Math.exp(-((hour - 14) ** 2) / 18) * 0.9;
      const value = (evening + way) * (0.6 + ((weekday * 31 + hour * 17) % 10) / 14);
      if (value > 0.09 && (!thin || (weekday === now.getDay() && hour === 20))) heat.push({ weekday, hour, seconds: Math.round((seconds / 34) * value) });
    }
  const cut = (list) => (thin ? list.slice(0, 2) : list);
  return {
    range, days: { 7: 7, month: 30, year: 365, 90: 90 }[range] || null, plays, seconds, tracks: thin ? 4 : Math.round(plays * 0.42), activeDays: perDay.length, since: range === 'all' ? '2024-09-14' : null, perDay, heat,
    topTracks: cut(TRACKS.map((_, i) => ({ item: item(i), plays: share(i, 0.09) }))),
    topArtists: cut(ARTISTS.map((name, i) => ({ id: id('a', i), name, plays: share(i, 0.27), seconds: share(i, 0.27) * 206, hasImage: true }))),
    topAlbums: cut(ALBUMS.map(([name, artist], i) => ({ id: id('b', i), name, artist: ARTISTS[artist], plays: share(i, 0.17), seconds: share(i, 0.17) * 206, hasImage: true }))),
  };
}

const PEOPLE = [['alice', 1, true], ['Jule', 0.82], ['Tamer', 0.55], ['Ole', 0.21]];
export function demoFriends(range) {
  const own = demoStats(range);
  const uid = (i) => id('f', i);
  const users = PEOPLE.map(([name, k, me], i) => ({
    id: uid(i), name, me: Boolean(me), plays: Math.round(own.plays * k), seconds: Math.round(own.seconds * k), tracks: Math.round(own.tracks * k), activeDays: 5,
    topArtists: [i, i + 2, i + 4].map((n, r) => ({ id: id('a', n), name: ARTISTS[n], plays: Math.round(own.plays * k * (0.2 - r * 0.05)) })),
    now: i ? { playing: i === 1, paused: false, secondsAgo: i * 2600, item: { id: id('c', i + 2), name: TRACKS[i + 2][0], artist: ARTISTS[ALBUMS[TRACKS[i + 2][1]][1]], albumId: id('b', TRACKS[i + 2][1]), hasImage: true } } : null,
    match: me ? null : [0, 78, 61, 34][i],
    shared: me ? null : { artists: [0, 2, 5, 7].slice(0, 5 - i).map((n) => ({ id: id('a', n), name: ARTISTS[n], mine: 30 - n, theirs: 22 - n })).concat(i === 1 ? [{ id: id('9', 1), name: 'Nordlicht/Mara Voss', mine: 3, theirs: 2 }, { id: id('9', 2), name: 'Kupferstadt Feat. Pelle Sand', mine: 2, theirs: 2 }] : []), tracks: [0, 2, 6].slice(0, 4 - i).map((n) => ({ id: id('c', n), name: TRACKS[n][0], artist: ARTISTS[ALBUMS[TRACKS[n][1]][1]], albumId: id('b', TRACKS[n][1]), hasImage: true, mine: 12 - n, theirs: 9 - n })) },
  }));
  const listeners = (plays, n) => {
    const who = users.slice(0, 2 + (n % 3));
    return who.map((u, i) => ({ id: u.id, name: u.name, plays: Math.max(1, Math.round((plays * (who.length - i)) / ((who.length * (who.length + 1)) / 2))) }));
  };
  const all = (list) => list.map((e, i) => ({ ...e, plays: Math.round(e.plays * 2.4), ...(e.seconds && { seconds: Math.round(e.seconds * 2.4) }), listeners: listeners(Math.round(e.plays * 2.4), i) }));
  return {
    range, sharing: true, users,
    group: {
      plays: users.reduce((n, u) => n + u.plays, 0), seconds: users.reduce((n, u) => n + u.seconds, 0), tracks: Math.round(own.tracks * 1.7),
      top: all(own.topTracks.map(({ item: t, plays }) => ({ id: t.Id, name: t.Name, artist: t.Artists[0], albumId: t.AlbumId, hasImage: true, plays }))), artists: all(own.topArtists), albums: all(own.topAlbums),
    },
  };
}

// Vor dem ersten Skript: Datum verschieben und die gezeichneten Cover statt des Bilds vom Teststand einsetzen
const INJECT = `(() => {
  const shift = ${SHIFT};
  const Real = Date;
  class Shifted extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } }
  window.Date = Shifted;
  const svg = ${JSON.stringify(PICTURES)};
  const swap = (url) => { const m = /Items\\/([0-9a-f]{32})\\/Images/.exec(String(url)); return m && svg[m[1]] ? 'data:image/svg+xml,' + encodeURIComponent(svg[m[1]]) : url; };
  const own = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...own, set(v) { own.set.call(this, swap(v)); } });
  const set = Element.prototype.setAttribute;
  HTMLImageElement.prototype.setAttribute = function (n, v) { return set.call(this, n, n === 'src' ? swap(v) : v); };
})();`;

// mode: ok | thin | empty | error | hang; page.demo.delay: Antwortzeit in ms
export async function demoDevice(browser, stack, name, view) {
  const page = await newDevice(browser, stack, name, { cpu: 1, ...view });
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
  page.demo = { mode: 'ok', delay: 0, lastfm: false };
  const rangeOf = (url) => new URL(url).searchParams.get('range');
  await page.fake('*/api/music/stats*', (url) => {
    const { mode, delay } = page.demo;
    if (mode === 'error') return { raw: true, status: 502, body: { error: 'Jellyfin ist gerade nicht erreichbar.' } };
    if (mode === 'hang') return { raw: true, delay: null };
    const body = mode === 'empty' ? { ...demoStats(rangeOf(url)), plays: 0, seconds: 0, tracks: 0, activeDays: 0, perDay: [], heat: [], topTracks: [], topArtists: [], topAlbums: [] } : demoStats(rangeOf(url), { thin: mode === 'thin' });
    return { raw: true, body, delay };
  });
  await page.fake('*/api/music/friends?*', (url) => {
    const { mode, delay } = page.demo;
    if (mode === 'error') return { raw: true, status: 502, body: { error: 'Jellyfin ist gerade nicht erreichbar.' } };
    return mode === 'hang' ? { raw: true, delay: null } : { raw: true, body: demoFriends(rangeOf(url)), delay };
  });
  await page.fake('*/api/music/jf/Items?*ids=*', (url) => {
    const ids = (new URL(url).searchParams.get('ids') || '').split(',');
    const items = ids.map((x) => TRACKS.findIndex((_, i) => id('c', i) === x)).filter((i) => i >= 0).map(item);
    return items.length ? { Items: items, TotalRecordCount: items.length } : { pass: true };
  });
  await page.fake('*/api/lastfm/status*', () => (page.demo.lastfm ? { connected: true, username: 'testfm' } : { connected: false }));
  await page.fake('*/api/lastfm/overview*', () => ({ artists: [], tracks: [], albums: [], plays: 0, recent: [], totals: {}, scrobbles: 41200 }));
  await page.fake('*/api/lastfm/weeks*', () => ({ weeks: [] }));
  return page;
}

export const RANGE_NAMES = { 7: 'Woche', month: 'Monat', year: 'Jahr', all: 'Alles' };
export async function pick(page, range) {
  await page.eval(`document.querySelector('.page-wrap').scrollTop = 0`);
  await page.click('.stats .stat-range');
  await new Promise((r) => setTimeout(r, 500));
  await page.click(`js:[...document.querySelectorAll('button.view-choice')].find((b) => b.innerText.trim() === ${JSON.stringify(RANGE_NAMES[range])})`);
}
export const tab = (page, name) => page.click(`js:[...document.querySelectorAll('.stat-tabs button')].find((b) => b.innerText.trim() === ${JSON.stringify(name)})`);
