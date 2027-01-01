import { mergeVersions } from '../sameSong.js';
import { count, plural, span } from '../format.js';
import { isoWeek, monthSpan, weekSpan } from '../../../server/week.js';

// Alles, was in den Szenen steht, aus der Antwort der Statistik. Reine Rechnung ohne Bilder und Schrift.
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

// „7. bis 13. Dezember“, über den Monatswechsel „30. November bis 6. Dezember“
export function dateRange(start, last) {
  const from = start.getMonth() === last.getMonth() ? `${start.getDate()}.` : `${start.getDate()}. ${MONTHS[start.getMonth()]}`;
  return `${from} bis ${last.getDate()}. ${MONTHS[last.getMonth()]}`;
}

export function storyPeriod(kind, now, previous) {
  // previous: die letzte volle Woche bzw. der Vormonat
  const { start, end } = kind === 'month' ? monthSpan(previous ? new Date(now.getFullYear(), now.getMonth() - 1, 15) : now) : weekSpan('7', now, previous);
  if (kind === 'month') {
    const title = `${MONTHS[start.getMonth()]} ${start.getFullYear()}`;
    return { start, end, short: title, dates: title, dateText: title, fileTitle: title };
  }
  const { week, year } = isoWeek(start);
  const last = new Date(end);
  last.setDate(last.getDate() - 1);
  const dates = dateRange(start, last);
  return { start, end, short: `KW ${week}`, dates, dateText: `KW ${week}, ${dates}`, fileTitle: `KW ${week} ${year}` };
}

// Hörtyp nach der stärksten Stunde
const listenerOf = (hour) => (hour >= 22 || hour < 4 ? ['eine', 'Nachteule'] : hour < 10 ? ['ein', 'Frühaufsteher'] : hour >= 18 ? ['ein', 'Abendhörer'] : ['ein', 'Tageshörer']);

// Jellyfin liefert lokale Kalendertage. UTC nur für die Rechnung verwenden, damit die Zeitumstellung keinen Tag verschiebt.
function listeningDays(rows, start, month) {
  const offset = (start.getDay() + 6) % 7;
  const first = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const length = month ? new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate() : 7;
  const values = Array(length).fill(0);
  for (const { date, seconds } of rows || []) {
    const index = (Date.parse(date) - first) / 86400000;
    if (Number.isInteger(index) && index >= 0 && index < length && Number.isFinite(seconds) && seconds > 0) values[index] += seconds;
  }
  const max = Math.max(...values);
  if (!max) return null;
  const peak = values.indexOf(max);
  const label = (options) => new Date(first + peak * 86400000).toLocaleDateString('de', { timeZone: 'UTC', ...options });
  const date = label({ day: 'numeric', month: 'long' });
  const day = label({ weekday: 'long' });
  return { values, peak, offset, day, date, label: `${day}, ${date}`, duration: max < 30 ? 'Unter einer Minute' : span(max) };
}

export function storyInfo(kind, data, now = new Date(), previous = false) {
  const month = kind === 'month';
  const { start, end: _end, ...period } = storyPeriod(kind, now, previous);
  // Wochentag (Montag zuerst) mal Stunde
  const week = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const { weekday, hour, seconds } of data.heat || []) {
    if (weekday >= 0 && weekday < 7 && hour >= 0 && hour < 24) week[(weekday + 6) % 7][hour] += seconds || 0;
  }
  const hours = Array.from({ length: 24 }, (_, h) => week.reduce((sum, day) => sum + day[h], 0));
  const peak = hours.reduce((b, v, h) => (v > hours[b] ? h : b), 0);
  const [article, listener] = listenerOf(peak);
  const minutes = Math.round((data.seconds || 0) / 60);
  const h = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const of = month ? 'des Monats' : 'der Woche';
  const album = (data.topAlbums || [])[0];
  const pictured = (data.topAlbums || []).filter((a) => a.hasImage);
  const tracks = mergeVersions(data.topTracks, (t) => t.item).slice(0, 5).map((t) => ({
    name: t.item?.Name || t.name || '',
    sub: t.item?.AlbumArtist || t.item?.Artists?.[0] || t.artist || '',
    plays: t.plays,
    image: t.item?.AlbumPrimaryImageTag ? t.item.AlbumId : null,
  }));
  const artists = (data.topArtists || []).slice(0, 5).map((a) => ({
    name: a.name,
    plays: a.plays,
    time: a.seconds >= 60 ? span(a.seconds) : '',
    image: a.hasImage === false ? null : a.id || null,
    // Weitere Bilder desselben Künstlers, falls Jellyfin kein zweites Foto hat
    covers: pictured.filter((one) => one.artist === a.name).map((one) => one.id).slice(0, 3),
  }));
  return {
    kind,
    ...specialInfo(data),
    ...period,
    title: month ? `Dein ${MONTHS[start.getMonth()]}` : 'Deine Woche',
    minutes,
    minutesLead: 'Deine Hörzeit',
    unit: minutes <= 1 ? 'Minute' : 'Minuten',
    days: listeningDays(data.perDay, start, month),
    minutesText: count(minutes),
    // Unter einer Stunde steht nur die eine Zahl groß da
    digits: h ? [String(h), String(rest).padStart(2, '0')] : [String(minutes)],
    timeText: [h && plural(h, 'Stunde', 'Stunden'), (rest || !h) && plural(rest, 'Minute', 'Minuten')].filter(Boolean).join(' und '),
    playsText: [data.plays > 0 && plural(data.plays, 'Wiedergabe', 'Wiedergaben'), data.tracks > 0 && plural(data.tracks, 'Titel', 'Titel')].filter(Boolean).join(', '),
    daysLead: 'Dein stärkster Hörtag',
    albumLead: 'Dein Top-Album',
    week,
    hours,
    peak,
    listener,
    listenerLead: `Du bist ${article}`,
    peakText: `Am meisten lief zwischen ${peak} und ${peak + 1} Uhr`,
    songLead: `Dein Titel ${of}`,
    songsLead: 'Deine Top-Titel',
    artistLead: `Dein Künstler ${of}`,
    tracks,
    artists,
    album: album?.name?.trim() ? { name: album.name, artist: album.artist, plays: album.plays, image: album.hasImage ? album.id : null } : null,
  };
}

const group = ['', '', 'zweit', 'dritt', 'viert', 'fünft', 'sechst', 'siebt', 'acht', 'neunt', 'zehnt', 'elft', 'zwölft'];
const together = (n) => group[n] ? 'Zu ' + group[n] : count(n) + ' Personen';
const dayText = (date) => new Date(date + 'T12:00:00Z').toLocaleDateString('de', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function specialInfo({ obsession, summit, territory, server, producer }, guest = false) {
  const info = {};
  if (obsession?.plays >= 3 && obsession.name) info.obsession = { ...obsession, day: dayText(obsession.date) };
  if (producer?.titles >= 3 && producer.checked >= producer.titles && producer.name) {
    info.producer = { ...producer, detail: `${producer.titles} von ${producer.checked} geprüften Top-Titeln` };
  }
  if (guest) return info;
  if (territory?.plays >= 10 && territory.total >= territory.plays && territory.name) {
    const share = territory.plays / territory.total;
    const percent = share === 1 ? '100' : share < .005 ? '< 1' : share > .995 ? '> 99' : Math.min(99, Math.round(share * 100));
    info.territory = { ...territory, share, percent: percent + ' %', detail: share === 1 ? 'Nur du hast hier zugehört' : 'aller Wiedergaben kommen von dir' };
  }
  if (summit?.people?.length >= 2 && summit.seconds > 0) {
    info.summit = { ...summit, day: dayText(summit.date), group: together(summit.people.length), time: summit.seconds < 30 ? 'Unter einer Minute' : span(summit.seconds) };
  }
  if (server?.people?.length >= 2 && server.seconds > 0) {
    info.server = { ...server, group: together(server.people.length), time: server.seconds >= 3600 ? plural(Math.round(server.seconds / 3600), 'Stunde', 'Stunden') : span(server.seconds) };
  }
  return info;
}
