import { recapDays } from './recapDays.js';
import { mergeVersions } from '../../sameSong.js';
import { groupedArtist } from '../../artistNames.js';
import { mondayOf, rangeSpan } from '../../../../server/week.js';
import { WEEKDAYS_LONG, dayLabel } from './common.js';
import { fold } from './coverKey.js';

// Lückenlose Reihe von Tagen; lange Zeiträume werden zu Wochen (Montag bis Sonntag) zusammengefasst. Woche,
// 2 Wochen und Monat stehen immer ganz da, auch mit den Tagen, die noch kommen; das Jahr reicht bis heute.
export function timeline(stats) {
  const byDate = new Map(stats.perDay.map((d) => [d.date, d]));
  const span = rangeSpan(stats.range);
  const week = span && stats.range !== 'year' ? span : null;
  const today = new Date();
  const first = span ? span.start : Number(stats.days) ? new Date(Date.now() - (stats.days - 1) * 86400000) : new Date(`${stats.since}T12:00:00`);
  const last = week ? week.end : new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  const days = [];
  for (let day = new Date(first.getFullYear(), first.getMonth(), first.getDate(), 12); day <= last; day.setDate(day.getDate() + 1)) {
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    days.push({ date, later: day.getTime() - 12 * 3600000 > today.getTime(), plays: byDate.get(date)?.plays || 0, seconds: byDate.get(date)?.seconds || 0 });
  }
  if (days.length <= 100) {
    return { unit: 'Tag', whole: Boolean(week), bars: days.map((d) => ({ ...d, label: dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'long' }) })) };
  }
  const weeks = [];
  // Die erste Woche ist meist angebrochen, ab dann geht es von Montag zu Montag
  const monday = (d) => mondayOf(`${d.date}T12:00:00`).getTime();
  for (let i = 0; i < days.length; ) {
    let end = i + 1;
    while (end < days.length && monday(days[end]) === monday(days[i])) end += 1;
    const chunk = days.slice(i, end);
    i = end;
    weeks.push({
      date: chunk[0].date,
      plays: chunk.reduce((sum, d) => sum + d.plays, 0),
      seconds: chunk.reduce((sum, d) => sum + d.seconds, 0),
      label: `Woche ab ${dayLabel(chunk[0].date, { day: 'numeric', month: 'long' })}`,
    });
  }
  return { unit: 'Woche', bars: weeks };
}

// Gehörte Minuten je Woche (Montag bis Sonntag), die jüngste zuletzt: für den Vergleich in der Minuten-Kachel
export function weeksOf(perDay, count) {
  const monday = (date) => {
    const day = new Date(`${date}T12:00:00`);
    day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    return day.toISOString().slice(0, 10);
  };
  const today = new Date();
  const key = (offset) => {
    const day = new Date(today);
    day.setDate(day.getDate() - offset * 7);
    return monday(`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`);
  };
  const seconds = new Map();
  const plays = new Map();
  for (const d of perDay) {
    seconds.set(monday(d.date), (seconds.get(monday(d.date)) || 0) + d.seconds);
    plays.set(monday(d.date), (plays.get(monday(d.date)) || 0) + d.plays);
  }
  // Vorwoche nur bis zum selben Wochentag wie heute: sonst stünde montags ein Tag gegen eine ganze Woche
  const todayIndex = (today.getDay() + 6) % 7;
  const previous = key(1);
  const soFar = { seconds: 0, plays: 0 };
  for (const d of perDay) {
    if (monday(d.date) !== previous) continue;
    if ((new Date(`${d.date}T12:00:00`).getDay() + 6) % 7 > todayIndex) continue;
    soFar.seconds += d.seconds;
    soFar.plays += d.plays;
  }
  const weeks = Array.from({ length: count }, (_, i) => {
    const start = key(count - 1 - i);
    return { start, seconds: seconds.get(start) || 0, plays: plays.get(start) || 0 };
  });
  return { weeks, previousSoFar: soFar };
}

// Von wann bis wann, wie bei Spotify „26. Okt. – 1. Nov.“
export function rangeLine(range, since) {
  const short = (date) => date.toLocaleDateString('de', { day: 'numeric', month: 'short' });
  if (range === 'all') return since ? `Seit ${dayLabel(since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Seit Beginn';
  const today = new Date();
  const span = rangeSpan(range);
  if (span) return `${short(span.start)} – ${short(range === 'year' ? today : new Date(span.end - 43200000))}`;
  const from = new Date(today);
  from.setDate(today.getDate() - (Number(range) - 1));
  return `${short(from)} – ${short(today)}`;
}

// Führt zwei Ranglisten zusammen. Was über diesen Server lief, wird auch zu Last.fm gemeldet – die Zahlen
// zu addieren würde doppelt zählen. Darum gilt je Eintrag die größere der beiden.
export function combine(server, lastfm, key) {
  const merged = new Map();
  for (const entry of server) merged.set(key(entry), { ...entry, server: entry.plays, lastfm: 0 });
  for (const entry of lastfm) {
    const id = key(entry);
    const known = merged.get(id);
    if (known) {
      known.lastfm = entry.plays;
      known.plays = Math.max(known.plays, entry.plays);
      known.image ??= entry.image;
    } else merged.set(id, { ...entry, server: 0, lastfm: entry.plays });
  }
  return [...merged.values()].sort((a, b) => b.plays - a.plays);
}

// Sammeleinträge wie „Jay-Z & Kanye West“ oder „Kanye West, Ty Dolla $ign“ sind keine eigenen Künstler: Ihre
// Wiedergaben (und Hörzeit) zählen für jeden Beteiligten, wie bei Spotify. „Mumford & Sons“ bleibt ganz (artistNames.js).
// Schlecht getaggte Dateien trennen mit „/“ („fakemink/Skepta“): zerlegt wird das ab drei Namen oder wenn einer davon
// bekannt ist, „AC/DC“ bleibt ganz.
export function namesIn(name, known) {
  const exists = (part) => known.has(fold(part));
  const slashed = String(name || '').split('/').map((part) => part.trim()).filter(Boolean);
  const pieces = slashed.length > 2 || (slashed.length === 2 && slashed.some(exists)) ? slashed : [name];
  return pieces.flatMap((piece) => groupedArtist(piece, exists) || [piece]);
}

export function splitGroups(list) {
  const names = new Set(list.map((a) => fold(a.name)));
  const out = new Map();
  const add = (entry) => {
    const key = fold(entry.name);
    const known = out.get(key);
    if (!known) return void out.set(key, { ...entry, ...(entry.listeners && { listeners: entry.listeners.map((l) => ({ ...l })) }) });
    known.plays += entry.plays;
    if (entry.seconds) known.seconds = (known.seconds || 0) + entry.seconds;
    if (!known.id && entry.id) Object.assign(known, { id: entry.id, hasImage: entry.hasImage });
    known.image ??= entry.image;
    for (const listener of entry.listeners || []) {
      const same = known.listeners?.find((l) => l.id === listener.id);
      if (same) same.plays += listener.plays;
      else known.listeners = [...(known.listeners || []), { ...listener }];
    }
  };
  for (const entry of list) {
    const parts = namesIn(entry.name, names);
    if (parts.length < 2) add(entry);
    else for (const name of parts) add({ name, plays: entry.plays, ...(entry.seconds ? { seconds: entry.seconds } : {}), ...(entry.listeners && { listeners: entry.listeners }) });
  }
  return [...out.values()].sort((a, b) => b.plays - a.plays);
}

// Hörzeit mit Last.fm: Last.fm kennt keine Längen. Was dort mehr gezählt ist als über den Server lief (der Server
// scrobbelt selbst mit), wird mit der durchschnittlichen Titellänge vom Server angesetzt.
export const AVERAGE_TRACK = 210;

export function listenSeconds(serverSeconds, serverPlays, fmPlays) {
  const extra = Math.max(0, (fmPlays || 0) - (serverPlays || 0));
  const average = serverPlays > 0 ? serverSeconds / serverPlays : AVERAGE_TRACK;
  return { seconds: serverSeconds + extra * average, estimated: extra * average };
}

// Hörzeit eines Eintrags: vom Server, dazu was Last.fm mehr gezählt hat (geschätzt wie oben)
export const timeOf = (entry, data) => {
  const average = data?.plays > 0 ? data.seconds / data.plays : AVERAGE_TRACK;
  return (entry.seconds || 0) + Math.max(0, (entry.lastfm || 0) - (entry.server || 0)) * average;
};

export const sources = (entry) => (entry.server && entry.lastfm ? `Dieser Server ${entry.server} · Last.fm ${entry.lastfm}` : entry.lastfm ? 'bei Last.fm gezählt' : 'über diesen Server gezählt');

// Welches Bild dem Kopf der Statistik seine Farbe gibt: das Cover des Top-Titels, sonst das des Top-Albums, sonst das Bild
// des Top-Künstlers (Maxim 25.12.). Liefert eine Bildkennung für useTint: Jellyfin-Kennung oder https-Adresse, sonst null.
//   tracks[i].item: Jellyfin-Titel mit AlbumId und AlbumPrimaryImageTag (fehlt bei reinen Last.fm-Titeln)
//   albums[i], artist: { id, hasImage } vom Server oder { image } nur von Last.fm
export function heroImage({ albums, tracks, artist }) {
  const own = (entry) => (entry?.hasImage ? entry.id : entry?.image) || null;
  const song = tracks[0]?.item;
  return (song?.AlbumPrimaryImageTag && song.AlbumId) || own(albums[0]) || own(artist);
}

export function recapImage(kind, entry) {
  if (!entry) return null;
  if (kind === 'track') return entry.item?.AlbumId ? (entry.item.AlbumPrimaryImageTag ? entry.item.AlbumId : null) : entry.image || null;
  return entry.id ? (entry.hasImage ? entry.id : null) : entry.image || null;
}

// Aus den beiden Quellen die Zahlen für die Karten. Fehlendes bleibt null/leer, die Karte entfällt dann.
export function buildRecap(data, fm) {
  const artists = combine(splitGroups((data.topArtists || []).map((a) => ({ ...a }))), splitGroups((fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays }))), (a) => fold(a.name));
  const albums = combine((data.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`);
  const server = mergeVersions(data.topTracks, (t) => t.item).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.[0] || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
  const lastfm = (fm?.tracks || []).map((t) => {
    const same = server.find((s) => fold(s.name) === fold(t.name) && fold(s.item.Artists?.join(' ') || s.artist).includes(fold(t.artist)));
    return { name: t.name, artist: same ? same.artist : t.artist, plays: t.plays };
  });
  const tracks = combine(server, lastfm, (t) => `${fold(t.name)}|${fold(t.artist)}`);

  // Genres stehen nur da, wo Jellyfin sie an den Titeln mitliefert; nach Wiedergaben gewichtet
  const genreCount = new Map();
  for (const { item, plays } of data.topTracks || []) for (const genre of item?.Genres || []) genreCount.set(genre, (genreCount.get(genre) || 0) + plays);
  const genres = [...genreCount].sort((a, b) => b[1] - a[1]).slice(0, 3);

  // Aktivster Monat und Wochentag aus der Hörzeit je Tag
  const { weekdays, months, streak, count, daily, best, period } = recapDays(data.perDay);
  const listened = listenSeconds(data.seconds || 0, data.plays, fm?.plays);
  const bestMonth = [...months].sort((a, b) => b[1] - a[1])[0];
  const bestDay = weekdays.reduce((best, seconds, i) => (seconds > weekdays[best] ? i : best), 0);

  return {
    // Hörzeit samt dem, was nur Last.fm kennt (geschätzt wie in der Statistik)
    seconds: listened.seconds,
    estimated: listened.estimated > 0,
    activeDays: count,
    daily,
    best,
    period,
    songs: Math.max(data.tracks || 0, fm?.totals?.tracks || 0),
    artistCount: fm?.totals?.artists || artists.length,
    // Der Server nennt höchstens 40 Künstler: dann ist die Zahl nur eine Untergrenze
    artistCountIsMin: !fm?.totals?.artists && artists.length >= 40,
    artists: artists.slice(0, 5).map((a) => ({ ...a, time: timeOf(a, data) })),
    albums: albums.slice(0, 1),
    tracks: tracks.slice(0, 5),
    genres,
    month: months.size >= 2 && bestMonth ? { label: new Date(`${bestMonth[0]}-15T12:00:00`).toLocaleDateString('de', { month: 'long', year: 'numeric' }), seconds: bestMonth[1] } : null,
    weekdays,
    streak,
    weekday: count >= 2 && weekdays[bestDay] > 0 ? { index: bestDay, label: WEEKDAYS_LONG[bestDay], seconds: weekdays[bestDay] } : null,
    since: data.since,
  };
}

// ── Freunde: dieselbe Ansicht wie „Ich“, aber alle Konten zusammen (Maxim 8.12.) ──
// Aus /music/friends: group.top (Titel), group.artists, group.albums, group.plays/seconds. Ein älterer Dienst kennt
// nur group.top: Dann kommen die Künstler aus den Top-5 jedes Kontos und die Minuten aus der Summe der Konten.
export function groupLists(answer) {
  const group = answer?.group || {};
  const users = answer?.users || [];
  let artists = group.artists;
  if (!artists) {
    const sum = new Map();
    for (const user of users) {
      for (const artist of user.topArtists || []) {
        const entry = sum.get(artist.id) || { id: artist.id, name: artist.name, plays: 0, listeners: [] };
        entry.plays += artist.plays;
        entry.listeners.push({ id: user.id, name: user.name, plays: artist.plays });
        sum.set(artist.id, entry);
      }
    }
    artists = [...sum.values()].filter((a) => a.name).sort((a, b) => b.plays - a.plays);
  }
  return {
    tracks: group.top || [],
    artists: splitGroups(artists),
    albums: group.albums || [],
    count: group.tracks || 0,
    plays: group.plays ?? users.reduce((n, u) => n + u.plays, 0),
    seconds: group.seconds ?? users.reduce((n, u) => n + u.seconds, 0),
  };
}

// „Gemeinsamer Geschmack“: gemeinsame Künstler, Titel und Lieblingskünstler eines Freundes mit einzelnen Namen statt
// Sammeleinträgen. Ein Künstler ohne eigene Kennung (id null) wird beim Klick über den Namen gesucht.
export function tasteOf(user, answer) {
  const users = answer?.users || [];
  const everyone = [...(answer?.group?.artists || []), ...users.flatMap((u) => [...(u.topArtists || []), ...(u.shared?.artists || [])])];
  const known = new Set(everyone.map((a) => fold(a.name)));
  const artists = new Map();
  for (const entry of user.shared?.artists || []) {
    const parts = namesIn(entry.name, known);
    for (const name of parts) {
      const own = parts.length < 2 ? entry : everyone.find((a) => a.id && fold(a.name) === fold(name));
      const same = artists.get(fold(name));
      if (!same) artists.set(fold(name), { id: own?.id || null, name, mine: entry.mine, theirs: entry.theirs });
      else Object.assign(same, { id: same.id || own?.id || null, mine: same.mine + entry.mine, theirs: same.theirs + entry.theirs });
    }
  }
  const top = new Map((user.topArtists || []).flatMap((a) => namesIn(a.name, known)).map((name) => [fold(name), name]));
  return {
    artists: [...artists.values()],
    tracks: (user.shared?.tracks || []).map((track) => ({ ...track, artist: namesIn(track.artist, known).join(', ') })),
    top: [...top.values()].slice(0, 3),
  };
}

// Namen wie „Du, Anna und Ben“
export function namesLine(users) {
  const names = users.map((u) => (u.me ? 'Du' : u.name));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0] || '';
}

// Was vom Rückblick im Chat an einen Freund geht (social/recap.js prüft dasselbe noch einmal): nur Zahlen, Namen und
// Bibliotheks-Kennungen, keine Bildadressen (die App des Freundes sucht fehlende Bilder selbst).
export function recapForFriend(recap) {
  const keep = (entry, kind) => ({
    name: entry.name,
    plays: entry.plays,
    ...(kind !== 'artist' && { artist: entry.artist || '' }),
    ...(kind === 'artist' && { time: Math.round(entry.time || 0) }),
    ...(kind === 'track' && entry.item?.AlbumId && { item: { Id: entry.item.Id, AlbumId: entry.item.AlbumId, AlbumPrimaryImageTag: entry.item.AlbumPrimaryImageTag } }),
    ...(kind !== 'track' && entry.id && { id: entry.id, hasImage: Boolean(entry.hasImage) }),
  });
  return {
    period: recap.period,
    seconds: Math.round(recap.seconds || 0),
    estimated: recap.estimated,
    activeDays: recap.activeDays,
    daily: recap.daily.map((s) => Math.round(s)),
    best: recap.best,
    streak: recap.streak,
    songs: recap.songs,
    artistCount: recap.artistCount,
    artistCountIsMin: recap.artistCountIsMin,
    artists: recap.artists.map((a) => keep(a, 'artist')),
    albums: recap.albums.map((a) => keep(a, 'album')),
    tracks: recap.tracks.map((t) => keep(t, 'track')),
    genres: recap.genres,
    month: recap.month,
    weekdays: recap.weekdays.map((s) => Math.round(s)),
    weekday: recap.weekday,
  };
}
