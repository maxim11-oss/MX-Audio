import { territory, summit, globe, producer, obsession } from './specialScenes.js';
import { count } from '../format.js';
import { mark, rect, smooth, times, W } from './draw.js';
import { burst, dust, fade, line } from './objects.js';
import { contours } from './contours.js';
import { intro, minutes, activity, tracks, artists, summary } from './annual.js';
import { album, clock, days, genre, opening, portrait, streak, topTitle } from './instruments.js';

export { W };
const EXPORT_HEIGHT = 1920;
const names = (entries) => entries.map((e) => [e.name, times(e.plays), e.sub, e.time?.replace(/\.$/, '')].filter(Boolean).join(', ')).join('. ');
const lists = (i) => [i.artists.length && 'Künstler: ' + names(i.artists), i.tracks.length && 'Titel: ' + names(i.tracks)].filter(Boolean).join('. ');

// Eine Beschreibung für Spieler, Vorlesetext und Export. Ohne Daten entfällt die ganze Szene.
const cards = {
  intro: { name: 'Auftakt', text: (i) => `${i.title}. ${i.dateText}` },
  minutes: { name: 'Minuten', has: (i) => i.minutes > 0,
    text: (i) => [i.minutesLead, i.minutesText + ' ' + i.unit, i.minutes >= 60 && i.timeText, i.songsText || i.playsText].filter(Boolean).join('. ') },
  days: { name: 'Hörtage', has: (i) => i.days, text: ({ days }) => `Dein stärkster Hörtag: ${days.label}, ${days.duration} Musik.` },
  track: { name: 'Top-Titel', has: (i) => i.tracks.length, text: (i) => `${i.songLead}: ${names(i.tracks)}` },
  album: { name: 'Top-Album', has: (i) => i.album, text: (i) => [i.albumLead, i.album.name, i.album.artist, times(i.album.plays)].filter(Boolean).join(', ') },
  clock: { name: 'Hörzeiten', has: (i) => i.hours.some(Boolean), text: (i) => `${i.listenerLead} ${i.listener}. ${i.peakText}.` },
  artist: { name: 'Top-Künstler', has: (i) => i.artists.length, text: (i) => `${i.artistLead}: ${names(i.artists)}` },
  activity: { name: 'Hörtage', has: (i) => i.activeDays > 1 && i.best && i.daily.length,
    text: (i) => `Musik an ${i.activeDays} Tagen. ${i.best.lead}: ${i.best.text}` },
  streak: { name: 'Hörserie', has: (i) => i.streak, text: ({ streak }) => `${streak.lead}: ${streak.length} Tage in Folge, ${streak.from} bis ${streak.to}` },
  rhythm: { name: 'Wochentag', has: (i) => i.weekday, text: ({ weekday }) => `${weekday.lead}: ${weekday.label}. ${weekday.text}. ${weekday.month}` },
  genre: { name: 'Top-Genre', has: (i) => i.genre, text: (i) => i.genreLead + ': ' + i.genre },
  obsession: { name: 'Besessenheit', has: (i) => i.obsession,
    text: ({ obsession: o }) => `Besessenheit. ${o.name}, ${o.artist}. ${times(o.plays)} an einem Tag, am ${o.day}.` },
  summit: { name: 'Gipfeltreffen', has: (i) => i.summit,
    text: ({ summit: s }) => `Gipfeltreffen am ${s.day}. ${s.group} insgesamt ${s.time} Musik. Euer stärkster gemeinsamer Tag.` },
  territory: { name: 'Dein Revier', has: (i) => i.territory,
    text: ({ territory: a }) => `${a.name} ist dein Revier. ${a.percent} aller Wiedergaben kommen von dir.` },
  producer: { name: 'Die geheime Hand', has: (i) => i.producer,
    text: ({ producer: p }) => `Die geheime Hand. ${p.name} war an der Produktion von ${p.detail} beteiligt.` },
  server: { name: 'Unser Server', has: (i) => i.server,
    text: ({ server: s }) => `Unser Server. ${s.group} insgesamt ${s.time} Musik, ${count(s.tracks)} Titel, ${count(s.artists)} Künstler.` },
  summary: { name: 'Übersicht',
    text: (i) => `${i.posterTitle || i.title}. ${i.dateText}. ${i.minutes ? i.minutesText + ' ' + i.unit : 'Unter einer Minute'}. ${lists(i)}` },
};

// Höhenstufen von außen nach innen. Die erste Farbe gehört auch der Schrift.
function scene(id, shape, draw, settle, hold, colors) {
  const [ink, ...bands] = colors.split(' ').map((s) => '#' + s);
  return { id, ...cards[id], shape, draw, settle, hold, motion: settle + hold, ink, ramp: ['#121216', ...bands] };
}
const repeat = scene('obsession', 14, obsession, 2.1, 1.9, 'ffaed4 3c1942 973294 ef4177 ff824d ffde78 fffbaa');
const peak = scene('summit', 15, summit, 2.1, 2, 'ffd797 302046 7446a7 d44381 ff8150 fffd9c');
export const programs = {
  week: [
    scene('intro', 6, opening, 1.4, 1.2, 'caffb1 193334 126d76 24e9c2 cdffa6 b4fe59 299048 6183ec bbdfff'),
    scene('minutes', 1, minutes, 2, 1.6, '9cf6dd 282649 5349ec caafff 64e7fa 145da1 14cfa6 a9ff86 fffff2'),
    scene('days', 8, days, 1.9, 1.7, 'ffb893 391e34 a63568 ff646b ffe29b ff964c de417a a254dc fff0cd'),
    scene('track', 2, topTitle, 1.6, 2, 'c4bfff 382767 755eff aa90ff ffbfea ff9184 ffffbe d9f986 5ae6db'),
    repeat,
    scene('album', 9, album, 1.7, 1.8, 'beff92 1c3e33 357931 88cb3e d9fe8c 359f83 43ffe8 c2e1ff 7185f1'),
    scene('clock', 10, clock, 2.1, 1.8, 'ffe494 35243e 8045c8 ca82ff ff4f87 ff9940 fff6ce fbb75d'),
    scene('artist', 11, portrait, 1.8, 2.1, 'a8f3ff 152a49 3854c6 4cafff bbf8ff 50edc1 147765 a5f88d e7ffc3'),
    scene('summary', 5, summary, 1.7, 1.6, 'caffb1 1a3634 16856d 65f8bb cfffaa 9aff39 36ac7c 6379f9 b5e5ff'),
  ],
  month: [
    scene('intro', 7, opening, 2.1, 1.5, 'ffc1ed 38214c 7646c0 b791ff fa99d8 ff718f ffce85 fcf5c4 b5ebff 5a94fd'),
    scene('minutes', 1, minutes, 2.6, 1.9, 'ffbdd9 3c1b49 9e337b f476a7 ffb594 fcf8b5 ff8297 833cce 7a94ff eefcff'),
    scene('days', 8, days, 2.3, 2.3, 'a3eaff 182747 4154ba 51b3ec b8ffeb 23c7b4 7562ff ccbaff e7ffff'),
    scene('track', 2, topTitle, 2.1, 2.3, 'ffdb9c 472130 b0436a f97778 ff9e41 fff9c6 dafa87 689d3f 45ddc1'),
    repeat,
    scene('album', 9, album, 2.1, 2.2, 'efbfff 282143 8944c4 d59ffd ffb4ca ff7165 c84895 ffc884 fffff1'),
    peak,
    scene('clock', 10, clock, 2.6, 2.1, 'a9c7ff 212450 433cbd 8387ff b4edff 2fc5b6 8957df ffaacf ffeeda'),
    scene('artist', 11, portrait, 2.1, 2.5, 'ffd5a5 43243b 8b3840 ff8757 ffe9a6 e76584 b576fb 8fafff fffbdb'),
    scene('summary', 5, summary, 2, 2, 'ffbfe8 38204e 7848bd a69fff ff9add ff6185 ffd4a5 fff6c7 b5eeff 819bff'),
  ],
  year: [
    scene('intro', 0, intro, 3.2, 1.3, 'c6e7ff 2b244a 5949c8 928aff 9ee7ff 789656 394f13 90b94e d4f8e6 fff5ce ffba58'),
    scene('minutes', 1, minutes, 3.1, 2.1, 'ffb2a1 351e24 8c3942 ff7266 ff9282 74bd59 1ed57a 129dbf 3379e1 6bbcff c4edff'),
    scene('activity', 4, activity, 3, 2.2, 'fff3ae 392323 973446 ef5e40 ff9650 fff6b4 b2eaff 7288f6 654cc5 222848'),
    scene('track', 2, tracks, 5.9, 3.1, 'c8c2ff 252044 5137af 726dfe a7d5ff 94cc9c 536d1c a8cd74 edffe8 ffe999 ffb853'),
    repeat,
    scene('streak', 12, streak, 2.9, 2.1, '9fffe0 0b3e40 00947f 44eec3 bcff89 efffb6 5ecab8 4a67e7 9184ff fbf8ce'),
    scene('album', 9, album, 2.4, 2.6, 'ffd09b 441d27 932442 ef4557 ff8349 fff8ac eeb46c d73f75 893ec4 a8c5ff'),
    scene('producer', 16, producer, 2.25, 2.15, 'e2baff 322348 7343ba b479ff 9cefff ffffe7 f69ed2'),
    scene('rhythm', 8, days, 2.6, 2.5, 'bae5ff 23214c 4838b2 907dff 92caff d0fffb 4cb6fc 504ce1 db91f8 fff2dc'),
    peak,
    scene('genre', 13, genre, 2.4, 2.3, 'ffb2db 481e3c bb376b ff8095 ffc790 ffffc8 bacc6a 49d5a5 4c8cff deccff'),
    scene('artist', 3, artists, 6.9, 2.1, 'cdc7ff 221f37 3a336c 584ac8 8b86fd 8bc8ff b6edff edceff fff3ca'),
    scene('territory', 17, territory, 2, 1.95, 'abffbc 13342d 14665d 59ac94 d7fba0 53e99d'),
    scene('server', 18, globe, 2.1, 2.1, 'a3eaff 1b2850 3c49ae 907aff 8cddff c5fffa'),
    scene('summary', 5, summary, 2.1, 2.4, 'a0f4e3 232349 5e48bd 9691ff ff796e ff9da1 998bff a0b2ff f3faff 93fff1 28cbbe'),
  ],
};

export function entryStyle(kind) {
  const { ramp, ink } = programs[kind][0];
  const band = ramp.concat(ramp.slice().reverse()).join(',');
  return { color: ink, '--field': `radial-gradient(ellipse 69% 91% at 93% 69%, ${band}, transparent)` };
}

export function scenesFor(info) {
  return programs[info.kind].filter((s) => !s.has || s.has(info)).map((s) => {
    if (info.kind !== 'year') return s;
    if (s.id === 'track' && info.tracks.length === 1) return { ...s, settle: 2, hold: 2.5, motion: 4.5 };
    if (s.id === 'artist' && info.artists.length === 1) return { ...s, settle: 3, hold: 2.5, motion: 5.5 };
    return s;
  });
}

export function stageLayout({ width, H, top, bottom }) {
  const y = top + 23;
  return { top: y, h: Math.max(100, H - y - Math.max(bottom + 18, width > H ? 52 : 75)) };
}

export const transitionDuration = (info) => info.kind === 'week' ? .58 : .82;

// Der Höhepunkt jeder Szene in Sekunden: Dann läuft die Druckwelle los, Funken fliegen und das Motiv federt kurz.
const hits = {
  week: { intro: .85, minutes: 1.75, days: 1.35, track: 1.05, obsession: 2.1, album: .95, clock: 1.75, artist: 1.05, summary: .8 },
  month: { intro: 1.1, minutes: 2.35, days: 1.6, track: 1.25, obsession: 2.1, album: 1.2, summit: 2.05, clock: 1.8, artist: 1.25, summary: .9 },
  year: { intro: 1.05, minutes: 2.8, activity: 2.6, track: 3.8, obsession: 2.1, streak: 2.45, album: 1.2, producer: 1.8, rhythm: 1.55, summit: 2.05, genre: 1, artist: 1.9, territory: 1.75, server: 1.85, summary: .95 },
};
const middle = new Set(['minutes', 'streak', 'genre']);
const right = new Set(['producer', 'server', 'artist']);
function hitOf({ info, w, H, h, top, wide, t }, { id }) {
  const age = t - (hits[info.kind][id] ?? Infinity);
  if (middle.has(id)) return { age, x: w / 2, y: H / 2, r: Math.min(w, H) * .62 };
  const start = id === 'intro' && info.kind === 'year';
  return {
    age, r: Math.min(w * (wide ? .23 : .43), H * .24),
    x: w * (wide ? right.has(id) || start ? .725 : .28 : .5),
    y: wide ? H * .5 : id === 'artist' && info.kind === 'year' ? top + h * .584 : top + h * .32,
  };
}

export function paint(f, scene, before) {
  const { ctx, info, width: w, H } = f;
  const t = Math.min(f.t, scene.motion);
  const frame = { ...f, w, wide: w > H, ...stageLayout(f), t };
  const hit = frame.hit = hitOf(frame, scene);
  const k = before ? smooth(f.t, 0, transitionDuration(info)) : 1;
  contours(frame, scene, k < 1 ? before : null, k);
  if (k < 1) fade(ctx, 1 - smooth(k, 0, .45), () => before.scene.draw({ ...frame, ...before.layout, t: before.t, ink: before.scene.ink }));
  fade(ctx, smooth(k, .44, .54), () => {
    dust(ctx, w, H, t, scene.ink);
    burst(ctx, hit.x, hit.y, hit.age, hit.r, [scene.ink, '#ffffff', ...scene.ramp.slice(-4)]);
    if (hit.age > 0 && hit.age < 1.1) {
      const zoom = 1 + .042 * Math.exp(-5.2 * hit.age) * Math.cos(17 * hit.age);
      ctx.translate(w / 2, H / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -H / 2);
    }
    scene.draw({ ...frame, ink: scene.ink });
  });
  return k < 1;
}

// Endbild ohne Bedienung. Der Chat bekommt immer das Hochformat.
export function still(canvas, scene, info, art, format = 'portrait') {
  const wide = format === 'landscape';
  canvas.width = wide ? EXPORT_HEIGHT : W;
  canvas.height = wide ? W : EXPORT_HEIGHT;
  const { width, height: H } = canvas;
  const ctx = canvas.getContext('2d', { alpha: false });
  paint({ ctx, width, H, t: scene.motion, top: 32, bottom: 106, info, art, exporting: true }, scene);
  const { ink, ramp } = scene;
  rect(ctx, ramp[0], 0, H - 94, width, 94);
  mark(ctx, 71, H - 52, 39, ink);
  line(ctx, 'MX Audio', 106, H - 52, 237, 40, ink, 750, 'left');
  if (scene.id !== 'intro') line(ctx, info.dateText, width - 52, H - 52, width - 420, 40, ink, 720, 'right');
  return canvas;
}
