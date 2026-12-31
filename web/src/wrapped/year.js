import { specialInfo } from './info.js';
import { scenesFor } from './scenes.js';
import { count, plural, span } from '../format.js';
import { recapImage } from '../pages/stats/statsMath.js';

// Der Jahresrückblick: dieselbe Bühne wie Woche und Monat (scenes.js), aus den Zahlen von buildRecap (statsMath.js) oder aus
// dem Rückblick, den ein Freund geschickt hat.
const dateOf = (date, options = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(`${date}T12:00:00Z`).toLocaleDateString('de', { timeZone: 'UTC', ...options });
// Genitiv eines Vornamens: „Maxims“, bei s, x, z am Ende „Max'“
export const genitive = (name) => (/[sxzß]$/i.test(name) ? `${name}'` : `${name}s`);

// „28 Tage, 5 Stunden und 14 Minuten“
export function inDays(minutes) {
  const parts = [
    minutes >= 1440 && plural(Math.floor(minutes / 1440), 'Tag', 'Tage'),
    minutes % 1440 >= 60 && plural(Math.floor((minutes % 1440) / 60), 'Stunde', 'Stunden'),
    minutes % 60 && plural(minutes % 60, 'Minute', 'Minuten'),
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts.at(-1)}` : parts[0] || '0 Minuten';
}

// owner: Name des Freundes, wenn es sein Rückblick ist. Dann steht nirgends „Dein“
export function yearInfo(recap, owner = null) {
  const yours = (own, other) => (owner ? other : own);
  const whose = owner ? `${genitive(owner)} Jahr` : 'Dein Jahr';
  const minutes = Math.round(recap.seconds / 60);
  const { streak, best, weekday, month } = recap;
  const album = recap.albums[0];
  return {
    kind: 'year',
    ...specialInfo(recap, Boolean(owner)),
    whose,
    owner: owner ? genitive(owner) : 'Dein',
    guest: Boolean(owner),
    dateText: recap.period.replace(/ [–—] /g, ' bis '),
    fileTitle: recap.period,
    title: `${whose} in Musik`,
    // Das Schlussbild ist zum Verschicken da: Dort spricht, wem das Jahr gehört
    posterTitle: owner ? `${whose} in Musik` : 'Mein Jahr in Musik',
    minutes,
    activeDays: recap.activeDays,
    genreLead: yours('Dein Top-Genre', 'Top-Genre'),
    minutesText: count(minutes),
    unit: (minutes <= 1 ? 'Minute' : 'Minuten') + (recap.estimated ? ' (geschätzt)' : ''),
    minutesLead: recap.estimated ? 'Geschätzte Hörzeit' : yours('Deine Hörzeit', 'Hörzeit'),
    timeText: inDays(minutes),
    daily: recap.daily,
    best: best && { index: recap.daily.indexOf(Math.max(...recap.daily)), lead: recap.activeDays > 1 ? yours('Dein Rekordtag', 'Rekordtag') : yours('Dein Hörtag', 'Hörtag'), text: `${dateOf(best.date, { day: 'numeric', month: 'short', year: 'numeric' })}, ${best.seconds < 30 ? 'unter einer Minute' : span(best.seconds)}` },
    songsText: recap.songs > 1 ? `${count(recap.songs)} verschiedene Titel` : '',
    streak: streak && { ...streak, lead: yours('Deine längste Hörserie', 'Längste Hörserie'), from: dateOf(streak.start), to: dateOf(streak.end), at: streakAt(recap) },
    weekday: weekday && {
      ...weekday,
      values: recap.weekdays,
      lead: yours('Dein stärkster Wochentag', 'Stärkster Wochentag'),
      text: `Insgesamt ${weekday.seconds < 30 ? 'unter einer Minute' : span(weekday.seconds)} Musik`,
      month: month ? `Am meisten lief im ${month.label}` : '',
    },
    songLead: yours('Dein Titel des Jahres', 'Titel des Jahres'),
    songsLead: yours('Deine Top-Titel', 'Top-Titel'),
    artistLead: yours('Dein Künstler des Jahres', 'Künstler des Jahres'),
    albumLead: yours('Dein Top-Album', 'Top-Album'),
    genre: recap.genres?.[0]?.[0] || '',
    tracks: recap.tracks.map((t) => ({ name: t.name, sub: t.artist || '', plays: t.plays, image: recapImage('track', t) })),
    artists: recap.artists.map((a) => ({ name: a.name, plays: a.plays, time: a.time >= 60 ? span(a.time) : '', image: recapImage('artist', a), covers: [] })),
    album: album?.name?.trim() ? { name: album.name, artist: album.artist || '', plays: album.plays, image: recapImage('album', album) } : null,
  };
}

// Wo die Serie in den 365 Tagen liegt: der einzige Lauf dieser Länge zwischen ihren Rändern
function streakAt({ daily, streak }) {
  let run = 0;
  for (let i = 0; i < daily.length; i++) {
    run = daily[i] > 0 ? run + 1 : 0;
    if (run === streak.length) return i - run + 1;
  }
  return Math.max(0, daily.length - streak.length);
}

export const yearScenes = scenesFor;
