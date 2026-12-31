// Vom Projektordner: node test/ui/rueckblickShots.mjs Zielordner [--bilder] [--ohne-gl]
// Vollständige Abläufe mit künstlichen Hörverläufen. Keine Verbindung zu einem Konto.
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { rolldown } from 'rolldown';
import { launchBrowser } from './browser.mjs';
import { yearInfo } from '../../web/src/wrapped/year.js';
import { storyInfo } from '../../web/src/wrapped/info.js';
import { recapDays } from '../../web/src/pages/stats/recapDays.js';

const out = process.argv[2] || '/tmp/mx-rueckblick';
const shots = process.argv.includes('--bilder');
const edge = process.argv.includes('--randfaelle');
const loss = process.argv.includes('--kontextverlust');
const fallback = process.argv.includes('--ohne-gl');
const tmp = mkdtempSync(join(tmpdir(), 'mx-jahr-'));
mkdirSync(out, { recursive: true });
const names = ['Nola Ray', 'Toni Vale', 'Mira West', 'Yuki Aru', 'Elias Rose'];
const tracks = ['Riviera', 'Weiße Lilien', 'Sommerhaus', 'Nachtlinie', 'Blaue Stunde'];
const daily = Array.from({ length: 365 }, (_, i) => (i * 43 % 101 < 17 ? 0 : (52 + i * 1237 % 163) * 60));
daily[229] = 29640;
const date = new Date(2026, 11, 31, 12);
const perDay = daily.map((seconds, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), seconds }));
const days = recapDays(perDay, date);
const index = days.weekdays.indexOf(Math.max(...days.weekdays));
const album = { name: 'Sterne im Juli', artist: names[1], plays: 371 };
const people = (seconds) => seconds.map((value, i) => ({ seconds: value, name: names[i].split(' ')[0] }));
const special = {
  territory: { name: names[0], plays: 827, total: 985 },
  summit: { date: '2026-12-22', seconds: 65700, people: people([18200, 10500, 14700, 12500, 9800]) },
  server: { seconds: 14400000, tracks: 8246, artists: 972, people: people([4380000, 3690000, 2930000, 2080000, 1320000]) },
  producer: { name: 'Ivo Lune', titles: 23, checked: 51, covers: [] },
  obsession: { name: tracks[1], artist: names[1], date: '2026-12-22', plays: 14 },
};
const year = yearInfo({
  ...special,
  ...days, genres: [['Dream Pop', 915]], weekday: { index, label: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'][index], seconds: days.weekdays[index] },
  seconds: daily.reduce((a, b) => a + b), activeDays: daily.filter(Boolean).length, daily,
  best: { date: '2026-08-18', seconds: daily[229] }, period: '1. Jan. 2026 bis 31. Dez. 2026',
  songs: 3641, albums: [album],
  artists: names.map((name, i) => ({ name, time: (2681 - 338 * i) * 60, plays: 827 - i * 134 })),
  tracks: tracks.map((name, i) => ({ name, artist: names[i], plays: [184, 157, 145, 109, 94][i] })),
});
function period(kind) {
  const week = kind === 'week';
  const recent = week ? perDay.slice(-11, -4) : perDay.slice(-31);
  const seconds = recent.reduce((sum, d) => sum + d.seconds, 0);
  const hours = [5, 1, 0, 0, 0, 0, 2, 4, 8, 3, 5, 7, 8, 3, 4, 1, 6, 10, 13, 14, 3, 5, 2, 1];
  return storyInfo(kind, {
    summit: special.summit, obsession: { ...special.obsession, plays: week ? 7 : 14 },
    seconds, perDay: recent, plays: week ? 268 : 1176, tracks: week ? 92 : 321,
    heat: hours.map((n, hour) => ({ weekday: 1, hour: week ? hour : (hour + 4) % 24, seconds: n * seconds / hours.reduce((a, b) => a + b) })),
    topAlbums: [{ ...album, plays: week ? 17 : 56 }],
    topTracks: tracks.map((Name, i) => ({ item: { Id: String(i), Name, AlbumArtist: names[i] }, plays: (week ? 11 : 42) - 2 * i })),
    topArtists: names.map((name, i) => ({ name, plays: (week ? 26 : 127) - i * 5, seconds: (week ? 4860 : 21060) - i * 960 })),
  }, date, week);
}
const bundle = await rolldown({ input: 'web/src/wrapped/scenes.js' });
const { output } = await bundle.generate({ format: 'iife', name: 'player' });
await bundle.close();
const data = (file) => readFileSync(file).toString('base64');
const browser = await launchBrowser({ args: [fallback ? '--disable-webgl' : '--enable-unsafe-swiftshader'] });

async function prepare(info, font, photos, width, height, edge, loss) {
  const face = new FontFace('Archivo Variable', 'url(data:font/woff2;base64,' + font + ')', { weight: '100 900', stretch: '62% 125%' });
  document.fonts.add(await face.load());
  const sheet = new Image();
  sheet.src = 'data:image/jpeg;base64,' + photos;
  await sheet.decode();
  const tiles = Array.from({ length: 10 }, (_, i) => {
    const canvas = document.createElement('canvas');
    const d = sheet.width / 5;
    canvas.width = canvas.height = Math.floor(d - 4);
    canvas.getContext('2d').drawImage(sheet, -(i % 5 * d + 2), -(Math.floor(i / 5) * d + 2));
    return canvas;
  });
  const art = { extras: { covers: [tiles[0], tiles[3], tiles[2]], territory: tiles[5], obsession: tiles[1] }, album: tiles[1], hero: tiles[5], tracks: tiles.slice(0, 5), artists: tiles.slice(5) };
  if (edge) {
    art.extras = {};
    info.obsession.plays = 100;
    info.obsession.name = '日曜日のメロディーと終わらない夏の夢';
    info.obsession.artist = '봄날의우주를여행하는히치하이커';
    if (info.territory) info.territory.name = info.obsession.artist;
    if (info.producer) info.producer.name = info.obsession.name;
    for (const data of [info.server, info.summit]) if (data) data.people = Array.from({ length: 12 }, (_, i) => ({ name: 'Langer Anzeigename ' + (i + 1), seconds: data.seconds * (i + 1) / 78 }));
    art.tracks.fill(null);
    art.artists.fill(null);
    art.hero = art.album = null;
    info.tracks = info.tracks.slice(0, 2);
    info.artists = info.artists.slice(0, 2);
    info.tracks[0].name = 'One More Night in the City (Extended Edition with a Very Long Unexpected Subtitle)';
    info.tracks[1].name = '日曜日のメロディーと終わらない夏の夢';
    info.artists[0].name = '봄날의우주를여행하는히치하이커';
    info.album.name = '星が降る夜にひとりで聴くピアノ曲集';
  }
  let gl;
  if (loss) {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, options) {
      const result = getContext.call(this, type, options);
      if (type === 'webgl') gl = result;
      return result;
    };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const scale = Math.min(width, height) / 1080;
  ctx.scale(scale, scale);
  const api = window.player;
  const scenes = api.scenesFor(info);
  const stage = { width: width / scale, H: height / scale, top: (width > height ? 85 : 65) / scale, bottom: 0 };
  const stats = [];
  window.capture = (index, t, png) => {
    const prev = scenes[index - 1];
    if (loss && index === 1 && !gl?.isContextLost()) gl.getExtension('WEBGL_lose_context').loseContext();
    const start = performance.now();
    api.paint({ info, art, ctx, ...stage, bottom: index === scenes.length - 1 ? (width > height ? 88 : 70) / scale : 0, t }, scenes[index], prev && { scene: prev, t: prev.motion, layout: api.stageLayout(stage) });
    // Synchronisieren, damit eingereichte GPU-Arbeit in der Messung enthalten ist.
    ctx.getImageData(0, 0, 1, 1);
    stats.push(performance.now() - start);
    return canvas.toDataURL(png ? 'image/png' : 'image/jpeg', .953).split(',')[1];
  };
  window.poster = (index) => api.still(document.createElement('canvas'), scenes[index], info, art, width > height ? 'landscape' : 'portrait').toDataURL().split(',')[1];
  window.timing = () => {
    stats.sort((a, b) => a - b);
    return { bilder: stats.length, mittel: stats.reduce((a, b) => a + b) / stats.length, median: stats[stats.length >> 1], p95: stats[Math.floor(stats.length * .95)] };
  };
  return scenes.map(({ motion, settle, id }) => ({ motion, settle, id }));
}

async function render(info, name, width, height) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) return;
  const page = await browser.newPage({ width, height });
  page.on('Runtime.consoleAPICalled', ({ args }) => console.log(args.map((a) => a.value)));
  await page.eval(output[0].code + '\nwindow.player = player; true');
  const durations = await page.run(prepare, info, data('node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'), data('test/ui/rueckblickMotive.jpg'), width, height, edge, loss);
  const capture = async (i, t, png) => Buffer.from(await page.eval(`capture(${i},${t},${png})`), 'base64');
  const files = [];
  for (const [i, { motion, settle, id }] of durations.entries()) {
    const best = id === 'intro' ? motion * .64 : (settle + motion) / 2;
    const path = join(tmp, name + i + '.png');
    writeFileSync(path, await capture(i, best, true));
    files.push(path);
    const title = { territory: 'revier', summit: 'gipfeltreffen', server: 'server', producer: 'geheime-hand', obsession: 'besessenheit' }[id];
    if (title && info.kind === 'year') {
      writeFileSync(join(out, title + (width > height ? '-pc.png' : '-handy.png')), Buffer.from(await page.eval(`poster(${i})`), 'base64'));
    }
    if (shots && !edge && !loss) {
      for (const [j, t] of [info.kind === 'week' ? .29 : .41, 1.18, id === 'artist' ? 1.74 : motion * .49, motion * .656, best].entries()) {
        writeFileSync(join(out, `${name}-${i}-${j}.jpg`), await capture(i, t, false));
      }
    }
  }
  execFileSync('magick', ['montage', ...files, '-tile', width < height ? (files.length > 9 ? '5x' : '3x') : (files.length > 10 ? '3x' : '2x'), '-geometry', '+4+4', '-background', '#070707', join(out, name + '.png')]);
  if (!shots && !edge && !loss && !process.argv.includes('--tafel')) {
    const encoder = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', '30', '-vcodec', 'mjpeg', '-i', '-', '-an', '-c:v', 'libx264', '-threads', '6', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', height % 2 ? 'yuv444p' : 'yuv420p', '-movflags', '+faststart', join(out, name + '.mp4')], { stdio: ['pipe', 'ignore', 'inherit'] });
    const exit = once(encoder, 'close');
    for (const [i, { motion: duration }] of durations.entries()) {
      console.log(name, i + 1, durations[i].id);
      for (let frame = 0; frame < Math.round(30 * duration); frame++) {
        const buffer = await capture(i, frame / 30, false);
        if (!encoder.stdin.write(buffer)) await once(encoder.stdin, 'drain');
      }
    }
    encoder.stdin.end();
    if ((await exit)[0]) throw Error('Video konnte nicht geschrieben werden');
  }
  console.log(name, await page.eval('timing()'), page.errors);
  await page.close();
}
try {
  for (const [name, info] of Object.entries({ woche: period('week'), monat: period('month'), jahr: year })) {
    if (process.env.PERIOD && name !== process.env.PERIOD) continue;
    if (process.env.SIZE) {
      await render(info, name, ...process.env.SIZE.split('x').map(Number));
    } else {
      await render(info, name + '-handy', 412, 916);
      await render(info, name + '-pc', 1920, 1080);
    }
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
