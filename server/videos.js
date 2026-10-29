import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

// Musikvideos von YouTube zum laufenden Titel. Gesucht wird ohne API-Schlüssel über die normale Suchseite
// von YouTube; gespielt wird später mit dem eingebetteten Player von YouTube (nichts wird heruntergeladen).
// Reihenfolge: zuerst das offizielle Video, sonst ein Lyric-Video oder Visualizer. Live-Auftritte, Covers,
// Karaoke und reine Standbilder mit Cover zählen nicht.
// Jeder Titel wird nur einmal gesucht; das Ergebnis (auch "keins gefunden") steht in videos.json.

const OFFICIAL = /\bofficial\b.*\bvideo\b|\bmusic video\b|[([]\s*video\s*[)\]]|\bofficial (hd|4k)\b/i;
const SECOND = /\blyrics?\b|\bvisuali[sz]er\b/i;
// Was nie zählt (außer der Titel selbst trägt das Wort, etwa ein Remix oder eine Live-Aufnahme in der Bibliothek)
const NEVER = ['live', 'concert', 'performance', 'session', 'tour', 'festival', 'karaoke', 'cover', 'reaction', 'remix', 'sped', 'slowed', 'nightcore', '8d', 'instrumental', 'piano', 'tutorial', 'fan made', 'fanmade', 'unofficial', 'teaser', 'trailer', 'literal', 'parody', 'parodie', 'reaktion', 'behind the scenes', 'making of', 'interview', 'acoustic', 'extended', 'loop', '1 hour', 'español', 'espanol', 'traducida', 'traducción', 'legendado', 'tradução', 'subtitulado', 'sub español'];
const FORGET_MISS = 14 * 24 * 3600 * 1000;
const RULES = 2;
const LIMIT = 4000;

// "Travi$ Scott" und "Travis Scott" sind derselbe Name
const loose = (text) => String(text || '').toLowerCase().replace(/\$/g, 's').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
// "Song (feat. X) - Remastered 2011" → "Song": Zusätze stehen im Video-Titel oft anders oder gar nicht
const core = (title) => String(title || '').replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '').trim() || String(title || '');
const seconds = (text) => String(text || '').split(':').reduce((sum, part) => sum * 60 + Number(part), 0) || 0;

// Viele Suchen direkt hintereinander bricht YouTube manchmal ab: dann einmal kurz warten und neu fragen
async function search(query) {
  try {
    return await searchOnce(query);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return searchOnce(query);
  }
}

async function searchOnce(query) {
  const res = await fetch(`https://www.youtube.com/results?${new URLSearchParams({ search_query: query, hl: 'en' })}`, {
    // SOCS=CAI: Cookie-Hinweis von YouTube abgelehnt, nur notwendige Cookies
    headers: { 'Accept-Language': 'en', Cookie: 'SOCS=CAI', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`YouTube antwortet mit ${res.status}`);
  const html = await res.text();
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!match) throw new Error('YouTube hat die Suchseite geändert');
  const found = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object' || found.length >= 20) return;
    if (node.videoRenderer) {
      const v = node.videoRenderer;
      found.push({
        id: v.videoId,
        title: (v.title?.runs || []).map((run) => run.text).join(''),
        channel: v.ownerText?.runs?.[0]?.text || '',
        seconds: seconds(v.lengthText?.simpleText),
        artistBadge: (v.ownerBadges || []).some((badge) => /ARTIST/.test(badge.metadataBadgeRenderer?.style || '')),
        // Bestätigter Kanal (Künstler, Label wie CrhymeTV, Sender): dort laufen auch offizielle Videos ohne "Video" im Titel
        verified: (v.ownerBadges || []).some((badge) => /VERIFIED/.test(badge.metadataBadgeRenderer?.style || '')),
      });
      return;
    }
    for (const key in node) walk(node[key]);
  };
  walk(JSON.parse(match[1]));
  return found.filter((v) => /^[\w-]{11}$/.test(v.id) && v.seconds > 0);
}

// Alle Namen, unter denen die Künstler eines Titels im Video-Titel oder als Kanal auftauchen können.
// Jellyfin liefert mehrere Künstler oft als einen Namen ("Bonez MC; Lucry & Suena"); im Video-Titel steht
// dann vielleicht nur "Bonez". Duos wie "Lucry & Suena" bleiben auch als Ganzes erhalten.
export function artistNames(artist) {
  const names = new Set();
  const add = (name) => {
    const key = loose(name);
    // Auch kurze Namen wie "LX" zählen; der Songtitel muss ohnehin passen
    if (key.length >= 2) names.add(key);
  };
  for (const part of String(artist || '').split(/\s*[;,/]\s*|\s+(?:feat\.?|ft\.?|featuring|x)\s+/i)) {
    add(part);
    for (const piece of part.split(/\s+&\s+|\s+and\s+|\s+und\s+/i)) add(piece);
    // "Bonez MC" heißt im Video oft nur "Bonez", "MC Fitti" nur "Fitti"
    add(part.replace(/^mc\s+|\s+mc$/i, ''));
  }
  return [...names];
}

// Wie gut ein Treffer passt: 1 ausdrücklich offizielles Video, 2 "Künstler - Song" von einem Kanal, dem man
// trauen kann (Künstler, VEVO oder bestätigt, etwa ein Label wie CrhymeTV; ältere Videos wie "Bad (Shortened
// Version)" tragen kein "Video" im Namen; ein bloßer Songtitel ohne Künstler ist dagegen meist nur das
// Standbild mit Cover), 3 Lyric-Video oder Visualizer, 0 passt nicht
function rank(video, { artist, title, length }) {
  const name = loose(video.title);
  const wanted = loose(core(title));
  if (!wanted || !name.includes(wanted)) return 0;
  const own = loose(title);
  const words = video.title.toLowerCase();
  if (NEVER.some((word) => new RegExp(`\\b${word}\\b`).test(words) && !own.includes(loose(word)))) return 0;
  const names = artistNames(artist);
  if (!names.length) return 0;
  const channel = loose(video.channel);
  const ownChannel = names.some((who) => channel === who || channel === `${who}vevo` || channel === `${who}official` || ((video.artistBadge || channel.endsWith('vevo')) && channel.includes(who)));
  const inTitle = names.some((who) => name.includes(who));
  if (!inTitle && !ownChannel) return 0;
  // Ein bestätigter fremder Kanal (Label) zählt nur mit "Künstler - Song" vorn im Titel, nicht etwa ein
  // Fernsehbeitrag, der den Song nur erwähnt
  const trusted = ownChannel || (video.verified && names.some((who) => name.startsWith(who)));
  const diff = length ? video.seconds - length : 0;
  const audio = /\b(official )?audio\b/i.test(video.title);
  const fits = diff > -20 && diff < 180;
  if (OFFICIAL.test(video.title) && !audio && trusted && fits) return 1;
  if (trusted && inTitle && !audio && !SECOND.test(video.title) && fits) return 2;
  if (SECOND.test(video.title) && Math.abs(diff) <= 25) return 3;
  return 0;
}

export function createVideos(dataDir) {
  const file = path.join(dataDir, 'videos.json');
  let known = {};
  try {
    known = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // Noch nichts gesucht
  }
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const keys = Object.keys(known);
      for (const key of keys.slice(0, Math.max(0, keys.length - LIMIT))) delete known[key];
      try {
        fs.writeFileSync(file, JSON.stringify(known));
      } catch {
        // Dann wird beim nächsten Start neu gesucht
      }
    }, 2000);
  };
  const running = new Map();

  // track: { artist, title, length (Sekunden) }; liefert bis zu drei Videos, das beste zuerst
  async function find(track) {
    // Gesucht wird mit dem ersten Künstler, geprüft gegen alle (siehe artistNames)
    const first = String(track.artist).split(/\s*[;,/]\s*/)[0];
    // Die Zahl vorn ist die Fassung der Regeln: Nach einer Änderung wird neu gesucht, was vorher nichts fand
    const key = `${RULES}|${loose(first)}|${loose(track.title)}`;
    const entry = known[key];
    if (entry && (entry.videos.length || Date.now() - entry.at < FORGET_MISS)) return entry.videos;
    if (running.has(key)) return running.get(key);
    const job = (async () => {
      const wanted = { artist: track.artist, title: track.title, length: track.length };
      const song = core(track.title).replace(/[^\p{L}\p{N}\s'&.-]/gu, '').trim();
      const picks = new Map();
      for (const query of [`${first} ${song} official video`, `${first} ${song} lyrics`]) {
        for (const video of await search(query)) {
          const level = rank(video, wanted);
          if (level && !picks.has(video.id)) picks.set(video.id, { id: video.id, kind: level < 3 ? 'official' : 'lyrics', title: video.title, channel: video.channel, seconds: video.seconds, level });
        }
        if ([...picks.values()].some((pick) => pick.level < 3)) break;
      }
      const videos = [...picks.values()]
        .sort((a, b) => a.level - b.level)
        .slice(0, 3)
        .map(({ level, ...video }) => video);
      known[key] = { at: Date.now(), videos };
      save();
      return videos;
    })().finally(() => running.delete(key));
    running.set(key, job);
    return job;
  }

  const router = express.Router();
  router.get('/find', async (req, res) => {
    const text = (value) => String(value || '').slice(0, 200);
    const artist = text(req.query.artist);
    const title = text(req.query.title);
    if (!artist || !title) return res.status(400).json({ error: 'Künstler und Titel fehlen.' });
    try {
      res.json({ videos: await find({ artist, title, length: Number(req.query.length) || 0 }) });
    } catch (err) {
      res.status(502).json({ error: err.message, videos: [] });
    }
  });

  return { find, router };
}
