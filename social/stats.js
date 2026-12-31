// Hörstatistik aus dem Jellyfin-Plugin „Playback Reporting": für ein Konto und im Vergleich aller Konten.
// Läuft an zwei Stellen: in der App (ein Admin-Konto darf direkt fragen) und im Vergleichsdienst neben
// Jellyfin, der für alle anderen Konten fragt. Deshalb kommt die Datei ohne fremde Pakete aus.

import fs from 'node:fs';

// Die Rückblicke kennen zusätzlich den laufenden Kalendermonat, die letzte volle Woche und den letzten vollen Monat
// und das letzte volle Jahr (sonst wäre der Jahresrückblick am 1. Januar um Mitternacht weg).
export const RANGES = { 7: 7, 14: 14, 30: 30, 60: 60, 90: 90, 365: 365, all: null, month: 'month', year: 'year', lastWeek: 'lastWeek', lastMonth: 'lastMonth', lastYear: 'lastYear' };
// Wie lange ein Titel, den Jellyfin nicht kennt (gelöscht), nicht erneut nach seiner Länge gefragt wird
const GONE_TTL = 60 * 60 * 1000;
// Scheitert Jellyfin, gilt der letzte gute Stand so lange weiter; ein neuer Versuch kommt frühestens nach RETRY_AFTER
const KEEP = 30 * 60 * 1000;
const RETRY_AFTER = 10 * 1000;
// Kurz angespielte Titel zählen nicht; kaputte Längen im Protokoll werden auf 10 Minuten begrenzt
const ID = /^[0-9a-f]{32}$/;
// Ab diesem Tag (Ortszeit, wie im Protokoll) zählt ein Titel erst nach der Regel unten (secondsNeeded). Davor gilt
// weiter „ab 20 Sekunden“, damit der Verlauf bis dahin unverändert bleibt.
export const STRICT_SINCE = '2026-12-03 00:00:00';
// Wie Last.fm (Maxim 8.12., vorher 90 %): gehört ab der Hälfte, spätestens nach 4 Minuten. Last.fm zählt Titel unter
// 30 s gar nicht; hier zählen sie ab 20 s oder wenn sie (bis auf eine Sekunde) ganz liefen, sonst bliebe ein kurzes
// Intro für immer bei 0. Dieselbe Rechnung steht in web/src/heard.js (der Dienst läuft ohne web/).
export const HEARD_SHARE = 0.5;
export const HEARD_CAP = 240;
export const secondsNeeded = (length) => Math.max(Math.min(20, Math.floor(length - 1)), Math.min(Math.round(length * HEARD_SHARE), HEARD_CAP));

const failure = (message, status) => Object.assign(new Error(message), { status });

// Derselbe Song auf Single und Album (Regel wie web/src/sameSong.js, hier kopiert: Der Dienst läuft ohne web/)
const cleanName = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
export function songKey(item) {
  const name = cleanName(item?.Name);
  if (!name) return '';
  const artists = (item.Artists?.length ? item.Artists : String(item.AlbumArtist || '').split(',')).map(cleanName).filter(Boolean).sort();
  return `${name}\u0000${artists.join('\u0001')}`;
}
export const sameLength = (a, b) => Boolean(a && b) && Math.abs(a - b) <= 2000;
const ticksMs = (item) => (item?.RunTimeTicks ? item.RunTimeTicks / 1e4 : 0);

// Top-Songs: Versionen derselben Aufnahme zusammen, bevor gekürzt wird (sonst fiel die Album-Version unter die
// Grenze und nur die Single zählte). Die meistgehörte Version steht für den Song. entries: [{ item, plays }]
export function mergeVersions(entries) {
  const byKey = new Map();
  const out = [];
  for (const entry of entries) {
    const key = songKey(entry.item);
    const twin = key ? (byKey.get(key) || []).find((group) => sameLength(ticksMs(group.lead.item), ticksMs(entry.item))) : null;
    if (!twin) {
      const group = { lead: entry, plays: entry.plays };
      if (key) byKey.set(key, [...(byKey.get(key) || []), group]);
      out.push(group);
    } else {
      twin.plays += entry.plays;
      if (entry.plays > twin.lead.plays) twin.lead = entry;
    }
  }
  return out.map((group) => ({ item: group.lead.item, plays: group.plays })).sort((a, b) => b.plays - a.plays);
}

// Die Längen aller je gehörten Titel (Kennung → Sekunden) ändern sich praktisch nie. Mit lengthsFile liegen sie auf
// der Platte und werden nach einem Neustart nicht neu bei Jellyfin geholt (das waren 650–970 ms der ersten
// Auswertung). Ohne die Angabe bleibt alles im Speicher.
const LENGTHS_VERSION = 1;
function readLengths(file) {
  const found = new Map();
  if (!file) return found;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved?.v === LENGTHS_VERSION && saved.lengths && typeof saved.lengths === 'object') {
      for (const [id, seconds] of Object.entries(saved.lengths)) if (ID.test(id) && Number.isFinite(seconds) && seconds > 0) found.set(id, seconds);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`${file} ist nicht lesbar und wird neu aufgebaut: ${err.message}`);
  }
  return found;
}
// Erst auf das Laufwerk, dann umbenennen: Nach einem Stromausfall steht sonst eine halbe Datei da
function writeLengths(file, lengths) {
  const tmp = `${file}.tmp`;
  const handle = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeFileSync(handle, JSON.stringify({ v: LENGTHS_VERSION, lengths: Object.fromEntries(lengths) }));
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  fs.renameSync(tmp, file);
}

// request(pfad, init) fragt Jellyfin und bringt Adresse und Anmeldung selbst mit
// options.lengthsFile: Datei für die gemerkten Titellängen (optional, siehe oben)
// options.namesFor(Konto): liefert (Kennung) → Name, wie dieses Konto andere sieht (Anzeigenamen, names.js; optional)
export function createStats(request, { lengthsFile = null, namesFor = null } = {}) {
  // Ein einzelner Serverfehler von Jellyfin soll die Auswertung nicht kippen: einmal neu versuchen
  async function jf(pathname, init) {
    const first = await request(pathname, init);
    if (first.status < 500) return first;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return request(pathname, init);
  }

  // Abfragen an „Playback Reporting“ laufen nacheinander, nie gleichzeitig. Das Plugin öffnet die SQLite-Datei bei
  // jeder Anfrage neu (journal_mode „delete“); laufen mehrere gleichzeitig oder speichert es gerade eine Wiedergabe,
  // antwortet es mit 500 „database is locked“. So am 10.12. abends: 171 Fehler in einer halben Stunde, Wiedergaben
  // und Statistik in der App leer. Darum eine Schlange und bei 500 mehrere Versuche mit wachsender Pause.
  let usageQueue = Promise.resolve();
  const USAGE_WAITS = [300, 800, 1500];
  function usage(sql) {
    const run = usageQueue.then(() => usageOnce(sql));
    usageQueue = run.catch(() => {});
    return run;
  }
  async function usageOnce(sql) {
    const init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ CustomQueryString: sql, ReplaceUserId: false }),
    };
    // Auch eine abgerissene Verbindung (Jellyfin startet neu) ist einen neuen Versuch wert, eine Zeitüberschreitung nicht:
    // Sie hat die Schlange schon lange genug aufgehalten
    const ask = () => request('/user_usage_stats/submit_custom_query', init).catch((err) => (err.name === 'TimeoutError' ? Promise.reject(err) : { status: 599, err }));
    let upstream = await ask();
    for (const wait of USAGE_WAITS) {
      if (upstream.status < 500) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
      upstream = await ask();
    }
    if (upstream.err) throw upstream.err;
    if (!upstream.ok) {
      throw failure(
        upstream.status === 404 ? 'In Jellyfin fehlt das Plugin „Playback Reporting“.' : upstream.status === 403 ? 'Die Statistik braucht ein Jellyfin-Konto mit Administratorrechten.' : `Jellyfin meldet Fehler ${upstream.status}.`,
        upstream.status
      );
    }
    return (await upstream.json()).results || [];
  }

  // Welche Künstler ein Bild haben, ist Beiwerk: Scheitert das, fehlt nur das Bild
  const picturedOf = async (ids, userId) => {
    const items = await itemsById(ids, userId).catch(() => new Map());
    return new Set(ids.filter((id) => items.get(id)?.ImageTags?.Primary));
  };

  // Titel, Alben und Künstler nachschlagen. Gemerkt für 10 Minuten (die Bibliothek ändert sich selten, und jede
  // Auswertung fragt großteils dieselben an); was fehlt, kommt in Portionen von 150, höchstens sechs gleichzeitig (nach
  // einem Neustart sind es bei großen Bibliotheken über hundert Portionen, alle auf einmal überlasten Jellyfin).
  // Gemessen am 5.12.: 90 Tage brauchten vier Portionen à 190 KB nacheinander, rund 400 ms von 500.
  // Scheitert eine Portion, scheitert der Aufruf: Fehlende Titel sähen sonst aus wie aus der Bibliothek gelöschte.
  const itemCache = new Map();
  const ITEM_TTL = 10 * 60 * 1000;
  const ITEM_LANES = 6;
  let itemsSwept = 0;
  async function itemsById(ids, userId) {
    const found = new Map();
    const now = Date.now();
    const missing = [];
    for (const id of ids) {
      const hit = itemCache.get(`${userId}:${id}`);
      if (hit && now - hit.at < ITEM_TTL) found.set(id, hit.item);
      else missing.push(id);
    }
    const parts = [];
    for (let i = 0; i < missing.length; i += 150) parts.push(missing.slice(i, i + 150));
    const fetchParts = async () => {
      while (parts.length) {
        const query = new URLSearchParams({ userId, ids: parts.shift().join(','), limit: '150' });
        const upstream = await jf(`/Items?${query}`);
        if (upstream.status >= 500 || upstream.status === 429) throw failure(`Jellyfin meldet Fehler ${upstream.status}.`, 502);
        if (!upstream.ok) continue;
        for (const item of (await upstream.json()).Items) {
          found.set(item.Id, item);
          itemCache.set(`${userId}:${item.Id}`, { at: now, item });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(ITEM_LANES, parts.length) }, fetchParts));
    // Abgelaufenes wegräumen: Die vollen Einträge einer großen Bibliothek belegen sonst dauerhaft über 100 MB
    if (now - itemsSwept >= ITEM_TTL) {
      itemsSwept = now;
      for (const [key, hit] of itemCache) if (now - hit.at >= ITEM_TTL) itemCache.delete(key);
    }
    return found;
  }

  // „Woche“ und „2 Wochen“ beginnen am Montag ('weekday 1': der nächste Montag, heute eingeschlossen), „month“ und
  // „year“ am Ersten des Kalendermonats bzw. am 1. Januar, alles andere zählt die letzten Tage
  const since = (days) => {
    if (!days) return '';
    if (days === 'month') return ` AND DateCreated >= datetime('now', 'localtime', 'start of month')`;
    if (days === 'year') return ` AND DateCreated >= datetime('now', 'localtime', 'start of year')`;
    if (days === 'lastWeek') {
      const monday = "'now', 'localtime', 'start of day', '-6 days', 'weekday 1'";
      return ` AND DateCreated >= datetime(${monday}, '-7 days') AND DateCreated < datetime(${monday})`;
    }
    if (days === 'lastMonth') return ` AND DateCreated >= datetime('now', 'localtime', 'start of month', '-1 month') AND DateCreated < datetime('now', 'localtime', 'start of month')`;
    if (days === 'lastYear') return ` AND DateCreated >= datetime('now', 'localtime', 'start of year', '-1 year') AND DateCreated < datetime('now', 'localtime', 'start of year')`;
    const start = days === 7 || days === 14 ? `'-6 days', 'weekday 1', '-${days - 7} days'` : `'-${days - 1} days'`;
    return ` AND DateCreated >= datetime('now', 'localtime', 'start of day', ${start})`;
  };

  // Welche Wiedergaben zählen und wie lange. Das Protokoll kennt die Titellänge nicht: Die Bibliothek liefert sie
  // für alles, was je lief (Längen ändern sich nicht, also wird gemerkt), und die Abfrage bekommt sie als kleine
  // Tabelle dazu (Spalten: Kennung, nötige Sekunden für „gehört“, Länge).
  //   heard    ab STRICT_SINCE zählt eine Wiedergabe ab der Hälfte, spätestens nach 4 Minuten (secondsNeeded; ohne
  //            bekannte Länge ab 20 s). Vor dem Stichtag reichten 20 s.
  //   seconds  Hördauer eines Eintrags, höchstens so lang wie der Titel (ohne bekannte Länge höchstens 10 Min.).
  //            PlayDuration läuft bei Pause weiter: Einzelne Einträge hatten bis zu 19 Stunden, und mit der alten
  //            Grenze von 10 Minuten zählte ein vergessener 2:30-Titel viermal (Maxim 6.12.).
  const lengths = readLengths(lengthsFile);
  // Titel, die Jellyfin nicht (mehr) kennt, nicht bei jeder Auswertung erneut fragen
  const gone = new Map();
  let ruleAt = 0;
  let rulePending = null;
  async function heardRule(userId) {
    if (rulePending && Date.now() - ruleAt < 60 * 1000) return rulePending;
    ruleAt = Date.now();
    rulePending = (async () => {
      const rows = await usage(`SELECT DISTINCT ItemId FROM PlaybackActivity WHERE ItemType = 'Audio'`);
      const ids = rows.map((row) => String(row[0])).filter((id) => ID.test(id));
      const missing = ids.filter((id) => !lengths.has(id) && !(Date.now() - (gone.get(id) || 0) < GONE_TTL));
      if (missing.length) {
        const items = await itemsById(missing, userId);
        let added = false;
        for (const id of missing) {
          if (items.get(id)?.RunTimeTicks) {
            lengths.set(id, items.get(id).RunTimeTicks / 1e7);
            added = true;
          } else gone.set(id, Date.now());
        }
        if (added && lengthsFile) {
          try {
            writeLengths(lengthsFile, lengths);
          } catch (err) {
            console.error(`${lengthsFile} nicht gespeichert: ${err.message}`);
          }
        }
      }
      const values = ids.filter((id) => lengths.has(id)).map((id) => `('${id}', ${secondsNeeded(lengths.get(id))}, ${Math.ceil(lengths.get(id))})`);
      return {
        // Das Plus vor ItemId ist Absicht: Ohne es legt SQLite für die kleine Tabelle keinen Index an (die Spalte ist als
        // TEXT vereinbart, die Werte nicht) und liest sie für jede Wiedergabe ganz durch. Gemessen am 22.12. mit 100.000
        // Wiedergaben und 20.000 Titeln: 20 ms statt 9 s je Abfrage, und so lange sperrte sie auch die Datenbank.
        join: ` LEFT JOIN (VALUES ${values.join(', ') || "('', 20, 600)"}) AS need ON need.column1 = +ItemId`,
        seconds: 'MIN(PlayDuration, COALESCE(need.column3, 600))',
        heard: `(CASE WHEN DateCreated < '${STRICT_SINCE}' THEN PlayDuration >= 20 ELSE PlayDuration >= COALESCE(need.column2, 20) END)`,
      };
    })();
    rulePending.catch(() => {
      rulePending = null;
    });
    return rulePending;
  }

  // Wiedergaben je Titel für Album- und Playlistseiten (Spalte „Wiedergaben“), nach derselben Regel wie die Statistik.
  // Jellyfins eigener Zähler (UserData.PlayCount) zählt Musik beim Start und beim Ende und auch abgebrochene Titel: rund
  // doppelt so viel (Crème Brûlée 57 statt 27, Maxim 6.12.). Höchstens 300 Titel je Anfrage, eine Minute gemerkt.
  // everyone: alle Konten des Servers zusammen wie die weltweiten Zahlen bei Spotify (Maxim 6.12.). Konten, die sich
  // aus dem Vergleich herausgenommen haben (skip), zählen dann nicht mit, das eigene immer.
  // fresh: am Gemerkten vorbei neu zählen. Das fragt die App, wenn gerade ein Titel der offenen Seite zu Ende gehört
  // wurde, damit die Zahl gleich steigt (web/src/heardPlays.js); das Ergebnis wird für alle anderen neu gemerkt.
  const playsCache = new Map();
  async function plays(userId, ids, { everyone = false, skip = new Set(), fresh = false } = {}) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const list = [...new Set(ids)].filter((id) => ID.test(id)).slice(0, 300).sort();
    if (!list.length) return {};
    const left = [...skip].filter((id) => ID.test(id) && id !== userId).sort();
    const who = everyone ? (left.length ? `UserId NOT IN (${left.map((id) => `'${id}'`).join(', ')})` : '1 = 1') : `UserId = '${userId}'`;
    const key = `${everyone ? `alle-${left.join('+')}` : userId}:${list.join(',')}`;
    const cached = playsCache.get(key);
    if (!fresh && cached && Date.now() - cached.at < 60 * 1000) return cached.data;
    const rule = await heardRule(userId);
    const rows = await usage(
      `SELECT ItemId, COUNT(*) FROM PlaybackActivity${rule.join} WHERE ItemType = 'Audio' AND ${who} AND ${rule.heard} AND ItemId IN (${list.map((id) => `'${id}'`).join(', ')}) GROUP BY 1`
    );
    const data = Object.fromEntries(list.map((id) => [id, 0]));
    for (const [id, count] of rows) if (Object.hasOwn(data, id)) data[id] = Number(count);
    playsCache.set(key, { at: Date.now(), data });
    if (playsCache.size > 500) playsCache.clear();
    return data;
  }

  // ── Ein Konto ──
  const ownCache = new Map();
  async function own(userId, range) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    newDay();
    // Eine Minute: Wer von einem Album zur Statistik zurückkehrt, soll gerade Gehörtes schon sehen
    return cached(ownCache, `${userId}:${range}`, 60 * 1000, () => ownNow(userId, range), { keep: KEEP });
  }
  async function ownNow(userId, range) {
    const days = RANGES[range];
    const rule = await heardRule(userId);
    const where = `FROM PlaybackActivity${rule.join} WHERE ItemType = 'Audio' AND UserId = '${userId}' AND ${rule.heard}` + since(days);
    // Eine nach der anderen: usage() reiht sie ohnehin auf, und scheitert die erste, halten die übrigen niemanden mehr auf
    const totals = await usage(`SELECT COUNT(*), SUM(${rule.seconds}), COUNT(DISTINCT ItemId), COUNT(DISTINCT date(DateCreated)), MIN(date(DateCreated)) ${where}`);
    const perDay = await usage(`SELECT date(DateCreated), COUNT(*), SUM(${rule.seconds}) ${where} GROUP BY 1 ORDER BY 1`);
    const heat = await usage(`SELECT strftime('%w', DateCreated), strftime('%H', DateCreated), SUM(${rule.seconds}) ${where} GROUP BY 1, 2`);
    // Alle Titel des Zeitraums, nicht nur die meistgehörten: Künstler und Alben werden daraus zusammengezählt. Mit
    // LIMIT 600 fehlten ab gut 600 verschiedenen Titeln die seltenen, und „Jahr“ hatte weniger als „90 Tage“
    // (Kanye West 831 gegen 839, Maxim 6.12.). Die Grenze unten fängt nur Ausreißer ab.
    const top = await usage(`SELECT ItemId, COUNT(*), SUM(${rule.seconds}) ${where} GROUP BY 1 ORDER BY 2 DESC LIMIT 20000`);

    const items = await itemsById(top.map((row) => row[0]), userId);
    const tracks = [];
    const artists = new Map();
    const albums = new Map();
    for (const [id, plays, seconds] of top) {
      const item = items.get(id);
      if (!item) continue; // inzwischen aus der Bibliothek gelöscht
      const count = Number(plays);
      // Pro Titel zählt höchstens seine echte Länge je Wiedergabe
      const length = item.RunTimeTicks ? item.RunTimeTicks / 1e7 : 600;
      const time = Math.min(Number(seconds), count * length);
      tracks.push({ item, plays: count });
      // Dem Künstler des Titels zugerechnet, wie es auch Last.fm tut
      const artist = item.ArtistItems?.[0] || item.AlbumArtists?.[0];
      if (artist) {
        const entry = artists.get(artist.Id) || { id: artist.Id, name: artist.Name, plays: 0, seconds: 0 };
        entry.plays += count;
        entry.seconds += time;
        artists.set(artist.Id, entry);
      }
      if (item.AlbumId) {
        const entry = albums.get(item.AlbumId) || { id: item.AlbumId, name: item.Album, artist: item.AlbumArtist || '', hasImage: Boolean(item.AlbumPrimaryImageTag), plays: 0, seconds: 0 };
        entry.plays += count;
        entry.seconds += time;
        albums.set(item.AlbumId, entry);
      }
    }
    const topArtists = [...artists.values()].sort((a, b) => b.plays - a.plays).slice(0, 40);
    const pictured = await picturedOf(topArtists.map((a) => a.id), userId);
    for (const artist of topArtists) artist.hasImage = pictured.has(artist.id);

    const row = totals[0] || [];
    return {
      range,
      days,
      plays: Number(row[0] || 0),
      seconds: Number(row[1] || 0),
      tracks: Number(row[2] || 0),
      activeDays: Number(row[3] || 0),
      since: row[4] || null,
      perDay: perDay.map(([date, plays, seconds]) => ({ date, plays: Number(plays), seconds: Number(seconds) })),
      heat: heat.map(([weekday, hour, seconds]) => ({ weekday: Number(weekday), hour: Number(hour), seconds: Number(seconds) })),
      topTracks: mergeVersions(tracks).slice(0, 60),
      topArtists,
      topAlbums: [...albums.values()].sort((a, b) => b.plays - a.plays).slice(0, 40),
    };
  }

  // ── Alle Konten nebeneinander ──
  // Von jedem Titel nur, was der Vergleich zeigt. Die Bibliothek ist für alle dieselbe, also wird gemerkt.
  const KNOWN_MAX = 100000;
  const known = new Map();
  const goneAt = new Map(); // was Jellyfin nicht kennt (known: null), wird nach GONE_TTL noch einmal gefragt
  async function describe(ids, userId) {
    const missing = ids.filter((id) => !known.has(id) || (known.get(id) === null && Date.now() - goneAt.get(id) >= GONE_TTL));
    if (!missing.length) return;
    const items = await itemsById(missing, userId);
    // Platz schaffen, aber nie auf Kosten der Titel, um die es gerade geht
    if (known.size + missing.length > KNOWN_MAX) {
      const needed = new Set(ids);
      for (const id of known.keys()) if (!needed.has(id)) known.delete(id);
      for (const id of goneAt.keys()) if (!needed.has(id)) goneAt.delete(id);
    }
    for (const id of missing) {
      const item = items.get(id);
      const artist = item?.ArtistItems?.[0] || item?.AlbumArtists?.[0];
      if (item) goneAt.delete(id);
      else goneAt.set(id, Date.now());
      known.set(
        id,
        item
          ? { id, name: item.Name, artist: item.Artists?.[0] || item.AlbumArtist || artist?.Name || '', artistId: artist?.Id || null, artistName: artist?.Name || '', albumId: item.AlbumId || null, album: item.Album || '', albumArtist: item.AlbumArtist || artist?.Name || '', hasImage: Boolean(item.AlbumPrimaryImageTag), song: songKey(item), ms: item.RunTimeTicks ? item.RunTimeTicks / 1e4 : 0 }
          : null
      );
    }
  }

  // Die Zahlen eines Zeitraums ändern sich langsam, was gerade läuft dagegen ständig
  // stale: Solange ein älterer Stand jünger ist, kommt er sofort zurück und der neue wird im Hintergrund gerechnet.
  // Für „Alles“ wichtig: Die Auswertung braucht kalt gut 4 s (18.12. gemessen), und das Profil eines Freundes wartete
  // nach jeder Minute erneut darauf. Ein Fehler beim Auffrischen lässt den alten Stand stehen.
  // keep: So lange springt der letzte gute Stand ein, wenn das Neurechnen scheitert (Jellyfin meldet kurz 500). Absagen
  // wie 403 oder 404 gehen immer durch.
  const cached = (store, key, ttl, load, { stale = 0, keep = 0 } = {}) => {
    const hit = store.get(key);
    const age = hit ? Date.now() - hit.at : Infinity;
    if (age < ttl || (hit && Date.now() < (hit.retryAt || 0))) return hit.value;
    if (hit?.settled && age < stale) {
      if (!hit.refreshing) {
        hit.refreshing = true;
        const next = load();
        next.then(
          () => store.get(key) === hit && store.set(key, { at: Date.now(), value: next, settled: true }),
          () => Object.assign(hit, { refreshing: false, retryAt: Date.now() + RETRY_AFTER })
        );
      }
      return hit.value;
    }
    const spare = hit?.settled && age < keep ? hit : null;
    const entry = { at: Date.now(), settled: false };
    entry.value = load().then(
      (data) => {
        entry.settled = true;
        return data;
      },
      (err) => {
        const mine = store.get(key) === entry;
        if (!spare || (err.status >= 400 && err.status < 500)) {
          if (mine) store.delete(key);
          throw err;
        }
        spare.retryAt = Date.now() + RETRY_AFTER;
        if (mine) store.set(key, spare);
        return spare.value;
      }
    );
    store.set(key, entry);
    return entry.value;
  };
  // Um Mitternacht beginnen Woche, Monat und Jahr womöglich neu: Was gestern gerechnet wurde, gilt dann nicht mehr
  let today = '';
  function newDay() {
    const day = new Date().toDateString();
    if (day === today) return;
    today = day;
    for (const store of [ownCache, periods, records]) for (const key of store.keys()) if (!key.endsWith('all')) store.delete(key);
  }
  const periods = new Map();
  const live = new Map();

  const period = (range, userId) => {
    newDay();
    const load = async () => {
      const rule = await heardRule(userId);
      const where = `FROM PlaybackActivity${rule.join} WHERE ItemType = 'Audio' AND ${rule.heard}` + since(RANGES[range]);
      const [totals, perItem] = await Promise.all([
        usage(`SELECT UserId, COUNT(*), SUM(${rule.seconds}), COUNT(DISTINCT ItemId), COUNT(DISTINCT date(DateCreated)) ${where} GROUP BY 1`),
        // Alle Konten zusammen: Mit 20000 fehlten bei vielen verschiedenen Titeln die selten gehörten
        usage(`SELECT UserId, ItemId, COUNT(*), SUM(${rule.seconds}) ${where} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 200000`),
      ]);
      await describe([...new Set(perItem.map((row) => row[1]))], userId);
      const people = new Map();
      for (const [id, plays, seconds, tracks, activeDays] of totals) {
        people.set(id, { plays: Number(plays), seconds: Number(seconds), tracks: Number(tracks), activeDays: Number(activeDays), items: new Map(), times: new Map(), artists: new Map() });
      }
      for (const [id, itemId, plays, seconds] of perItem) {
        const person = people.get(id);
        const item = known.get(itemId);
        if (!person || !item) continue;
        person.items.set(itemId, Number(plays));
        person.times.set(itemId, Number(seconds) || 0);
        if (item.artistId) person.artists.set(item.artistId, (person.artists.get(item.artistId) || 0) + Number(plays));
      }
      return people;
    };
    return cached(periods, range, 60 * 1000, load, { stale: range === 'all' ? 30 * 60 * 1000 : 0, keep: KEEP });
  };

  const now = (userId) =>
    cached(live, 'now', 10 * 1000, async () => {
      const [users, sessions, last] = await Promise.all([
        jf('/Users').then((res) => (res.ok ? res.json() : Promise.reject(failure(`Jellyfin meldet Fehler ${res.status}.`, res.status)))),
        jf('/Sessions?activeWithinSeconds=300')
          .then((res) => (res.ok ? res.json() : []))
          .catch(() => []),
        // Wie lange der letzte Titel her ist, rechnet die Datenbank aus: Sie führt die Ortszeit des Servers
        usage(`SELECT UserId, ItemId, CAST(strftime('%s', 'now', 'localtime') - strftime('%s', MAX(DateCreated)) AS INTEGER) FROM PlaybackActivity WHERE ItemType = 'Audio' GROUP BY 1`),
      ]);
      const playing = new Map();
      for (const session of sessions) {
        const item = session.NowPlayingItem;
        if (item?.Type !== 'Audio' || !session.UserId) continue;
        const entry = { itemId: item.Id, paused: Boolean(session.PlayState?.IsPaused) };
        if (!playing.has(session.UserId) || !entry.paused) playing.set(session.UserId, entry);
      }
      const recent = new Map(last.map(([id, itemId, seconds]) => [id, { itemId, secondsAgo: Math.max(0, Number(seconds) || 0) }]));
      // Ohne die Namen fehlt nur die Zeile „hört gerade“, nicht der ganze Vergleich
      await describe([...new Set([...playing.values(), ...recent.values()].map((entry) => entry.itemId))], userId).catch(() => {});
      return { users: users.filter((user) => !user.Policy?.IsDisabled).map((user) => ({ id: user.Id, name: user.Name })), playing, recent };
    }, { keep: 2 * 60 * 1000 });

  // Freunde stehen mit ihrem Anzeigenamen da; klappt das nicht, bleiben die Kontonamen
  async function named(viewer, users) {
    const nameOf = await namesFor?.(viewer).catch(() => null);
    return nameOf ? users.map((user) => ({ ...user, name: nameOf(user.id) || user.name })) : users;
  }

  const nowEntry = (latest, current) =>
    latest && track(latest.itemId) ? { item: track(latest.itemId), playing: Boolean(current), paused: Boolean(current?.paused), secondsAgo: latest.secondsAgo } : null;

  // Was ein Konto gerade hört oder zuletzt gehört hat (Profil eines Freundes); null, wenn nichts bekannt ist
  async function nowOf(userId) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const { playing, recent } = await now(userId);
    const current = playing.get(userId);
    return nowEntry(current ? { ...current, secondsAgo: 0 } : recent.get(userId), current);
  }

  // Die letzten 20 gehörten Titel eines Kontos, neueste zuerst
  async function recent(userId) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const rule = await heardRule(userId);
    const rows = await usage(`SELECT ItemId, DateCreated FROM PlaybackActivity${rule.join} WHERE ItemType = 'Audio' AND UserId = '${userId}' AND ${rule.heard} ORDER BY DateCreated DESC LIMIT 20`);
    await describe([...new Set(rows.map((row) => row[0]))], userId);
    return rows.map(([id, at]) => ({ track: track(id), at })).filter((entry) => entry.track);
  }

  // Wie ähnlich zwei hören: der Winkel zwischen ihren Künstlern, die Wurzel dämpft Dauerschleifen
  function match(mine, theirs) {
    if (!mine.size || !theirs.size) return null;
    let dot = 0;
    let a = 0;
    let b = 0;
    for (const [id, plays] of mine) {
      a += plays;
      if (theirs.has(id)) dot += Math.sqrt(plays * theirs.get(id));
    }
    for (const plays of theirs.values()) b += plays;
    return Math.round((dot / Math.sqrt(a * b)) * 100);
  }
  const both = (mine, theirs) =>
    [...mine]
      .filter(([id]) => theirs.has(id))
      .map(([id, plays]) => ({ id, mine: plays, theirs: theirs.get(id) }))
      .sort((x, y) => Math.min(y.mine, y.theirs) - Math.min(x.mine, x.theirs) || y.mine + y.theirs - (x.mine + x.theirs));
  const track = (id) => {
    const item = known.get(id);
    return item && { id, name: item.name, artist: item.artist, albumId: item.albumId, hasImage: item.hasImage };
  };
  const artistNames = () => new Map([...known.values()].filter((item) => item?.artistId).map((item) => [item.artistId, item.artistName]));

  // Je Auswertung eine eigene Zuordnung. Verborgene Konten dürfen auch die Wahl der Version nicht beeinflussen.
  function recordings() {
    const leadOf = new Map(); // songKey → [Id des Eintrags, der für den Song steht]
    return (itemId) => {
      const item = known.get(itemId);
      if (!item?.song) return itemId;
      const twins = leadOf.get(item.song) || [];
      const twin = twins.find((id) => sameLength(known.get(id)?.ms, item.ms));
      if (twin) return twin;
      leadOf.set(item.song, [...twins, itemId]);
      return itemId;
    };
  }

  const records = new Map();
  // Nur echte Hörtage. Importe haben oft einen gemeinsamen Zeitstempel, ältere Einträge keinen Client.
  async function recordRows(userId, range, personal) {
    const rule = await heardRule(userId);
    const where = `FROM PlaybackActivity${rule.join} WHERE ItemType = 'Audio' AND ${rule.heard}${since(RANGES[range])}
      AND COALESCE(ClientName, '') NOT IN ('Last.fm Import', 'Nachtrag Import')`;
    if (!personal) return usage(`SELECT date(DateCreated), UserId, SUM(${rule.seconds}) ${where} GROUP BY 1, 2`);
    const rows = await usage(`SELECT date(DateCreated), ItemId, COUNT(*) ${where} AND UserId = '${userId}' GROUP BY 1, 2 ORDER BY 1, 3 DESC`);
    await describe([...new Set(rows.map((row) => row[1]))], userId);
    let date, counts, songId, best = null;
    for (const [day, id, n] of rows) {
      if (!known.get(id)?.name) continue;
      if (day !== date) {
        date = day;
        counts = new Map();
        songId = recordings();
      }
      const key = songId(id);
      const plays = (counts.get(key) || 0) + Number(n);
      counts.set(key, plays);
      if (plays > (best?.plays ?? 2)) {
        const item = known.get(key);
        best = { date, plays, name: item.name, artist: item.artist, image: item.hasImage ? item.albumId : null };
      }
    }
    return best;
  }

  async function special(userId, range, hidden = new Set()) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    newDay();
    const year = range === 'year' || range === 'lastYear';
    const result = { range, obsession: await cached(records, `${userId}:${range}`, 60000, () => recordRows(userId, range, true)) };
    if (!year && range !== 'month' && range !== 'lastMonth') return result;
    // Nur Rohdaten teilen. Freigaben, Blockierungen und Anzeigenamen gelten für genau diesen Aufruf.
    const rows = await cached(records, range, 60000, () => recordRows(userId, range, false));
    const { users } = await now(userId);
    const visible = await named(userId, users.filter(({ id }) => id === userId || !hidden.has(id)));
    const names = new Map(visible.map(({ id, name }) => [id, name]));
    const days = new Map();
    for (const [date, id, seconds] of rows) {
      if (!names.has(id) || !(seconds > 0)) continue;
      const day = days.get(date) || { date, seconds: 0, people: [] };
      day.seconds += Number(seconds);
      day.people.push({ name: names.get(id), seconds: Number(seconds) });
      days.set(date, day);
    }
    for (const day of days.values()) {
      if (day.people.length >= 2 && day.seconds > (result.summit?.seconds || 0)) result.summit = day;
    }
    if (!year) return result;
    const people = await period(range, userId);
    const active = visible.filter(({ id }) => people.get(id)?.seconds > 0);
    const mine = people.get(userId);
    const artists = [...(mine?.artists || [])].sort((a, b) => b[1] - a[1]).slice(0, 40);
    const labels = artistNames();
    // Die meistgehörte Version steht für die Aufnahme. Nur die eigenen Kennungen gehen an die lokale SongDNA.
    const ownSongs = new Map(), lead = recordings();
    for (const [id, plays] of mine?.items || []) {
      const key = lead(id);
      ownSongs.set(key, (ownSongs.get(key) || 0) + plays);
    }
    result.top = {
      ids: [...ownSongs].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([id]) => id),
      artists: artists.slice(0, 5).map(([id]) => labels.get(id)),
    };
    if (active.length < 2) return result;
    const tracks = new Set(), allArtists = new Set(), songId = recordings();
    const server = { seconds: 0, people: [] };
    for (const { id, name } of active) {
      const person = people.get(id);
      server.people.push({ name, seconds: person.seconds });
      server.seconds += person.seconds;
      for (const key of person.items.keys()) tracks.add(songId(key));
      for (const key of person.artists.keys()) allArtists.add(key);
    }
    result.server = { ...server, tracks: tracks.size, artists: allArtists.size };
    for (const [id, plays] of artists) {
      if (plays < 10 || !labels.get(id)) continue;
      const total = active.reduce((sum, user) => sum + (people.get(user.id).artists.get(id) || 0), 0);
      const best = result.territory;
      // Bei gleichem Anteil gewinnt dank Sortierung der öfter gehörte Künstler.
      if (!best || plays * best.total > best.plays * total) result.territory = { name: labels.get(id), image: id, plays, total };
    }
    return result;
  }

  // hidden: Konten, die ihre Hördaten nicht teilen. Das eigene Konto sieht sich immer.
  // hideNow: Konten mit showNow=false; ihr Eintrag hat kein now-Feld. hideTop: Konten mit showTop=false; ihre
  // Top-Künstler und ihr Top-Titel bleiben leer (die Felder bleiben, ältere Apps lesen sie ungeprüft)
  async function compare(userId, range, hidden = new Set(), hideNow = new Set(), hideTop = new Set()) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const [people, { users: accounts, playing, recent }] = await Promise.all([period(range, userId), now(userId)]);
    const users = await named(userId, accounts);
    const names = artistNames();
    const empty = { plays: 0, seconds: 0, tracks: 0, activeDays: 0, items: new Map(), times: new Map(), artists: new Map() };
    const me = people.get(userId) || empty;

    const list = users
      .filter((user) => user.id === userId || (!hidden.has(user.id) && recent.has(user.id)))
      .map((user) => {
        const person = people.get(user.id) || empty;
        const isMe = user.id === userId;
        const topHidden = !isMe && hideTop.has(user.id);
        const current = playing.get(user.id);
        const latest = current ? { ...current, secondsAgo: 0 } : recent.get(user.id);
        const top = topHidden ? null : [...person.items].sort((a, b) => b[1] - a[1])[0];
        return {
          id: user.id,
          name: user.name,
          me: isMe,
          plays: person.plays,
          seconds: person.seconds,
          tracks: person.tracks,
          activeDays: person.activeDays,
          topArtists: [...(topHidden ? [] : person.artists)]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([id, plays]) => ({ id, name: names.get(id) || '', plays })),
          topTrack: top ? { ...track(top[0]), plays: top[1] } : null,
          ...(hideNow.has(user.id) ? {} : { now: nowEntry(latest, current) }),
          match: isMe ? null : match(me.artists, person.artists),
          shared: isMe
            ? null
            : {
                artists: both(me.artists, person.artists)
                  .slice(0, 8)
                  .map((entry) => ({ ...entry, name: names.get(entry.id) || '' })),
                tracks: both(me.items, person.items)
                  .slice(0, 6)
                  .map((entry) => ({ ...track(entry.id), mine: entry.mine, theirs: entry.theirs })),
              },
        };
      })
      .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays || a.name.localeCompare(b.name));
    // Top-Songs mit Freunden: die Titel aller sichtbaren Konten zusammengezählt, mit wer sie gehört hat
    // Single und Album derselben Aufnahme zählen als ein Song (wie web/src/sameSong.js): gleicher Name, gleiche
    // Künstler, Länge ±2 s. Der meistgehörte Eintrag steht für den Song.
    const together = new Map();
    const songId = recordings();
    for (const user of list) {
      for (const [itemId, plays] of (people.get(user.id) || empty).items) {
        const key = songId(itemId);
        const entry = together.get(key) || { plays: 0, listeners: [], best: { id: itemId, plays: 0 } };
        entry.plays += plays;
        const listener = entry.listeners.find((l) => l.id === user.id);
        if (listener) listener.plays += plays;
        else entry.listeners.push({ id: user.id, name: user.name, plays });
        entry.versions = { ...entry.versions, [itemId]: (entry.versions?.[itemId] || 0) + plays };
        together.set(key, entry);
      }
    }
    // Für den Song steht die meistgehörte Version
    const leadId = (key, entry) => Object.entries(entry.versions || { [key]: 0 }).sort((a, b) => b[1] - a[1])[0][0];
    // Die Statistik „Freunde“ zeigt alle sichtbaren Konten zusammen wie ein einziges (Maxim 8.12.): Minuten,
    // Wiedergaben, Top-Künstler und Top-Alben, zusammengezählt aus den Titeln, mit wer wie viel beigetragen hat
    const artistsTogether = new Map();
    const albumsTogether = new Map();
    const add = (map, key, base, user, plays, seconds) => {
      const entry = map.get(key) || { ...base, plays: 0, seconds: 0, listeners: new Map() };
      entry.plays += plays;
      entry.seconds += seconds;
      entry.listeners.set(user.id, { id: user.id, name: user.name, plays: (entry.listeners.get(user.id)?.plays || 0) + plays });
      map.set(key, entry);
    };
    for (const user of list) {
      const { items, times } = people.get(user.id) || empty;
      for (const [itemId, plays] of items) {
        const item = known.get(itemId);
        if (!item) continue;
        const seconds = times.get(itemId) || 0;
        if (item.artistId) add(artistsTogether, item.artistId, { id: item.artistId, name: item.artistName }, user, plays, seconds);
        if (item.albumId) add(albumsTogether, item.albumId, { id: item.albumId, name: item.album, artist: item.albumArtist, hasImage: item.hasImage }, user, plays, seconds);
      }
    }
    const ranked = (map, count) =>
      [...map.values()]
        .filter((entry) => entry.name)
        .sort((a, b) => b.plays - a.plays)
        .slice(0, count)
        .map((entry) => ({ ...entry, listeners: [...entry.listeners.values()].sort((a, b) => b.plays - a.plays) }));
    const group = {
      tracks: together.size,
      plays: list.reduce((sum, user) => sum + user.plays, 0),
      seconds: list.reduce((sum, user) => sum + user.seconds, 0),
      top: [...together]
        .sort((a, b) => b[1].plays - a[1].plays)
        .slice(0, 40)
        .map(([id, entry]) => ({ ...track(leadId(id, entry)), plays: entry.plays, listeners: entry.listeners.sort((a, b) => b.plays - a.plays) }))
        .filter((entry) => entry.name),
      artists: ranked(artistsTogether, 40),
      albums: ranked(albumsTogether, 40),
    };
    const pictured = await picturedOf(group.artists.map((a) => a.id), userId);
    for (const artist of group.artists) artist.hasImage = pictured.has(artist.id);
    return { range, days: RANGES[range], users: list, group };
  }

  // Die Wiedergaben zweier Konten über alles, was der Dienst hat (Zeitraum „Alles“), für „Was wir gemeinsam hören“
  // (gemeinsam.js, Rechte in friends.js). Dieselbe Auswertung und Hörregel wie Rangliste und Freunde-Statistik (period).
  // item(Kennung) kennt Titel und Künstler, hasImage(Künstlerkennungen) sagt, welche Künstler ein Bild haben.
  async function pair(userId, otherId) {
    if (!ID.test(userId) || !ID.test(otherId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const people = await period('all', userId);
    const mine = people.get(userId)?.items || new Map();
    const theirs = people.get(otherId)?.items || new Map();
    // known wird bei Überlauf gelichtet: Was fehlt, wird nachgefragt (sonst ginge ein Titel still verloren)
    await describe([...new Set([...mine.keys(), ...theirs.keys()])], userId);
    return {
      mine,
      theirs,
      item: (id) => known.get(id) || null,
      hasImage: (ids) => picturedOf(ids, userId),
    };
  }

  // Wer einen Song wie oft gehört hat (Antippen der Zahl „Wiedergaben“, Maxim 8.12.): dieselbe Hör-Regel wie plays,
  // über alle Versionen (ids), ohne Konten, die sich aus dem Vergleich herausgenommen haben (das eigene zählt immer)
  async function playsBy(userId, ids, { skip = new Set() } = {}) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const list = [...new Set(ids)].filter((id) => ID.test(id)).slice(0, 50);
    if (!list.length) return { total: 0, people: [] };
    const rule = await heardRule(userId);
    const [rows, { users }] = await Promise.all([
      usage(`SELECT UserId, COUNT(*) FROM PlaybackActivity${rule.join} WHERE ItemType = 'Audio' AND ${rule.heard} AND ItemId IN (${list.map((id) => `'${id}'`).join(', ')}) GROUP BY 1`),
      now(userId),
    ]);
    const names = new Map((await named(userId, users)).map((user) => [user.id, user.name]));
    const people = rows
      .map(([id, count]) => ({ id: String(id), plays: Number(count) }))
      .filter((p) => p.plays > 0 && names.has(p.id) && (p.id === userId || !skip.has(p.id)))
      .map((p) => ({ ...p, name: names.get(p.id), me: p.id === userId }))
      .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
    return { total: people.reduce((sum, p) => sum + p.plays, 0), people };
  }

  // Wer einen Künstler oder ein Album im Zeitraum wie oft gehört hat (Antippen in der Statistik „Ich“, Maxim 8.12.).
  // Aus derselben Auswertung wie Rangliste und Freunde-Statistik (period): je Konto die Titel des Künstlers (erster
  // Künstler des Titels, sonst Albumkünstler, wie dort) bzw. des Albums zusammengezählt. Wer nicht teilt, fehlt;
  // das eigene Konto zählt immer.
  async function playsIn(userId, range, { artistId = null, albumId = null } = {}, hidden = new Set()) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const target = ID.test(artistId || '') ? { key: 'artistId', id: artistId } : ID.test(albumId || '') ? { key: 'albumId', id: albumId } : null;
    if (!target) return { total: 0, people: [] };
    const [people, { users }] = await Promise.all([period(range, userId), now(userId)]);
    const names = new Map((await named(userId, users)).map((user) => [user.id, user.name]));
    const out = [];
    for (const [id, person] of people) {
      if (!names.has(id) || (id !== userId && hidden.has(id))) continue;
      let plays = 0;
      for (const [itemId, count] of person.items) if (known.get(itemId)?.[target.key] === target.id) plays += count;
      if (plays > 0) out.push({ id, plays, name: names.get(id), me: id === userId });
    }
    out.sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
    return { total: out.reduce((sum, p) => sum + p.plays, 0), people: out };
  }

  return { own, plays, playsBy, playsIn, compare, special, nowOf, recent, pair };
}
