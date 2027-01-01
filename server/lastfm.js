import { mondayOf, rangeSpan } from './week.js';
import { quietArtists, withoutQuiet } from './taste.js';
import express from 'express';

const API = 'https://ws.audioscrobbler.com/2.0/';
const PERIODS = ['7day', '1month', '3month', '6month', '12month', 'overall'];
// Last.fm liefert für Künstler seit Jahren nur noch dieses Platzhalterbild
const PLACEHOLDER = '2a96cbd8b46e442fc41c2b86b821562f';

// Namen vergleichbar machen: Kleinschreibung, ohne Akzente, Satzzeichen und führendes "the". Buchstaben jeder Schrift
// zählen, sonst gälten alle japanischen oder koreanischen Künstler als derselbe
export const normalize = (name) =>
  String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    // Schreibweisen wie Travi$ Scott oder A$AP Rocky meinen ein s
    .replace(/[$]/g, 's')
    .replace(/&/g, 'and')
    // Wieder zusammensetzen: Hangul und Kana (ガ) bleiben so ganz
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/^the /, '')
    .trim();

const image = (images) => {
  const url = (images || []).findLast((img) => img['#text'])?.['#text'] || '';
  return url && !url.includes(PLACEHOLDER) ? url : null;
};
// Trenner in Gemeinschaftsnamen: "A & B", "A x B", "A feat. B", "A, B"
const SPLIT = new RegExp(" (?:&|x|feat[.]?|ft[.]?|vs[.]?) |, ", "i");
const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);

// Hörstatistik und Empfehlungen aus Last.fm. Gelesen wird das öffentliche Profil; dafür genügen
// ein eigener API-Schlüssel und der Benutzername.
export function createLastfm(store, { suggestedUser, libraryArtists, social }) {
  const cache = new Map();
  const cached = async (key, ttl, load) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.data;
    const data = await load();
    cache.set(key, { at: Date.now(), data });
    return data;
  };

  // Last.fm gibt Hördaten seit 1.12.2026 nur noch an Schlüssel von Pro-Konten heraus (Fehler 33). Dann eine
  // Weile nicht mehr fragen, sonst scheitert jedes Öffnen der Statistik erneut an mehreren Abfragen.
  const PRO_PAUSE = 10 * 60 * 1000;
  let proBlocked = null; // { key, at }

  async function call(method, params = {}, credentials = store.data.lastfm) {
    if (proBlocked?.key === credentials.apiKey && Date.now() - proBlocked.at < PRO_PAUSE) throw proError();
    const query = new URLSearchParams({ method, api_key: credentials.apiKey, format: 'json', ...params });
    let response;
    try {
      response = await fetch(`${API}?${query}`, { headers: { 'User-Agent': 'MX-Audio/1.0' }, signal: AbortSignal.timeout(15000) });
    } catch {
      throw new Error('Last.fm ist nicht erreichbar.');
    }
    const data = await response.json().catch(() => null);
    if (!data) throw new Error(`Last.fm antwortet unverständlich (${response.status}).`);
    if (data.error) {
      const known = {
        6: 'Last.fm kennt diesen Benutzer oder Eintrag nicht.',
        10: 'Last.fm lehnt den API-Schlüssel ab.',
        17: 'Dieses Last.fm-Profil ist privat. In den Last.fm-Einstellungen unter Datenschutz lässt sich das ändern.',
        26: 'Dieser API-Schlüssel ist gesperrt.',
        29: 'Zu viele Anfragen an Last.fm. Bitte in ein paar Minuten noch einmal.',
      };
      if (data.error === 33) {
        proBlocked = { key: credentials.apiKey, at: Date.now() };
        throw proError();
      }
      const error = new Error(known[data.error] || `Last.fm meldet: ${data.message}`);
      error.code = data.error;
      throw error;
    }
    return data;
  }

  function proError() {
    const error = new Error('Last.fm gibt Hördaten seit Dezember 2026 nur noch mit einem Pro-Konto heraus. Die Statistik zählt bis dahin, was über deinen Server lief.');
    error.code = 33;
    return error;
  }

  // Mehrere Abfragen mit höchstens vier gleichzeitig – Last.fm bremst sonst
  async function each(items, worker) {
    const results = new Array(items.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(4, items.length) }, async () => {
        while (next < items.length) {
          const i = next++;
          results[i] = await worker(items[i]).catch(() => null);
        }
      })
    );
    return results;
  }

  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  const fail = (res, err) => res.status(502).json({ error: err.message });

  // Last.fm hängt am Jellyfin-Konto: Der Vergleichsdienst am Server (social) merkt sich Benutzername und
  // Schlüssel je Konto. Ist Last.fm hier eingetragen, legt die App es dort ab; fehlt es hier, holt sie es von
  // dort. So ist Last.fm auf jedem Gerät da, auf dem man sich mit demselben Jellyfin-Konto anmeldet.
  let looked = 0;
  async function sync() {
    if (!social) return;
    const own = store.data.lastfm;
    try {
      if (own) {
        if (store.data.lastfmShared === own.username) return;
        // null: kein Dienst gefunden, dann beim nächsten Mal wieder versuchen
        if (!(await social.call('/lastfm-account', { method: 'PUT', body: own, timeout: 10000 }))) return;
        store.data.lastfmShared = own.username;
        store.save();
      } else if (Date.now() - looked > 60 * 1000) {
        looked = Date.now();
        const found = await social.call('/lastfm-account', { timeout: 10000 });
        if (found?.username && /^[0-9a-f]{32}$/i.test(found.apiKey || '')) {
          store.data.lastfm = { apiKey: found.apiKey, username: found.username };
          store.data.lastfmShared = found.username;
          store.save();
          cache.clear();
        }
      }
    } catch {
      // Kein Dienst oder dort noch nichts: dann eben von Hand verbinden
    }
  }

  router.get('/status', async (req, res) => {
    await sync();
    const account = store.data.lastfm;
    res.json({ connected: Boolean(account), username: account?.username || null, suggestedUser: suggestedUser || '' });
  });

  router.post('/connect', async (req, res) => {
    const apiKey = String(req.body?.apiKey || '').trim();
    const username = String(req.body?.username || '').trim();
    if (!/^[0-9a-f]{32}$/i.test(apiKey)) return res.status(400).json({ error: 'Der API-Schlüssel besteht aus 32 Zeichen (Ziffern und a–f). Gemeint ist der „API key“, nicht das „Shared secret“.' });
    if (!username) return res.status(400).json({ error: 'Der Last.fm-Benutzername fehlt.' });
    try {
      const info = await call('user.getinfo', { user: username }, { apiKey });
      store.data.lastfm = { apiKey, username: info.user.name };
      store.data.lastfmShared = null;
      store.save();
      cache.clear();
      await sync();
      res.json({ connected: true, username: info.user.name });
    } catch (err) {
      res.status(err.code ? 400 : 502).json({ error: err.message });
    }
  });

  router.post('/disconnect', async (req, res) => {
    store.data.lastfm = null;
    store.data.lastfmShared = null;
    store.save();
    // Auch am Server vergessen, sonst käme es beim nächsten Blick wieder
    await social?.call('/lastfm-account', { method: 'DELETE', timeout: 10000 }).catch(() => {});
    cache.clear();
    res.json({ connected: false });
  });

  router.use(async (req, res, next) => {
    if (!store.data.lastfm) await sync();
    if (store.data.lastfm) return next();
    res.status(409).json({ error: 'Last.fm ist nicht verbunden.' });
  });

  // Zeitraum in Tagen (Statistik der App). Last.fm kennt nur 7 Tage, 1, 3, 6 und 12 Monate und „alles“;
  // für andere Spannen (Woche ab Montag, 2 Wochen, Kalendermonat „month“, Kalenderjahr „year“, 60 Tage) liefern die
  // Wochenauswertungen mit Anfang und Ende dasselbe.
  const DAY_PERIODS = { 30: '1month', 90: '3month', 180: '6month', 365: '12month', all: 'overall' };
  // Liefert [Künstler, Alben, Titel, Gesamtzahlen]. offset: so viele Tage weiter zurück (für den Zeitraum davor)
  async function tops(user, period, days, offset = 0) {
    if (period && !offset) {
      const [artists, albums, tracks] = await Promise.all([
        call('user.gettopartists', { user, period, limit: 10 }),
        call('user.gettopalbums', { user, period, limit: 12 }),
        call('user.gettoptracks', { user, period, limit: 10 }),
      ]);
      const total = (data, key) => Number(data[key]?.['@attr']?.total || 0);
      return [
        list(artists.topartists?.artist),
        list(albums.topalbums?.album),
        list(tracks.toptracks?.track),
        { artists: total(artists, 'topartists'), albums: total(albums, 'topalbums'), tracks: total(tracks, 'toptracks') },
      ];
    }
    const { from, to } = rangeSpan(days) ? dayWindow(days, offset) : rolling(days, offset);
    const [artists, albums, tracks] = await Promise.all([
      call('user.getweeklyartistchart', { user, from, to }),
      call('user.getweeklyalbumchart', { user, from, to }),
      call('user.getweeklytrackchart', { user, from, to }),
    ]);
    // Die Wochenauswertung nennt den Künstler als { '#text' } und hat keine Bilder
    const named = (item) => ({ ...item, artist: { name: item.artist?.name || item.artist?.['#text'] || '' } });
    const all = [list(artists.weeklyartistchart?.artist), list(albums.weeklyalbumchart?.album), list(tracks.weeklytrackchart?.track)];
    return [all[0].slice(0, 10), all[1].slice(0, 12).map(named), all[2].slice(0, 10).map(named), { artists: all[0].length, albums: all[1].length, tracks: all[2].length }];
  }

  // Anzahl der Scrobbles zwischen zwei Zeitpunkten (Sekunden): Last.fm nennt sie bei limit=1 als Gesamtzahl
  async function scrobbleCount(user, from, to) {
    const data = await call('user.getrecenttracks', { user, from, to, limit: 1 });
    return Number(data.recenttracks?.['@attr']?.total || 0);
  }
  // Die letzten `days` Tage bis jetzt, `offset` Tage weiter zurück
  const rolling = (days, offset) => {
    const to = Math.floor(Date.now() / 1000) - offset * 86400;
    return { from: to - days * 86400, to };
  };
  // Dasselbe ab Tagesbeginn (Ortszeit). Woche und 2 Wochen beginnen am Montag, Monat und Jahr am Ersten
  function dayWindow(days, offset = 0) {
    const week = rangeSpan(days, new Date(), offset > 0);
    if (week) return { from: Math.floor(week.start / 1000), to: Math.min(Math.floor(week.end / 1000), Math.floor(Date.now() / 1000)) };
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1) - offset);
    const end = new Date(start);
    end.setDate(end.getDate() + days);
    return { from: Math.floor(start / 1000), to: Math.min(Math.floor(end / 1000), Math.floor(Date.now() / 1000)) };
  }

  // Scrobbles je Woche (Montag bis Sonntag, Ortszeit), die jüngste zuletzt: für die Minuten je Woche.
  // Die laufende Woche zählt bis jetzt; dazu dieselbe Spanne der Vorwoche für einen fairen Vergleich.
  router.get('/weeks', async (req, res) => {
    const count = Math.min(12, Math.max(1, Number(req.query.count) || 8));
    const user = store.data.lastfm.username;
    try {
      const data = await cached(`weeks:${user}:${count}`, 5 * 60 * 1000, async () => {
        const monday = mondayOf(new Date());
        const now = Date.now();
        const sec = (date) => Math.floor(date / 1000);
        const weeks = Array.from({ length: count }, (_, i) => {
          const start = new Date(monday);
          start.setDate(start.getDate() - (count - 1 - i) * 7);
          const end = new Date(start);
          end.setDate(end.getDate() + 7);
          return { start, end: Math.min(end, now) };
        });
        const sinceMonday = now - monday;
        const plays = await Promise.all(weeks.map((w) => scrobbleCount(user, sec(w.start), sec(w.end))));
        const lastStart = weeks.length > 1 ? weeks.at(-2).start : null;
        const sameSpan = lastStart ? await scrobbleCount(user, sec(lastStart), sec(Number(lastStart) + sinceMonday)) : null;
        const day = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        return { weeks: weeks.map((w, i) => ({ start: day(w.start), plays: plays[i] })), previousSoFar: sameSpan };
      });
      res.json(data);
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/overview', async (req, res) => {
    const days = Object.hasOwn(DAY_PERIODS, req.query.days) || /^(\d{1,4}|month|year)$/.test(req.query.days || '') ? req.query.days : null;
    // Zahl der Tage, bei Kalendermonat und -jahr der Name
    const span = days === 'all' ? 0 : Number(days) || days;
    const period = days ? DAY_PERIODS[days] || null : PERIODS.includes(req.query.period) ? req.query.period : '1month';
    // before=1: derselbe Zeitraum direkt davor (für die Pfeile auf und ab in der Rangliste)
    const before = req.query.before === '1' && days && days !== 'all' ? Number(days) || 1 : 0;
    const user = store.data.lastfm.username;
    try {
      const data = await cached(`overview:${user}:${period || `${days}d`}:${before}`, 5 * 60 * 1000, async () => {
        // Wie oft im Zeitraum gescrobbelt wurde (für die Hörzeit). Ab Tagesbeginn wie die Statistik des Servers
        const inSpan = span ? dayWindow(span, before) : null;
        const [info, [artistList, albumList, trackList, totals], recent, inRange] = await Promise.all([
          call('user.getinfo', { user }),
          tops(user, period, span, before),
          call('user.getrecenttracks', { user, limit: 15 }),
          inSpan ? scrobbleCount(user, inSpan.from, inSpan.to) : null,
        ]);
        const artists = { topartists: { artist: artistList } };
        const albums = { topalbums: { album: albumList } };
        const tracks = { toptracks: { track: trackList } };
        return {
          period: period || `${days}d`,
          totals,
          username: info.user.name,
          scrobbles: Number(info.user.playcount || 0),
          // Scrobbles im gewählten Zeitraum (bei „alles“ die Gesamtzahl)
          plays: inRange ?? Number(info.user.playcount || 0),
          since: Number(info.user.registered?.unixtime || info.user.registered?.['#text'] || 0) * 1000,
          artistCount: Number(info.user.artist_count || 0),
          trackCount: Number(info.user.track_count || 0),
          artists: list(artists.topartists?.artist).map((a) => ({ name: a.name, plays: Number(a.playcount) })),
          albums: list(albums.topalbums?.album).map((a) => ({ name: a.name, artist: a.artist?.name || '', plays: Number(a.playcount), image: image(a.image) })),
          tracks: list(tracks.toptracks?.track).map((t) => ({ name: t.name, artist: t.artist?.name || '', plays: Number(t.playcount) })),
          recent: list(recent.recenttracks?.track).map((t) => ({
            name: t.name,
            artist: t.artist?.['#text'] || t.artist?.name || '',
            album: t.album?.['#text'] || '',
            image: image(t.image),
            at: t.date?.uts ? Number(t.date.uts) * 1000 : null,
            now: t['@attr']?.nowplaying === 'true',
          })),
        };
      });
      res.json(data);
    } catch (err) {
      fail(res, err);
    }
  });

  // Empfehlungen: von den meistgehörten Künstlern aus die ähnlichen suchen und nach Nähe gewichten.
  // Was schon in der Bibliothek liegt, zählt nicht als neu.
  router.get('/recommendations', async (req, res) => {
    const user = store.data.lastfm.username;
    try {
      const data = await cached(`recommendations:${user}`, 6 * 60 * 60 * 1000, async () => {
        const [recentTop, allTop, library, quiet] = await Promise.all([
          call('user.gettopartists', { user, period: '3month', limit: 30 }),
          call('user.gettopartists', { user, period: 'overall', limit: 200 }),
          libraryArtists(),
          // Was in Jams und privaten Sitzungen lief, ist kein Ausgangspunkt
          quietArtists(social),
        ]);
        const inLibrary = new Map(library.map((artist) => [normalize(artist.name), artist]));
        // Gemeinschaftsnamen wie "A & B" oder "A feat. B" gelten als bekannt, sobald einer der Beteiligten auf dem Server liegt
        const known = (name) => inLibrary.has(normalize(name)) || name.split(SPLIT).some((part) => part.trim().length > 1 && inLibrary.has(normalize(part)));
        const heard = new Map(list(allTop.topartists?.artist).map((a) => [normalize(a.name), Number(a.playcount)]));

        // Ausgangspunkte: was zuletzt viel lief, ergänzt um die Dauerlieblinge
        const seeds = [];
        const seen = new Set();
        for (const a of [...withoutQuiet(list(recentTop.topartists?.artist), quiet), ...withoutQuiet(list(allTop.topartists?.artist), quiet)]) {
          const key = normalize(a.name);
          if (seen.has(key)) continue;
          seen.add(key);
          seeds.push({ name: a.name, weight: 1 / (1 + seeds.length * 0.12) });
          if (seeds.length === 18) break;
        }

        const similar = await each(seeds, (seed) => call('artist.getsimilar', { artist: seed.name, limit: 25, autocorrect: 1 }));
        const scores = new Map();
        similar.forEach((result, i) => {
          for (const artist of list(result?.similarartists?.artist)) {
            const key = normalize(artist.name);
            if (!key) continue;
            const entry = scores.get(key) || { name: artist.name, score: 0, because: [] };
            entry.score += Number(artist.match || 0) * seeds[i].weight;
            if (entry.because.length < 3) entry.because.push(seeds[i].name);
            scores.set(key, entry);
          }
        });
        const ranked = [...scores.entries()].sort((a, b) => b[1].score - a[1].score);

        // Neu: weder auf dem Server noch nennenswert gehört
        const fresh = ranked.filter(([key, entry]) => !known(entry.name) && (heard.get(key) || 0) < 15).slice(0, 18).map(([, entry]) => entry);
        // Schon auf dem Server, aber kaum gehört
        const shelved = ranked
          .filter(([key]) => inLibrary.has(key) && (heard.get(key) || 0) < 10)
          .slice(0, 12)
          .map(([key, entry]) => ({ ...entry, id: inLibrary.get(key).id, hasImage: inLibrary.get(key).hasImage }));
        // Viel gehört, fehlt aber auf dem Server
        const missing = list(allTop.topartists?.artist)
          // Einzelne Scrobbles sind meist falsch getaggte Titel – erst ab fünf zählt es als "viel gehört"
          .filter((a) => Number(a.playcount) >= 5 && !known(a.name))
          .slice(0, 12)
          .map((a) => ({ name: a.name, plays: Number(a.playcount) }));

        // Zu den besten neuen Künstlern je das bekannteste Album – das gibt den Empfehlungen ein Gesicht
        const albums = await each(fresh.slice(0, 12), (artist) => call('artist.gettopalbums', { artist: artist.name, limit: 3, autocorrect: 1 }));
        fresh.slice(0, 12).forEach((artist, i) => {
          const best = list(albums[i]?.topalbums?.album).find((album) => album.name && album.name !== '(null)' && image(album.image));
          if (best) artist.album = { name: best.name, image: image(best.image) };
        });

        return { fresh, shelved, missing, seeds: seeds.slice(0, 6).map((s) => s.name), at: Date.now() };
      });
      res.json(data);
    } catch (err) {
      fail(res, err);
    }
  });

  return { router };
}
