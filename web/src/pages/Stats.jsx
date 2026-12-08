import { useEffect, useMemo, useRef, useState } from 'react';
import { api, jf } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { ago, keep, playsText, span } from '../format.js';
import Friends from './Friends.jsx';
import Art from '../Art.jsx';
import { LastfmConnect, useLastfm } from './Lastfm.jsx';
import { MyAvatar, useUserImage } from '../MyAvatar.jsx';
import { showProfile, useFriends, watchLists } from '../social.js';
import { useTint } from '../tint.js';
import Waiting from '../Waiting.jsx';
import { groupedArtist } from '../artistNames.js';
import { mondayOf, weekSpan } from '../../../server/week.js';
import StatStory from '../StatStory.jsx';
import '../stats-recap.css';
import '../stats-clean.css';
import '../stats-spotify.css';
import { recordError } from '../errorLog.js';
import { coverKey, fold } from './stats/coverKey.js';
import { mergeVersions } from '../sameSong.js';
import { groupWho, listenersOf, songWho, useWho, whoProps } from './music/PlaysWho.jsx';

// Vier Zeiträume, damit die Leiste am Handy in eine Reihe passt (6.12.: vorher sieben, am Handy drei Reihen vor der
// ersten Zahl). Der Server kennt weiter auch 14, 60 und 90 Tage (server: social/stats.js, Last.fm: server/lastfm.js)
const RANGES = [
  ['7', 'Woche'],
  ['30', 'Monat'],
  ['365', 'Jahr'],
  ['all', 'Alles'],
];
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const number = new Intl.NumberFormat('de');

// Ob Last.fm in die Ranglisten einfließt; bleibt auf diesem Gerät gespeichert (Standard: an)
const LASTFM_KEY = 'musikapp.stats.lastfm';
function useLastfmChoice() {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(LASTFM_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const set = (value) => {
    setOn(value);
    try {
      localStorage.setItem(LASTFM_KEY, value ? '1' : '0');
    } catch {
      /* ohne Speicher gilt die Wahl bis zum Schließen */
    }
  };
  return [on, set];
}

// Wie im Spotify-Profil: eine Reihe Künstler und Alben, eine kurze Songliste
const SHORT = { artists: 6, albums: 6, tracks: 5, recent: 5 };
const minutesOf = (seconds) => number.format(Math.round(seconds / 60));
const dayLabel = (date, options) => new Date(`${date}T12:00:00`).toLocaleDateString('de', options);

// Lückenlose Reihe von Tagen; lange Zeiträume werden zu Wochen (Montag bis Sonntag) zusammengefasst. Woche und
// 2 Wochen stehen immer ganz da, auch mit den Tagen, die noch kommen.
function timeline(stats) {
  const byDate = new Map(stats.perDay.map((d) => [d.date, d]));
  const week = weekSpan(stats.range);
  const first = week ? week.start : stats.days ? new Date(Date.now() - (stats.days - 1) * 86400000) : new Date(`${stats.since}T12:00:00`);
  const today = new Date();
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

// Säulen für die Hörzeit. Die Zeile darüber nennt den Wert unter dem Mauszeiger oder dem Tastaturfokus.
function TimeChart({ stats }) {
  const { unit, bars, whole } = useMemo(() => timeline(stats), [stats]);
  const [active, setActive] = useState(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...bars.map((b) => b.seconds));
  const best = bars.reduce((a, b) => (b.seconds > a.seconds ? b : a), bars[0]);
  const shown = active ?? best;
  // Auf dem Handy sind die Säulen nur ein paar Pixel breit: Finger und Stift wählen den Tag unter sich,
  // egal wo sie die Fläche berühren oder hinwischen
  const scrub = (e) => {
    if (e.pointerType === 'mouse') return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.floor(((e.clientX - box.left) / box.width) * bars.length);
    setActive(bars[Math.max(0, Math.min(bars.length - 1, at))]);
  };

  return (
    <section className="stat-block">
      <header>
        <h2 className="section-title">Hörzeit pro {unit}</h2>
        <button className="ghost" onClick={() => setTable(!table)} aria-pressed={table}>
          {table ? 'Als Diagramm' : 'Als Tabelle'}
        </button>
      </header>
      {table ? (
        <div className="stat-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{unit}</th>
                <th scope="col">Hörzeit</th>
                <th scope="col">Wiedergaben</th>
              </tr>
            </thead>
            <tbody>
              {bars.filter((b) => !b.later).reverse().map((b) => (
                <tr key={b.date}>
                  <th scope="row">{b.label}</th>
                  <td>{span(b.seconds)}</td>
                  <td>{number.format(b.plays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p className="stat-readout" aria-live="polite">
            <strong>{shown.label}</strong> {keep(span(shown.seconds))}{'\u00a0'}· {playsText(shown.plays)}
            {!active && <span> (Spitzenwert)</span>}
          </p>
          <div className={`bars${bars.length <= 7 ? ' week' : ''}`} onMouseLeave={() => setActive(null)} onPointerDown={scrub} onPointerMove={scrub}>
            <span className="bars-max mono">{span(max)}</span>
            {bars.map((b) => (
              <button
                key={b.date}
                className={[b === shown && 'on', b.later && 'later', !b.seconds && 'empty'].filter(Boolean).join(' ')}
                onMouseEnter={() => setActive(b)}
                onFocus={() => setActive(b)}
                onBlur={() => setActive(null)}
                aria-label={`${b.label}: ${span(b.seconds)}, ${playsText(b.plays)}`}
              >
                <i style={{ height: `${(b.seconds / max) * 100}%` }} />
              </button>
            ))}
          </div>
          {/* Eine Woche: jede Säule mit ihrem Tag darunter, wie Spotifys Wochenübersicht. Sonst drei Marken */}
          {bars.length <= 7 ? (
            <p className="bars-axis bars-days mono" aria-hidden="true">
              {bars.map((b) => (
                <span key={b.date} className={b === shown ? 'on' : undefined}>
                  {dayLabel(b.date, { weekday: 'short' }).replace('.', '')}
                </span>
              ))}
            </p>
          ) : (
            <p className="bars-axis mono">
              <span>{dayLabel(bars[0].date, { day: 'numeric', month: 'short' })}</span>
              <span>{dayLabel(bars[Math.floor(bars.length / 2)].date, { day: 'numeric', month: 'short' })}</span>
              <span>{whole ? dayLabel(bars.at(-1).date, { day: 'numeric', month: 'short' }) : 'heute'}</span>
            </p>
          )}
        </>
      )}
    </section>
  );
}

// Wochentag gegen Uhrzeit: je heller das Feld, desto mehr Hörzeit
function Heatmap({ stats }) {
  const [active, setActive] = useState(null);
  const { grid, max, peak } = useMemo(() => {
    const cells = Array.from({ length: 7 }, () => new Array(24).fill(0));
    let top = { seconds: 0, row: 0, hour: 0 };
    for (const { weekday, hour, seconds } of stats.heat) {
      const row = (weekday + 6) % 7; // Jellyfin zählt ab Sonntag, die Woche hier beginnt am Montag
      cells[row][hour] = seconds;
      if (seconds > top.seconds) top = { seconds, row, hour };
    }
    return { grid: cells, max: Math.max(1, top.seconds), peak: top };
  }, [stats]);
  const shown = active ?? peak;

  return (
    <section className="stat-block">
      <header>
        <h2 className="section-title">Wann du hörst</h2>
      </header>
      <p className="stat-readout" aria-live="polite">
        <strong>
          {WEEKDAYS_LONG[shown.row]}, {shown.hour}–{shown.hour + 1} Uhr
        </strong>{' '}
        {span(shown.seconds)}
        {!active && <span> (am meisten)</span>}
      </p>
      <div className="heat" onMouseLeave={() => setActive(null)} role="img" aria-label={`Hörzeit nach Wochentag und Uhrzeit. Am meisten: ${WEEKDAYS_LONG[peak.row]} zwischen ${peak.hour} und ${peak.hour + 1} Uhr, ${span(peak.seconds)}.`}>
        {grid.map((row, r) => (
          <div key={r} className="heat-row">
            <span className="heat-day">{WEEKDAYS[r]}</span>
            {row.map((seconds, hour) => (
              <i
                key={hour}
                className={shown.row === r && shown.hour === hour ? 'on' : ''}
                style={{ '--level': seconds ? 0.22 + 0.78 * Math.sqrt(seconds / max) : 0 }}
                onMouseEnter={() => setActive({ row: r, hour, seconds })}
              />
            ))}
          </div>
        ))}
        <div className="heat-row heat-hours mono" aria-hidden="true">
          <span className="heat-day" />
          {[0, 6, 12, 18].map((hour) => (
            <span key={hour} style={{ gridColumn: `${hour + 2} / span 6` }}>
              {hour} Uhr
            </span>
          ))}
        </div>
      </div>
      <p className="heat-legend" aria-hidden="true">
        wenig
        <span />
        viel
      </p>
    </section>
  );
}

// Gehörte Minuten je Woche (Montag bis Sonntag), die jüngste zuletzt: für den Vergleich in der Minuten-Kachel
function weeksOf(perDay, count) {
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

// Was nur Last.fm gezählt hat, kommt ohne Bild (bei Titeln gibt Last.fm gar keins). Erst in der eigenen
// Bibliothek nach dem Namen suchen, sonst in öffentlichen Katalogen (dieselbe Suche wie für Discord)
function useLibraryImages(kind, entries) {
  const [found, setFound] = useState({});
  useEffect(() => {
    let alive = true;
    const keep = (entry, patch) => alive && setFound((known) => ({ ...known, [coverKey(kind, entry)]: patch }));
    const contains = (whole, part) => fold(whole).includes(fold(part));
    const publicCover = (entry, album) =>
      api(`/covers/find?${new URLSearchParams({ artist: entry.artist || '', album: album || '', title: kind === 'tracks' ? entry.name : '' })}`)
        .then((answer) => answer.url && keep(entry, { image: answer.url }))
        .catch(() => {});
    for (const entry of entries) {
      if (kind === 'artists' && !entry.id) {
        jf('Artists/AlbumArtists', { searchTerm: entry.name, limit: 3 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name));
            if (hit) keep(entry, { id: hit.Id, hasImage: Boolean(hit.ImageTags?.Primary) });
          })
          .catch(() => {});
      } else if (kind === 'tracks' && !entry.item && !entry.image) {
        jf('Items', { searchTerm: entry.name, includeItemTypes: 'Audio', recursive: true, limit: 8 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name) && contains((item.Artists || [item.AlbumArtist]).join(' '), entry.artist));
            if (hit?.AlbumPrimaryImageTag) keep(entry, { item: hit });
            else publicCover(entry);
          })
          .catch(() => publicCover(entry));
      } else if (kind === 'albums' && !entry.id && !entry.image) {
        jf('Items', { searchTerm: entry.name, includeItemTypes: 'MusicAlbum', recursive: true, limit: 5 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name) && contains(item.AlbumArtist || '', entry.artist));
            if (hit) keep(entry, { id: hit.Id, hasImage: Boolean(hit.ImageTags?.Primary) });
            else publicCover(entry, entry.name);
          })
          .catch(() => publicCover(entry, entry.name));
      }
    }
    return () => {
      alive = false;
    };
  }, [kind, entries]);
  return (entry) => {
    const patch = found[coverKey(kind, entry)];
    return patch ? { ...entry, ...patch } : entry;
  };
}

// Von wann bis wann, wie bei Spotify „26. Okt. – 1. Nov.“
function rangeLine(range, since) {
  const short = (date) => date.toLocaleDateString('de', { day: 'numeric', month: 'short' });
  if (range === 'all') return since ? `Seit ${dayLabel(since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Seit Beginn';
  const week = weekSpan(range);
  if (week) return `${short(week.start)} – ${short(new Date(week.end - 43200000))}`;
  const today = new Date();
  const from = new Date(today);
  from.setDate(today.getDate() - (Number(range) - 1));
  return `${short(from)} – ${short(today)}`;
}

// Ein Konto als rundes Zeichen: sein Bild, ohne Bild der Anfangsbuchstabe auf einer Farbe aus dem Namen
function Face({ person, className = 'stat-avatar' }) {
  const src = useUserImage(person.id);
  return (
    <span className={className} style={{ '--hue-shift': `${[...person.name].reduce((n, c) => n + c.charCodeAt(0), 0) % 360}deg` }}>
      {src ? <img src={src} alt="" draggable="false" /> : person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

// Bei „Ich“: Zahl eines Künstlers oder Albums antippbar, wer im Zeitraum wie viel gehört hat. Ohne Bibliotheks-Id
// (nur bei Last.fm gezählt) bleibt sie einfacher Text.
function MyWho({ show, id, kind, range, spot, children }) {
  if (!id) return children;
  return (
    <span className="stat-who" {...whoProps(show, { key: spot, load: groupWho(kind, id, range) })}>
      {children}
    </span>
  );
}

// Wer einen Titel gehört hat: die ersten zwei als Zeichen, ab drei mit „+n“
function Listeners({ people, who }) {
  const shown = people.slice(0, 2);
  return (
    <span className={who ? 'stat-listeners who' : 'stat-listeners'} title={people.map((p) => p.name).join(', ')} {...(who || {})}>
      {shown.map((person) => (
        <Face key={person.id} person={person} />
      ))}
      {people.length > 2 && <span className="stat-avatar more">+{people.length - 2}</span>}
    </span>
  );
}

// Die Seite hinter einer Kachel, wie Spotifys Streamingstatistik: Zeitraum, ein Satz mit der Gesamtzahl, darunter
// die Rangliste mit großen Bildern. Pfeile zeigen, wie sich der Platz gegenüber dem Zeitraum davor verändert hat
// (nach Last.fm). kind: 'tracks' | 'artists' | 'albums'. group: die Listen aller Freunde zusammen (groupLists),
// dann mit Profilbildern oben und wer wie viel beigetragen hat
function StatPage({ kind, range, period, data, fm, artists, tracks, albums, group, users, lastfm, open, onSearch, onClose }) {
  const [before, setBefore] = useState(null);
  const hasGroup = Boolean(group);
  useEffect(() => {
    // Beim Wechsel des Zeitraums oder in die Gruppenansicht stehen keine Pfeile vom alten Stand mehr da
    setBefore(null);
    if (!lastfm || range === 'all' || hasGroup) return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${range}&before=1`)
      .then((answer) => alive && setBefore(answer))
      .catch((err) => {
        // Ohne Vergleich lieber keine Pfeile als falsche
        if (alive) recordError('Statistik: Platzpfeile', err);
      });
    return () => {
      alive = false;
    };
  }, [range, lastfm, hasGroup]);
  const go = (action) => {
    onClose();
    setTimeout(action, 60);
  };
  const { friends: mine } = useFriends();
  // Die Freundesliste lädt sonst erst auf der Freunde-Seite
  useEffect(() => watchLists(), []);
  const totals = fm?.totals || {};
  const title = (group ? 'Eure ' : '') + { tracks: 'Top-Songs', artists: 'Top-Künstler', albums: 'Top-Alben' }[kind];
  const count = group
    ? kind === 'tracks'
      ? group.count
      : 0
    : {
        tracks: Math.max(data?.tracks || 0, totals.tracks || 0),
        artists: Math.max(totals.artists || 0, artists.length),
        albums: Math.max(totals.albums || 0, albums.length),
      }[kind];
  const noun = { tracks: 'Songs', artists: 'Künstler', albums: 'Alben' }[kind];
  // Eine Gesamtzahl nur, wo sie wirklich bekannt ist: Titel zählt der Server, Künstler und Alben nur Last.fm.
  // Sonst stünde da die Länge der Liste („10 Künstler“), obwohl es mehr waren.
  const exact = kind === 'tracks' || (kind === 'artists' && totals.artists > 0) || (kind === 'albums' && totals.albums > 0);
  // Platz im Zeitraum davor, nach Namen (Künstler) bzw. Name und Künstler
  const keyOf = (entry) => (kind === 'artists' ? fold(entry.name) : `${fold(entry.name)}|${fold(entry.artist || entry.artist?.name || '')}`);
  const previous = new Map();
  if (before) {
    const source = { tracks: before.tracks, artists: before.artists, albums: before.albums }[kind] || [];
    source.forEach((entry, i) => previous.set(kind === 'artists' ? fold(entry.name) : `${fold(entry.name)}|${fold(entry.artist)}`, i));
  }
  const rows = useMemo(() => (group ? group[kind] : { tracks, artists, albums }[kind]).slice(0, 10), [kind, group, tracks, artists, albums]);
  // Die Listen der Gruppe kommen vollständig aus der Bibliothek, da gibt es nichts nachzuschlagen
  const withImage = useLibraryImages(group ? 'none' : kind, rows);
  // Wer wie viel: bei den Freunden aus den Hörern der Zeile, bei „Ich“ für Songs aus der Bibliothek vom Server
  const [whoBox, showWho] = useWho();
  const meId = users?.find((u) => u.me)?.id;
  const whoOf = (entry, index) =>
    group
      ? whoProps(showWho, { key: `${kind}-${index}`, people: listenersOf(entry.listeners, meId) })
      : kind === 'tracks' && entry.item?.Id
      ? whoProps(showWho, { key: `${kind}-${index}`, load: songWho(entry.item.Id) })
      : kind !== 'tracks' && entry.id
      ? whoProps(showWho, { key: `${kind}-${index}`, load: groupWho(kind === 'artists' ? 'artist' : 'album', entry.id, range) })
      : null;
  return (
    <Dialog className="stat-page" label={title} onClose={onClose} focusSelf>
      <header className="stat-page-head">
        <button className="icon-btn" onClick={onClose} aria-label="Zurück">
          <Icon name="back" size={24} />
        </button>
        <h1>{title}</h1>
        <span />
      </header>
      {group && users?.length > 0 && (
        <ul className="stat-friends">
          {users.map((user) => (
            <li key={user.id}>
              {mine.some((friend) => friend.id === user.id) ? (
                <button onClick={() => go(() => showProfile(user.id))} aria-label={`Profil von ${user.name}`}>
                  <Face person={user} className={user.now?.playing ? 'stat-avatar big live' : 'stat-avatar big'} />
                  <strong>{user.name}</strong>
                </button>
              ) : (
                <>
                  <Face person={user} className={user.now?.playing ? 'stat-avatar big live' : 'stat-avatar big'} />
                  <strong>{user.me ? 'Du' : user.name}</strong>
                </>
              )}
              <small>{user.now?.item?.name || (user.me ? 'Aktivität' : '–')}</small>
            </li>
          ))}
        </ul>
      )}
      <p className="stat-page-range">{rangeLine(range, data?.since)}</p>
      <h2 className="stat-page-lead">
        {group ? (
          kind === 'tracks' && count > 0 ? (
            <>
              Ihr habt {period} <em>{number.format(count)} Songs</em> gehört.
            </>
          ) : (
            <>
              Eure <em>Top-{noun}</em> {period}.
            </>
          )
        ) : exact ? (
          <>
            Du hast {period} <em>{number.format(count)} {noun}</em> gehört.
          </>
        ) : (
          <>
            Deine <em>Top-{noun}</em> {period}.
          </>
        )}
      </h2>
      <hr />
      <ol className="stat-rank">
        {rows.map((raw, i) => {
          const entry = withImage(raw);
          const was = previous.size ? previous.get(keyOf(entry)) : undefined;
          const move = was === undefined ? null : was > i ? 'up' : was < i ? 'down' : null;
          let picture;
          let action;
          if (group && kind === 'tracks') {
            picture = <Cover id={entry.hasImage ? entry.albumId : null} size={240} />;
            action = () => (entry.albumId ? open({ type: 'album', id: entry.albumId }) : onSearch(entry.name));
          } else if (kind === 'artists') {
            picture = entry.id ? <Cover id={entry.hasImage ? entry.id : null} size={240} className="round" /> : <Art src={entry.image} round />;
            action = () => (entry.id ? open({ type: 'artist', id: entry.id, name: entry.name }) : onSearch(entry.name));
          } else if (kind === 'albums') {
            picture = entry.id ? <Cover id={entry.hasImage ? entry.id : null} size={240} /> : <Art src={entry.image} />;
            action = () => (entry.id ? open({ type: 'album', id: entry.id }) : open({ type: 'wanted', id: `album:${entry.artist}|${entry.name}`, name: entry.name, artist: entry.artist, album: entry.name }));
          } else {
            picture = entry.item?.AlbumId ? <Cover id={entry.item.AlbumPrimaryImageTag ? entry.item.AlbumId : null} size={240} /> : <Art src={entry.image} />;
            // Nicht in der Bibliothek: das Album dazu zeigen, dort lässt es sich anfragen
            action = () => (entry.item?.AlbumId ? open({ type: 'album', id: entry.item.AlbumId }) : open({ type: 'wanted', id: `track:${entry.artist}|${entry.name}`, name: entry.name, artist: entry.artist, title: entry.name }));
          }
          return (
            <li key={`${entry.id || ''}-${entry.artist || ''}-${entry.name}`}>
              <button onClick={() => go(action)} title={group ? undefined : sources(entry)}>
                <span className="stat-rank-no">
                  {move === 'up' && <i className="up" aria-label="gestiegen" />}
                  {i + 1}
                  {move === 'down' && <i className="down" aria-label="gefallen" />}
                </span>
                <span className={kind === 'artists' ? 'stat-rank-pic round' : 'stat-rank-pic'}>{picture}</span>
                <span className="stat-rank-text">
                  <strong>{entry.name}</strong>
                  {kind !== 'artists' && entry.artist && <small>{entry.artist}</small>}
                  <span>
                    <span className={whoOf(entry, i) ? 'stat-who' : undefined} {...(whoOf(entry, i) || {})}>
                      {playsText(entry.plays)}
                    </span>
                    {kind === 'artists' && !group ? `\u00a0· ${keep(span(timeOf(entry, data)))}` : ''}
                  </span>
                </span>
                {group && <Listeners people={entry.listeners || []} who={whoOf(entry, i)} />}
              </button>
            </li>
          );
        })}
      </ol>
      {!rows.length && <p className="widget-note">In diesem Zeitraum gibt es dazu noch nichts.</p>}
      {whoBox}
    </Dialog>
  );
}

// Was beim Antippen der Minuten-Kachel aufgeht: der Vergleich mit den Wochen davor
function StatSheet({ kind, lastfm, onClose }) {
  const [weeks, setWeeks] = useState(null);
  useEffect(() => {
    if (kind !== 'minutes') return undefined;
    let alive = true;
    Promise.all([api('/music/stats?range=90'), lastfm ? api('/lastfm/weeks?count=8').catch(() => null) : null])
      .then(([data, fm]) => {
        const { weeks: server, previousSoFar } = weeksOf(data.perDay, 8);
        const average = data.plays > 0 ? data.seconds / data.plays : AVERAGE_TRACK;
        // Je Woche wie die Hörzeit oben: Server, dazu was Last.fm mehr gezählt hat
        const minutes = (seconds, plays, fmPlays) => Math.round((seconds + Math.max(0, (fmPlays || 0) - plays) * average) / 60);
        const fmWeeks = new Map((fm?.weeks || []).map((w) => [w.start, w.plays]));
        const list = server.map((w) => ({ start: w.start, minutes: minutes(w.seconds, w.plays, fmWeeks.get(w.start)) }));
        const before = minutes(previousSoFar.seconds, previousSoFar.plays, fm?.previousSoFar);
        // fm: ob Last.fm diesmal wirklich Zahlen geliefert hat (ohne Pro-Konto nicht), nur dann steht es im Text
        alive && setWeeks({ list, before, fm: Boolean(fm?.weeks?.length) });
      })
      .catch((err) => {
        recordError('Statistik: Wochenvergleich', err);
        if (alive) setWeeks({ list: [], before: 0 });
      });
    return () => {
      alive = false;
    };
  }, [kind, lastfm]);
  let title;
  let body;
  if (kind === 'minutes') {
    title = 'Gehörte Minuten';
    if (!weeks) body = <p className="widget-note">Wird berechnet …</p>;
    else if (!weeks.list.length) body = <p className="widget-note">Die Wochen ließen sich gerade nicht laden.</p>;
    else {
      const list = weeks.list;
      const now = list.at(-1);
      // Verglichen mit der Vorwoche bis zum selben Wochentag
      const change = weeks.before ? Math.round(((now.minutes - weeks.before) / weeks.before) * 100) : null;
      const max = Math.max(1, ...list.map((w) => w.minutes));
      body = (
        <>
          <p className="stat-sheet-lead">
            <strong>{number.format(now.minutes)}</strong> Minuten diese Woche
            {change !== null && (
              <span className={change >= 0 ? 'up' : 'down'}>
                {change >= 0 ? '+' : ''}
                {change} % zur Vorwoche bis {WEEKDAYS_LONG[(new Date().getDay() + 6) % 7]}
              </span>
            )}
          </p>
          <ol className="week-bars" aria-label="Minuten je Woche">
            {list.map((week, i) => (
              <li key={week.start} className={i === list.length - 1 ? 'now' : undefined} title={`Woche ab ${dayLabel(week.start, { day: 'numeric', month: 'long' })}: ${number.format(week.minutes)} Min.`}>
                <span className="week-value">{number.format(week.minutes)}</span>
                <i style={{ height: `${Math.max(2, (week.minutes / max) * 100)}%` }} />
                <small>{i === list.length - 1 ? 'Diese' : dayLabel(week.start, { day: 'numeric', month: 'numeric' })}</small>
              </li>
            ))}
          </ol>
          <p className="dim stat-sheet-note">
            {weeks.fm ? 'Server und Last.fm, Montag bis Sonntag. Was nur Last.fm kennt, mit durchschnittlicher Titellänge gerechnet.' : 'Was über deinen Server lief, Montag bis Sonntag.'}
          </p>
        </>
      );
    }
  }
  return (
    <Dialog className="picker stat-sheet" label={title} onClose={onClose} closeOnBackdrop focusSelf>
      <div className="picker-body">
        <h2>{title}</h2>
        {body}
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}

// Führt zwei Ranglisten zusammen. Was über diesen Server lief, wird auch zu Last.fm gemeldet – die Zahlen
// zu addieren würde doppelt zählen. Darum gilt je Eintrag die größere der beiden.
function combine(server, lastfm, key) {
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
function splitGroups(list) {
  const names = new Set(list.map((a) => fold(a.name)));
  const out = new Map();
  const add = (entry) => {
    const key = fold(entry.name);
    const known = out.get(key);
    if (!known) return void out.set(key, { ...entry });
    known.plays += entry.plays;
    if (entry.seconds) known.seconds = (known.seconds || 0) + entry.seconds;
    if (!known.id && entry.id) Object.assign(known, { id: entry.id, hasImage: entry.hasImage });
    known.image ??= entry.image;
  };
  for (const entry of list) {
    const parts = groupedArtist(entry.name, (name) => names.has(fold(name)));
    if (!parts) add(entry);
    else for (const name of parts) add({ name, plays: entry.plays, ...(entry.seconds ? { seconds: entry.seconds } : {}) });
  }
  return [...out.values()].sort((a, b) => b.plays - a.plays);
}

// Hörzeit mit Last.fm: Last.fm kennt keine Längen. Was dort mehr gezählt ist als über den Server lief (der Server
// scrobbelt selbst mit), wird mit der durchschnittlichen Titellänge vom Server angesetzt.
const AVERAGE_TRACK = 210;
function listenSeconds(serverSeconds, serverPlays, fmPlays) {
  const extra = Math.max(0, (fmPlays || 0) - (serverPlays || 0));
  const average = serverPlays > 0 ? serverSeconds / serverPlays : AVERAGE_TRACK;
  return { seconds: serverSeconds + extra * average, estimated: extra * average };
}

// Hörzeit eines Eintrags: vom Server, dazu was Last.fm mehr gezählt hat (geschätzt wie oben)
const timeOf = (entry, data) => {
  const average = data?.plays > 0 ? data.seconds / data.plays : AVERAGE_TRACK;
  return (entry.seconds || 0) + Math.max(0, (entry.lastfm || 0) - (entry.server || 0)) * average;
};

const sources = (entry) => (entry.server && entry.lastfm ? `Dieser Server ${entry.server} · Last.fm ${entry.lastfm}` : entry.lastfm ? 'bei Last.fm gezählt' : 'über diesen Server gezählt');

// ── „Dein Jahr“: Rückblick wie Spotify Wrapped, aber aus dem, was die Statistik schon kennt ──
// Der Server liefert nur feste Zeiträume, das Jahr sind darum die letzten 365 Tage (nicht das Kalenderjahr).
// Quellen: /music/stats?range=365 (Jellyfin) und, wenn verbunden, /lastfm/overview?days=365; je Eintrag die höhere Zahl.
const RECAP_RANGE = '365';

// Bild-Kennung für Cover und Farbe: Bibliotheks-ID mit Bild, sonst eine Bild-Adresse (Last.fm, Katalog)
// Welches Bild dem Kopf der Statistik seine Farbe gibt. Bekommt die Ranglisten des Zeitraums (Einträge wie auf der
// Seite) und gibt eine Bildkennung für useTint zurück: Jellyfin-Kennung oder https-Adresse (Last.fm), sonst null.
//   albums[i]: { id, hasImage } vom Server oder { image } nur von Last.fm
//   tracks[i].item: Jellyfin-Titel mit AlbumId und AlbumPrimaryImageTag (fehlt bei reinen Last.fm-Titeln)
//   artist: Top-Künstler mit Bild aus der Bibliothek, { id, hasImage } oder { image }
function heroImage({ albums, tracks, artist }) {
  // TODO(human): Reihenfolge festlegen, welches Bild die Farbe gibt (Top-Album, Top-Song, Top-Künstler) und was
  // passiert, wenn eins fehlt. Vorläufig nur das Top-Album.
  return albums[0]?.hasImage ? albums[0].id : null;
}

function recapImage(kind, entry) {
  if (!entry) return null;
  if (kind === 'track') return entry.item?.AlbumId ? (entry.item.AlbumPrimaryImageTag ? entry.item.AlbumId : null) : entry.image || null;
  return entry.id ? (entry.hasImage ? entry.id : null) : entry.image || null;
}

function RecapPic({ kind, entry }) {
  if (kind === 'artist') return entry.id ? <Cover id={recapImage(kind, entry)} size={480} className="round" /> : <Art src={entry.image} round />;
  if (kind === 'album') return entry.id ? <Cover id={recapImage(kind, entry)} size={480} /> : <Art src={entry.image} />;
  return entry.item?.AlbumId ? <Cover id={recapImage(kind, entry)} size={480} /> : <Art src={entry.image} />;
}

// Aus den beiden Quellen die Zahlen für die Karten. Fehlendes bleibt null/leer, die Karte entfällt dann.
function buildRecap(data, fm) {
  const artists = combine(splitGroups((data.topArtists || []).map((a) => ({ ...a }))), splitGroups((fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays }))), (a) => fold(a.name));
  const albums = combine((data.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`);
  const server = (data.topTracks || []).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.[0] || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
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
  const months = new Map();
  const weekdays = new Array(7).fill(0);
  for (const day of data.perDay || []) {
    // Ein Tag ohne Datum (älterer Dienst) zählt nicht, statt die ganze Seite mitzureißen
    if (!day?.date) continue;
    months.set(day.date.slice(0, 7), (months.get(day.date.slice(0, 7)) || 0) + day.seconds);
    weekdays[(new Date(`${day.date}T12:00:00`).getDay() + 6) % 7] += day.seconds;
  }
  const bestMonth = [...months].sort((a, b) => b[1] - a[1])[0];
  const bestDay = weekdays.reduce((best, seconds, i) => (seconds > weekdays[best] ? i : best), 0);

  return {
    // Hörzeit samt dem, was nur Last.fm kennt (geschätzt wie in der Statistik)
    seconds: listenSeconds(data.seconds, data.plays, fm?.plays).seconds,
    activeDays: data.activeDays,
    songs: Math.max(data.tracks || 0, fm?.totals?.tracks || 0),
    artistCount: fm?.totals?.artists || artists.length,
    // Der Server nennt höchstens 40 Künstler: dann ist die Zahl nur eine Untergrenze
    artistCountIsMin: !fm?.totals?.artists && artists.length >= 40,
    artists: artists.slice(0, 5).map((a) => ({ ...a, time: timeOf(a, data) })),
    albums: albums.slice(0, 1),
    tracks: tracks.slice(0, 5),
    genres,
    month: months.size >= 2 && bestMonth ? { label: new Date(`${bestMonth[0]}-15T12:00:00`).toLocaleDateString('de', { month: 'long', year: 'numeric' }), seconds: bestMonth[1] } : null,
    weekday: data.activeDays >= 2 && weekdays[bestDay] > 0 ? { label: WEEKDAYS_LONG[bestDay], seconds: weekdays[bestDay] } : null,
    since: data.since,
  };
}

// ── „Dein Jahr“ als Geschichte wie Spotify Wrapped ──
// Vollbild, je Karte eine Aussage in großer Schrift auf der Farbe ihres Covers. Die Karten laufen von selbst weiter
// (Balken oben); Tippen rechts: weiter, links: zurück, Gedrückthalten: anhalten. Pfeiltasten und Leertaste am PC.
const CARD_MS = 6500;

// Die Fläche einer Karte: die Farbe des Covers, abgedunkelt, damit weiße Schrift immer gut lesbar bleibt
function RecapCard({ imageId, children }) {
  const tint = useTint(imageId);
  return (
    <section className="recap-card" style={tint ? { '--recap': tint } : undefined}>
      {children}
    </section>
  );
}

function RecapView({ recap, onClose }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const press = useRef(null);
  // Fehlende Bilder (Last.fm, Einzelkünstler aus Sammeleinträgen) in der Bibliothek suchen
  const withArtist = useLibraryImages('artists', recap.artists);
  const withAlbum = useLibraryImages('albums', recap.albums);
  const withTrack = useLibraryImages('tracks', recap.tracks);
  const artists = recap.artists.map(withArtist);
  const album = recap.albums[0] && withAlbum(recap.albums[0]);
  const tracks = recap.tracks.map(withTrack);
  const minutes = Math.round(recap.seconds / 60);
  const year = new Date().getFullYear();

  const cards = [];
  cards.push({
    key: 'intro',
    imageId: recapImage('artist', artists[0]),
    node: (
      <div className="recap-center">
        <p className="recap-kicker">Dein Jahr</p>
        <h2 className="recap-giant">{year}</h2>
        <p className="recap-line">
          {new Date(Date.now() - 364 * 86400000).toLocaleDateString('de', { day: 'numeric', month: 'short', year: 'numeric' })} – {new Date().toLocaleDateString('de', { day: 'numeric', month: 'short', year: 'numeric' })}
        </p>
      </div>
    ),
  });
  if (minutes > 0) {
    cards.push({
      key: 'minutes',
      imageId: recapImage('track', tracks[0]),
      node: (
        <div className="recap-center">
          <p className="recap-line">Du hast</p>
          <h2 className="recap-giant">{number.format(minutes)}</h2>
          <p className="recap-line">Minuten Musik gehört.</p>
          {minutes >= 1440 && <p className="recap-small">Das sind {number.format(Math.floor(minutes / 1440))} Tage am Stück.</p>}
        </div>
      ),
    });
  }
  if (artists[0]) {
    cards.push({
      key: 'artist',
      imageId: recapImage('artist', artists[0]),
      node: (
        <div className="recap-center">
          <p className="recap-kicker">Dein Top-Künstler</p>
          <div className="recap-pic round">
            <RecapPic kind="artist" entry={artists[0]} />
          </div>
          <h2 className="recap-name">{artists[0].name}</h2>
          <p className="recap-line">
            {playsText(artists[0].plays)} · {span(artists[0].time)}
          </p>
        </div>
      ),
    });
  }
  if (artists.length >= 3) {
    cards.push({
      key: 'artists',
      imageId: recapImage('artist', artists[1]),
      node: (
        <>
          <p className="recap-kicker">Deine Top-Künstler</p>
          <ol className="recap-top">
            {artists.map((artist, i) => (
              <li key={artist.name}>
                <span className="recap-no">{i + 1}</span>
                <span className="recap-thumb round">
                  <RecapPic kind="artist" entry={artist} />
                </span>
                <strong>{artist.name}</strong>
              </li>
            ))}
          </ol>
        </>
      ),
    });
  }
  if (tracks[0]) {
    cards.push({
      key: 'track',
      imageId: recapImage('track', tracks[0]),
      node: (
        <div className="recap-center">
          <p className="recap-kicker">Dein Top-Song</p>
          <div className="recap-pic">
            <RecapPic kind="track" entry={tracks[0]} />
          </div>
          <h2 className="recap-name">{tracks[0].name}</h2>
          <p className="recap-line">{tracks[0].artist}</p>
          <p className="recap-small">{number.format(tracks[0].plays)} Mal gehört</p>
        </div>
      ),
    });
  }
  if (tracks.length >= 3) {
    cards.push({
      key: 'tracks',
      imageId: recapImage('track', tracks[1]),
      node: (
        <>
          <p className="recap-kicker">Deine Top-Songs</p>
          <ol className="recap-top">
            {tracks.map((track, i) => (
              <li key={`${track.artist}-${track.name}`}>
                <span className="recap-no">{i + 1}</span>
                <span className="recap-thumb">
                  <RecapPic kind="track" entry={track} />
                </span>
                <span className="recap-top-text">
                  <strong>{track.name}</strong>
                  <small>{track.artist}</small>
                </span>
              </li>
            ))}
          </ol>
        </>
      ),
    });
  }
  if (album) {
    cards.push({
      key: 'album',
      imageId: recapImage('album', album),
      node: (
        <div className="recap-center">
          <p className="recap-kicker">Dein Top-Album</p>
          <div className="recap-pic">
            <RecapPic kind="album" entry={album} />
          </div>
          <h2 className="recap-name">{album.name}</h2>
          <p className="recap-line">{album.artist}</p>
        </div>
      ),
    });
  }
  if (recap.weekday || recap.month) {
    cards.push({
      key: 'rhythm',
      imageId: recapImage('album', album),
      node: (
        <div className="recap-center">
          {recap.weekday && (
            <>
              <p className="recap-line">Am meisten Musik lief</p>
              <h2 className="recap-name">{recap.weekday.label}s</h2>
            </>
          )}
          {recap.month && <p className="recap-small">Dein stärkster Monat: {recap.month.label}</p>}
        </div>
      ),
    });
  }
  cards.push({
    key: 'summary',
    imageId: recapImage('artist', artists[0]),
    node: (
      <div className="recap-summary">
        {artists[0] && (
          <div className="recap-summary-pic">
            <RecapPic kind="artist" entry={artists[0]} />
          </div>
        )}
        <div className="recap-summary-cols">
          {artists.length > 0 && (
            <div>
              <h3>Top-Künstler</h3>
              <ol>
                {artists.map((a) => (
                  <li key={a.name}>{a.name}</li>
                ))}
              </ol>
            </div>
          )}
          {tracks.length > 0 && (
            <div>
              <h3>Top-Songs</h3>
              <ol>
                {tracks.map((t) => (
                  <li key={`${t.artist}-${t.name}`}>{t.name}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
        <div className="recap-summary-cols">
          {minutes > 0 && (
            <div>
              <h3>Minuten</h3>
              <p className="recap-summary-big">{number.format(minutes)}</p>
            </div>
          )}
          {recap.genres[0] && (
            <div>
              <h3>Top-Genre</h3>
              <p className="recap-summary-big">{recap.genres[0][0]}</p>
            </div>
          )}
        </div>
        <p className="recap-summary-foot">MX Audio · Dein Jahr {year}</p>
      </div>
    ),
  });

  const last = cards.length - 1;
  const step = (by) => setIndex((now) => {
    const next = now + by;
    if (next > last) {
      onClose();
      return now;
    }
    return Math.max(0, next);
  });
  // Von selbst weiter, außer auf der letzten Karte oder solange gedrückt gehalten wird
  useEffect(() => {
    if (paused || index === last) return undefined;
    const timer = setTimeout(() => setIndex((now) => Math.min(last, now + 1)), CARD_MS);
    return () => clearTimeout(timer);
  }, [index, paused, last]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const card = cards[Math.min(index, last)];

  // Kurz tippen: links zurück, sonst weiter. Länger halten (über 250 ms): nur anhalten
  const down = (e) => {
    press.current = { at: Date.now(), x: e.clientX };
    setPaused(true);
  };
  const up = (e) => {
    const start = press.current;
    press.current = null;
    setPaused(false);
    if (!start || Date.now() - start.at > 250) return;
    const box = e.currentTarget.getBoundingClientRect();
    step(e.clientX - box.left < box.width * 0.3 ? -1 : 1);
  };

  return (
    <Dialog className="recap" label="Dein Jahr" onClose={onClose} focusSelf>
      <div className="recap-stage">
        <ol className="recap-progress" aria-hidden="true">
          {cards.map((c, i) => (
            <li key={c.key} className={i < index ? 'done' : i === index ? 'now' : ''}>
              <i style={i === index ? { animationDuration: `${CARD_MS}ms`, animationPlayState: paused ? 'paused' : 'running' } : undefined} />
            </li>
          ))}
        </ol>
        <button className="icon-btn recap-close" onClick={onClose} aria-label="Schließen">
          <Icon name="close" size={24} />
        </button>
        <div className="recap-tap" onPointerDown={down} onPointerUp={up} onPointerCancel={() => setPaused(false)} onPointerLeave={() => press.current && setPaused(false)}>
          <RecapCard key={card.key} imageId={card.imageId}>
            <div className="recap-content" aria-live="polite">
              {card.node}
            </div>
          </RecapCard>
        </div>
      </div>
    </Dialog>
  );
}

// Der Einstieg oben in der Statistik: holt die 365 Tage selbst (unabhängig vom gewählten Zeitraum) und erscheint
// nur, wenn es etwas zu zeigen gibt. Eine ruhige Zeile mit dem Bild des Top-Künstlers.
function RecapEntry({ lastfm }) {
  const [data, setData] = useState(null);
  const [fm, setFm] = useState(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let alive = true;
    api(`/music/stats?range=${RECAP_RANGE}`)
      .then((answer) => alive && setData(answer))
      .catch((err) => recordError('Statistik: Jahresrückblick', err));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    setFm(null);
    if (!lastfm) return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${RECAP_RANGE}`)
      .then((answer) => alive && !answer.error && setFm(answer))
      .catch((err) => recordError('Statistik: Last.fm Jahresrückblick', err));
    return () => {
      alive = false;
    };
  }, [lastfm]);
  const recap = useMemo(() => (data && (data.plays > 0 || fm?.artists?.length > 0) ? buildRecap(data, fm) : null), [data, fm]);
  const top = useLibraryImages('artists', recap ? recap.artists.slice(0, 1) : NONE);
  if (!recap) return null;
  const face = recap.artists[0] && top(recap.artists[0]);
  return (
    <>
      <button className="recap-entry" onClick={() => setShown(true)}>
        {face && (
          <span className="recap-entry-pic">
            <RecapPic kind="artist" entry={face} />
          </span>
        )}
        <span className="recap-entry-text">
          <strong>Dein Jahr {new Date().getFullYear()}</strong>
          <small>Deine Musik der letzten 365 Tage</small>
        </span>
      </button>
      {shown && <RecapView recap={recap} onClose={() => setShown(false)} />}
    </>
  );
}
const NONE = [];

// Eine Statistik aus zwei Quellen: Jellyfin weiß, wann und wie lange über diesen Server gehört wurde,
// Last.fm kennt zusätzlich alles, was anderswo lief.
// Letzter Stand je Zeitraum, auch über einen Neustart (localStorage): Die Seite steht damit sofort da und frischt
// im Hintergrund auf, statt bei jedem Öffnen auf die Auswertung zu warten
const STATS_KEY = 'musikapp.statsLast';
let lastStats = null;
function rememberedStats(range) {
  if (!lastStats) {
    try {
      lastStats = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
    } catch {
      lastStats = {};
    }
  }
  return lastStats[range] || null;
}
function rememberStats(range, data) {
  rememberedStats(range);
  lastStats[range] = data;
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(lastStats));
  } catch {
    // Kein Platz: dann eben nur bis zum Neustart
    lastStats = { [range]: data };
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(lastStats));
    } catch {
      // auch das nicht
    }
  }
}

// ── Freunde: dieselbe Ansicht wie „Ich“, aber alle Konten zusammen (Maxim 8.12.) ──
// Aus /music/friends: group.top (Titel), group.artists, group.albums, group.plays/seconds. Ein älterer Dienst kennt
// nur group.top: Dann kommen die Künstler aus den Top-5 jedes Kontos und die Minuten aus der Summe der Konten.
function groupLists(answer) {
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
    artists,
    albums: group.albums || [],
    count: group.tracks || 0,
    plays: group.plays ?? users.reduce((n, u) => n + u.plays, 0),
    seconds: group.seconds ?? users.reduce((n, u) => n + u.seconds, 0),
  };
}

// Namen wie „Du, Anna und Ben“
function namesLine(users) {
  const names = users.map((u) => (u.me ? 'Du' : u.name));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0] || '';
}

function GroupStats({ answer, range, period, open, onSearch, TrackList }) {
  const lists = useMemo(() => groupLists(answer), [answer]);
  const users = answer?.users || [];
  const [sheet, setSheet] = useState(null);
  // Die Top-Songs als echte Titel der Bibliothek, damit die Liste aussieht und spielt wie bei „Ich“
  const ids = lists.tracks.slice(0, SHORT.tracks).map((t) => t.id).join(',');
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!ids) return setItems([]);
    let alive = true;
    jf('Items', { ids })
      .then((data) => {
        if (!alive) return;
        const byId = new Map((data.Items || []).map((item) => [item.Id, item]));
        setItems(ids.split(',').map((id) => byId.get(id)).filter(Boolean));
      })
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [ids]);
  const plays = useMemo(() => Object.fromEntries(lists.tracks.map((t) => [t.id, t.plays])), [lists]);
  const top = { track: lists.tracks[0], artist: lists.artists[0], album: lists.albums[0] };
  // Wer wie viel: jede Zahl in Kacheln und Karten antippbar, mit den Hörern, die der Dienst mitliefert
  const [whoBox, showWho] = useWho();
  const meId = users.find((u) => u.me)?.id;
  const who = (key, entry) => (entry?.listeners?.length ? { className: 'stat-who', ...whoProps(showWho, { key, people: listenersOf(entry.listeners, meId) }) } : {});
  return (
    <>
      <header className="sx-hero sx-group">
        {/* Antippen zeigt, wer wie viele Minuten beigetragen hat (Maxim 8.12.) */}
        <span className="sx-faces stat-who" {...whoProps(showWho, { key: 'faces', align: 'left', unit: { one: 'Minute', many: 'Minuten' }, people: users.map((u) => ({ id: u.id, name: u.name, plays: Math.round(u.seconds / 60), me: u.me })) }, 'Wer wie viele Minuten gehört hat')}>
          {users.slice(0, 4).map((user) => (
            <Face key={user.id} person={user} className="stat-avatar" />
          ))}
        </span>
        <div className="stat-lead">
          <small>Musik {period} zusammen</small>
          <strong>
            {minutesOf(lists.seconds)} <span>Minuten</span>
          </strong>
        </div>
        <p className="stat-sub">
          <b>{namesLine(users)}</b>
          <span>{playsText(lists.plays)}</span>
          {lists.count > 0 && <span>{number.format(lists.count)} Titel</span>}
        </p>
      </header>

      {sheet && <StatPage kind={sheet} range={range} period={period} group={lists} users={users} open={open} onSearch={onSearch} onClose={() => setSheet(null)} />}
      <div className="stat-tiles">
        {top.track && (
          <button className="stat-tile" onClick={() => setSheet('tracks')}>
            <small>Top-Song</small>
            <strong title={top.track.name}>{top.track.name}</strong>
            <Cover id={top.track.hasImage ? top.track.albumId : null} size={360} />
            <span>
              {top.track.artist}
              <br />
              <span {...who('tile-track', top.track)}>{playsText(top.track.plays)}</span>
            </span>
          </button>
        )}
        {top.artist && (
          <button className="stat-tile" onClick={() => setSheet('artists')}>
            <small>Top-Künstler</small>
            <strong title={top.artist.name}>{top.artist.name}</strong>
            <Cover id={top.artist.hasImage ? top.artist.id : null} size={360} className="round" />
            <span>
              <span {...who('tile-artist', top.artist)}>{playsText(top.artist.plays)}</span>
            </span>
          </button>
        )}
        {top.album && (
          <button className="stat-tile" onClick={() => setSheet('albums')}>
            <small>Top-Album</small>
            <strong title={top.album.name}>{top.album.name}</strong>
            <Cover id={top.album.hasImage ? top.album.id : null} size={360} />
            <span>
              {top.album.artist}
              <br />
              <span {...who('tile-album', top.album)}>{playsText(top.album.plays)}</span>
            </span>
          </button>
        )}
      </div>

      {lists.artists.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Top-Künstler</h2>
            {lists.artists.length > SHORT.artists && (
              <button className="ghost" onClick={() => setSheet('artists')}>
                Alle anzeigen
              </button>
            )}
          </header>
          <div className="grid stat-albums stat-artists">
            {lists.artists.slice(0, SHORT.artists).map((artist) => (
              <button key={artist.id} className="card" onClick={() => open({ type: 'artist', id: artist.id, name: artist.name })} title={artist.listeners?.map((l) => `${l.name} ${l.plays}`).join(' · ')}>
                <Cover id={artist.hasImage ? artist.id : null} size={360} className="round" />
                <strong>{artist.name}</strong>
                <small>
                  <span {...who(`artist-${artist.id}`, artist)}>{playsText(artist.plays)}</span>
                </small>
              </button>
            ))}
          </div>
        </section>
      )}

      {items.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Top-Songs</h2>
            {lists.tracks.length > SHORT.tracks && (
              <button className="ghost" onClick={() => setSheet('tracks')}>
                Alle anzeigen
              </button>
            )}
          </header>
          <TrackList items={items} showAlbum showPlays plays={plays} />
        </section>
      )}

      {lists.albums.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Top-Alben</h2>
            {lists.albums.length > SHORT.albums && (
              <button className="ghost" onClick={() => setSheet('albums')}>
                Alle anzeigen
              </button>
            )}
          </header>
          <div className="grid stat-albums">
            {lists.albums.slice(0, SHORT.albums).map((album) => (
              <button key={album.id} className="card" onClick={() => open({ type: 'album', id: album.id })} title={album.listeners?.map((l) => `${l.name} ${l.plays}`).join(' · ')}>
                <Cover id={album.hasImage ? album.id : null} size={360} />
                <strong>{album.name}</strong>
                <small>
                  {album.artist} · <span {...who(`album-${album.id}`, album)}>{playsText(album.plays)}</span>
                </small>
              </button>
            ))}
          </div>
        </section>
      )}
      {whoBox}
    </>
  );
}

export default function Stats({ open, TrackList, onSearch, active, shown }) {
  const [range, setRange] = useState('7');
  // Neu laden, sobald die Seite wieder zu sehen ist (zurück vom Album, aus einem anderen Bereich, App wieder im
  // Vordergrund): Sie bleibt im Hintergrund geladen und zeigte sonst bis zum Neustart den Stand vom ersten Öffnen.
  // Dabei bleibt der alte Stand stehen, bis der neue da ist (kein Aufblitzen der Platzhalter).
  const [fresh, setFresh] = useState(0);
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current) setFresh((n) => n + 1);
    wasShown.current = shown;
  }, [shown]);
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && wasShown.current && setFresh((n) => n + 1);
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  const lastRange = useRef(range);
  // Die Seite bleibt im Hintergrund geladen: Bei jedem Öffnen beginnt sie wieder mit der Woche (Maxims Wunsch).
  // Zurück von einem Album aus der Statistik zählt nicht als Öffnen, der gewählte Zeitraum bleibt dann.
  useEffect(() => {
    if (active) setRange('7');
  }, [active]);
  const [who, setWho] = useState('me');
  const [state, setState] = useState(() => ({ data: rememberedStats('7'), error: null }));
  const { status: lastfmStatus, reload: reloadLastfm } = useLastfm();
  const [withLastfm, setWithLastfm] = useLastfmChoice();
  // Last.fm zählt nur mit, wenn es verbunden ist und der Schalter im Kopf an ist
  const useFm = Boolean(lastfmStatus?.connected) && withLastfm;
  const [scrobbles, setScrobbles] = useState(null);
  const [connecting, setConnecting] = useState(false);
  // Am Handy läuft die Zeitraum-Leiste seitlich: der gewählte Zeitraum bleibt in Sicht
  const rangeBar = useRef(null);
  useEffect(() => {
    rangeBar.current?.querySelector('button[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [range]);

  useEffect(() => {
    let alive = true;
    // Neuer Zeitraum: Platzhalter zeigen. Nur aufgefrischt: alter Stand bleibt, ein Fehler verdrängt ihn nicht
    const refresh = lastRange.current === range;
    lastRange.current = range;
    if (!refresh) setState({ data: rememberedStats(range), error: null });
    api(`/music/stats?range=${range}`)
      .then((data) => {
        rememberStats(range, data);
        if (alive) setState({ data, error: null });
      })
      .catch((err) => alive && setState((old) => (old.data ? old : { data: null, error: err.message })));
    return () => {
      alive = false;
    };
  }, [range, fresh]);

  const fmFor = useRef(null);
  useEffect(() => {
    const key = `${range}|${useFm}`;
    if (fmFor.current !== key) setScrobbles(null);
    fmFor.current = key;
    if (!useFm) return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${range}`)
      .then((data) => alive && setScrobbles(data))
      .catch((err) => alive && setScrobbles((old) => (old && !old.error ? old : { error: err.message })));
    return () => {
      alive = false;
    };
  }, [range, useFm, fresh]);

  const { data, error } = state;
  const fm = useFm && scrobbles && !scrobbles.error ? scrobbles : null;
  const [sheet, setSheet] = useState(null); // 'minutes' | 'tracks' | 'artists' | 'albums'
  // Für „Top-Songs mit Freunden“: alle Konten auf dem Server im selben Zeitraum
  const [friends, setFriends] = useState(null);
  const friendsFor = useRef(null);
  useEffect(() => {
    let alive = true;
    if (friendsFor.current !== range) setFriends(null);
    friendsFor.current = range;
    api(`/music/friends?range=${range}`)
      .then((answer) => alive && setFriends(answer))
      .catch((err) => recordError('Statistik: Freunde', err));
    return () => {
      alive = false;
    };
  }, [range, fresh]);
  const period = { 7: 'diese Woche', 14: 'letzte und diese Woche', 60: 'in den letzten 60 Tagen', 30: 'in den letzten 30 Tagen', 90: 'in den letzten 90 Tagen', 365: 'im letzten Jahr', all: data?.since ? `seit ${dayLabel(data.since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'insgesamt' }[range];

  const artists = useMemo(() => combine(splitGroups((data?.topArtists || []).map((a) => ({ ...a }))), splitGroups((fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays }))), (a) => fold(a.name)).slice(0, 10), [data, fm]);
  // Einzelkünstler aus Sammeleinträgen und reine Last.fm-Einträge bekommen ihr Bild aus der Bibliothek
  const artistPic = useLibraryImages('artists', artists);
  // Hörzeit samt Last.fm (geschätzt, siehe listenSeconds)
  const listened = data ? (fm ? listenSeconds(data.seconds, data.plays, fm.plays) : { seconds: data.seconds, estimated: 0 }) : null;
  const albums = useMemo(
    () => combine((data?.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`).slice(0, 12),
    [data, fm]
  );
  // Titel: was auf dem Server liegt, bleibt abspielbar; nur bei Last.fm Gezähltes steht darunter
  const tracks = useMemo(() => {
    // Single und Album zählen als ein Song (sameSong.js), wie Herz und Wiedergaben-Spalte
    const server = mergeVersions(data?.topTracks || [], (t) => t.item).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.[0] || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
    // Last.fm kennt oft nur einen der Künstler („Kalman Chodakiewitz“ statt „Petite Meller, Kalman …“):
    // gleicher Titel und der Künstler steckt im Eintrag vom Server, dann ist es derselbe
    const lastfm = (fm?.tracks || []).map((t) => {
      const same = server.find((s) => fold(s.name) === fold(t.name) && fold(s.item.Artists?.join(' ') || s.artist).includes(fold(t.artist)));
      return { name: t.name, artist: same ? same.artist : t.artist, plays: t.plays };
    });
    // Last.fm führt denselben Titel manchmal unter zwei Künstlern (je nachdem, wer gescrobbelt hat): bei längeren
    // Titeln zählt gleicher Name als derselbe Titel, die Wiedergaben werden zusammengezählt
    const merged = [];
    for (const entry of combine(server, lastfm, (t) => `${fold(t.name)}|${fold(t.artist)}`)) {
      const twin = !entry.item && fold(entry.name).length >= 8 && merged.find((m) => !m.item && fold(m.name) === fold(entry.name));
      if (twin) {
        twin.plays += entry.plays;
        twin.lastfm += entry.lastfm;
        if (!twin.artist.includes(entry.artist)) twin.artist = `${twin.artist}, ${entry.artist}`;
      } else merged.push({ ...entry });
    }
    return merged.sort((a, b) => b.plays - a.plays).slice(0, 12);
  }, [data, fm]);
  const playable = tracks.filter((t) => t.item);
  const elsewhere = tracks.filter((t) => !t.item);
  const plays = useMemo(() => Object.fromEntries(playable.map((t) => [t.item.Id, t.plays])), [playable]);
  // Auf der Seite selbst nur die ersten Einträge, die ganze Liste steht hinter „Alle anzeigen“
  const shownPlayable = playable.slice(0, SHORT.tracks);
  const shownElsewhere = elsewhere.slice(0, Math.max(0, SHORT.tracks - shownPlayable.length));

  const { friends: myFriends } = useFriends();
  useEffect(() => watchLists(), []);
  const [whoBox, showWho] = useWho();
  const [leaving, setLeaving] = useState(false);
  const disconnect = async () => {
    setLeaving(false);
    await api('/lastfm/disconnect', { method: 'POST' });
    reloadLastfm();
  };

  const hasData = Boolean(data && (data.plays > 0 || fm?.artists.length > 0));
  const myName = friends?.users?.find((u) => u.me)?.name || '';
  // Der Kopf färbt sich wie das Spotify-Profil: Verlauf aus der Farbe eines Covers dieses Zeitraums
  // Bei „Freunde“ färbt das gemeinsame Top-Album den Kopf
  const groupAlbum = friends?.group?.albums?.find((a) => a.hasImage) || null;
  const groupReady = who === 'friends' && friends?.users?.length > 1 && friends.group?.top?.length > 0;
  const tint = useTint(who === 'me' ? (hasData ? heroImage({ albums, tracks, artist: artists[0] ? artistPic(artists[0]) : null }) : null) : groupAlbum?.id || null);

  return (
    <div className={`stats${(who === 'me' && hasData) || groupReady ? ' sx-tinted' : ''}`} style={tint ? { '--sx-tint': tint } : undefined}>
      {/* Ein ruhiger Kopf wie die Chips in Suche und Bibliothek: wer, dann der Zeitraum, am PC in einer Reihe.
          Last.fm rechts als Schalter */}
      <div className="stats-head">
        <div className="stat-chips" role="group" aria-label="Statistik von">
          <button aria-pressed={who === 'me'} onClick={() => setWho('me')}>
            Ich
          </button>
          <button aria-pressed={who === 'friends'} onClick={() => setWho('friends')}>
            Freunde
          </button>
          {lastfmStatus?.connected && who === 'me' && (
            <button className="stat-chip-fm" aria-pressed={withLastfm} onClick={() => setWithLastfm(!withLastfm)} title={withLastfm ? 'Last.fm zählt mit. Antippen: nur dein Server' : 'Nur dein Server. Antippen: Last.fm dazunehmen'}>
              Last.fm
            </button>
          )}
        </div>
        <div className="stat-chips" role="group" aria-label="Zeitraum" ref={rangeBar}>
          {RANGES.map(([id, label]) => (
            <button key={id} aria-pressed={range === id} onClick={() => setRange(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Freunde: oben wie „Ich“, nur für alle zusammen; darunter, was gerade läuft, die Rangliste und der Geschmack */}
      {groupReady && <GroupStats answer={friends} range={range} period={period} open={open} onSearch={onSearch} TrackList={TrackList} />}
      {who === 'friends' && <Friends range={range} period={period} open={open} lead={!groupReady} />}
      <div hidden={who !== 'me'}>
      {/* Immer eine Antwort: Meldung mit „Erneut versuchen“ bei Fehler, bei langer Wartezeit ein Hinweis */}
      {!data && <Waiting error={error} retry={() => { setState((old) => ({ ...old, error: null })); setFresh((n) => n + 1); }}>Statistik wird berechnet …</Waiting>}
      {data && data.plays === 0 && !fm?.artists.length && <p className="widget-note">In diesem Zeitraum wurde keine gehörte Musik aufgezeichnet.</p>}
      {/* Kopf wie das Spotify-Profil: Profilbild, darüber was es ist, die Zahl groß, darunter die Fakten */}
      {hasData && (
        <header className="sx-hero">
          <MyAvatar name={myName} className="sx-face" />
          <div className="stat-lead">
            <small>Musik {period}</small>
            <strong>
              {minutesOf(listened.seconds)} <span>Minuten</span>
            </strong>
          </div>
          <p className="stat-sub">
            {myName && <b>{myName}</b>}
            <span>{playsText(Math.max(data.plays, fm?.plays || 0))}</span>
            <span>{number.format(Math.max(data.tracks, fm?.totals?.tracks || 0))} Titel</span>
            <button className="link" onClick={() => setSheet('minutes')}>
              Wochen vergleichen
            </button>
          </p>
        </header>
      )}
      {/* Rückblicke nebeneinander: das Jahr immer, dazu Woche oder Monat als Bilderserie */}
      <div className="sx-recaps">
        <RecapEntry lastfm={useFm} />
        {/* Woche bzw. Kalendermonat als Bilderserie zum Teilen (holt die Zahlen selbst) */}
        {hasData && range === '7' && <StatStory kind="week" />}
        {hasData && range === '30' && <StatStory kind="month" />}
      </div>
      {hasData && (
        <>
          {/* Die Meldungen von server/lastfm.js nennen Last.fm meist schon selbst */}
          {scrobbles?.error && <p className="widget-note">{/^Last\.fm\b/.test(scrobbles.error) ? scrobbles.error : `Last.fm: ${scrobbles.error}`}</p>}

          {/* Kacheln wie Spotifys Streamingstatistik: Minuten, Top-Künstler, Top-Song, Top-Album. Antippen zeigt
              die Top 5, bei den Minuten den Vergleich mit den Wochen davor */}
          {sheet === 'minutes' && <StatSheet kind={sheet} lastfm={useFm} onClose={() => setSheet(null)} />}
          {sheet && sheet !== 'minutes' && (
            <StatPage
              kind={sheet}
              range={range}
              period={period}
              data={data}
              fm={fm}
              artists={artists}
              tracks={tracks}
              albums={albums}
              lastfm={useFm}
              open={open}
              onSearch={onSearch}
              onClose={() => setSheet(null)}
            />
          )}
          <div className="stat-tiles">
            {tracks[0] && (
              <button className="stat-tile" onClick={() => setSheet('tracks')}>
                <small>Top-Song</small>
                <strong title={tracks[0].name}>{tracks[0].name}</strong>
                <Cover id={tracks[0].item?.AlbumPrimaryImageTag ? tracks[0].item.AlbumId : null} size={360} />
                <span>
                  {tracks[0].artist}
                  <br />
                  {tracks[0].item?.Id ? (
                    <span className="stat-who" {...whoProps(showWho, { key: 'tile-track', load: songWho(tracks[0].item.Id) })}>
                      {playsText(tracks[0].plays)}
                    </span>
                  ) : (
                    playsText(tracks[0].plays)
                  )}
                </span>
              </button>
            )}
            {artists[0] && (
              <button className="stat-tile" onClick={() => setSheet('artists')}>
                <small>Top-Künstler</small>
                <strong title={artists[0].name}>{artists[0].name}</strong>
                <Cover id={artistPic(artists[0]).hasImage ? artistPic(artists[0]).id : null} size={360} className="round" />
                <span>
                  <MyWho show={showWho} id={artistPic(artists[0]).id} kind="artist" range={range} spot="tile-artist">
                    {playsText(artists[0].plays)}
                  </MyWho>
                </span>
              </button>
            )}
            {albums[0] && (
              <button className="stat-tile" onClick={() => setSheet('albums')}>
                <small>Top-Album</small>
                <strong title={albums[0].name}>{albums[0].name}</strong>
                {albums[0].id ? <Cover id={albums[0].hasImage ? albums[0].id : null} size={360} /> : <Art src={albums[0].image} />}
                <span>
                  {albums[0].artist}
                  <br />
                  <MyWho show={showWho} id={albums[0].id} kind="album" range={range} spot="tile-album">
                    {playsText(albums[0].plays)}
                  </MyWho>
                </span>
              </button>
            )}
          </div>

          {/* Wie das Spotify-Profil: erst Künstler als Reihe runder Bilder, dann Songs, dann Alben; die
              Diagramme kommen danach */}
          {artists.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Top-Künstler</h2>
                {artists.length > SHORT.artists && (
                  <button className="ghost" onClick={() => setSheet('artists')}>
                    Alle anzeigen
                  </button>
                )}
              </header>
              <div className="grid stat-albums stat-artists">
                {artists.slice(0, SHORT.artists).map(artistPic).map((artist) => (
                  <button key={artist.id || artist.name} className="card" onClick={() => (artist.id ? open({ type: 'artist', id: artist.id, name: artist.name }) : onSearch(artist.name))} title={`${sources(artist)} · ${span(timeOf(artist, data))}`}>
                    {artist.id ? <Cover id={artist.hasImage ? artist.id : null} size={360} className="round" /> : <Art src={artist.image} round />}
                    <strong>{artist.name}</strong>
                    <small>
                      <MyWho show={showWho} id={artist.id} kind="artist" range={range} spot={`artist-${artist.id || artist.name}`}>
                        {playsText(artist.plays)}
                      </MyWho>
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {tracks.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Top-Songs</h2>
                {tracks.length > SHORT.tracks && (
                  <button className="ghost" onClick={() => setSheet('tracks')}>
                    Alle anzeigen
                  </button>
                )}
              </header>
              {shownPlayable.length > 0 && <TrackList items={shownPlayable.map((t) => t.item)} showAlbum showPlays plays={plays} />}
              {shownElsewhere.length > 0 && (
                <ol className="plain-tracks">
                  {shownElsewhere.map((track) => (
                    <li key={`${track.artist}-${track.name}`}>
                      <button onClick={() => onSearch(track.name)} title="Bei Last.fm gezählt. In der Bibliothek suchen">
                        <span className="mono rank-no" />
                        <span className="track-title">
                          <strong>{track.name}</strong>
                          <small>{track.artist}</small>
                        </span>
                        <span className="dim stat-plays">{playsText(track.plays)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}

          {albums.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Top-Alben</h2>
                {albums.length > SHORT.albums && (
                  <button className="ghost" onClick={() => setSheet('albums')}>
                    Alle anzeigen
                  </button>
                )}
              </header>
              <div className="grid stat-albums">
                {albums.slice(0, SHORT.albums).map((album) => (
                  <button key={album.id || `${album.artist}-${album.name}`} className="card" onClick={() => (album.id ? open({ type: 'album', id: album.id }) : onSearch(album.name))} title={sources(album)}>
                    {album.id ? <Cover id={album.hasImage ? album.id : null} size={360} /> : <Art src={album.image} />}
                    <strong>{album.name}</strong>
                    <small>
                      {album.artist} ·{' '}
                      <MyWho show={showWho} id={album.id} kind="album" range={range} spot={`album-${album.id || album.name}`}>
                        {playsText(album.plays)}
                      </MyWho>
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Wie viele Minuten die Freunde gehört haben, als Reihe runder Profilbilder. Zählt nur, was über
              diesen Server lief (auch bei dir), damit der Vergleich fair bleibt */}
          {friends?.users?.length > 1 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Minuten mit Freunden</h2>
                <button className="ghost" onClick={() => setWho('friends')}>
                  Alle anzeigen
                </button>
              </header>
              <div className="grid stat-albums stat-people">
                {friends.users.map((user) => {
                  const known = user.me || myFriends.some((friend) => friend.id === user.id);
                  return (
                    <button key={user.id} className={user.me ? 'card me' : 'card'} disabled={!known} onClick={() => (user.me ? setSheet('minutes') : showProfile(user.id))} aria-label={`${user.me ? 'Du' : user.name}: ${minutesOf(user.seconds)} Minuten`}>
                      <Face person={user} className={user.now?.playing && !user.now?.paused ? 'stat-avatar live' : 'stat-avatar'} />
                      <strong>{user.me ? 'Du' : user.name}</strong>
                      <small>{minutesOf(user.seconds)} Min.</small>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {whoBox}
          {data.plays > 0 && <TimeChart stats={data} />}
          {data.plays > 0 && <Heatmap stats={data} />}

          {fm?.recent.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Zuletzt gehört</h2>
              </header>
              <ol className="plain-tracks with-art">
                {fm.recent.slice(0, SHORT.recent).map((track, i) => (
                  <li key={`${track.at}-${track.name}-${i}`}>
                    <button onClick={() => onSearch(track.name)} title="In der Bibliothek suchen">
                      <Art src={track.image} />
                      <span className="track-title">
                        <strong>{track.name}</strong>
                        <small>{[track.artist, track.album].filter(Boolean).join(' · ')}</small>
                      </span>
                      <span className="dim">{track.now ? 'läuft gerade' : track.at ? ago(track.at) : ''}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}

      {lastfmStatus && !lastfmStatus.hidden && (
        <footer className="stats-sources">
          {lastfmStatus.connected ? (
            <p>
              {withLastfm && scrobbles?.error
                ? `Quelle: gerade nur dieser Server (Jellyfin). Last.fm als ${lastfmStatus.username} ist verbunden, liefert aber nichts (Meldung oben).`
                : withLastfm
                ? `Quellen: dieser Server (Jellyfin) und Last.fm als ${lastfmStatus.username}${fm ? ` (${number.format(fm.scrobbles)} Scrobbles insgesamt)` : ''}. Je Eintrag gilt die höhere der beiden Zahlen. Hörzeit und Diagramme kennen nur diesen Server.`
                : `Quelle: nur dieser Server (Jellyfin). Last.fm als ${lastfmStatus.username} ist verbunden, zählt aber gerade nicht mit.`}{' '}
              {leaving ? (
                <span className="set-confirm">
                  <button className="secondary danger" onClick={disconnect}>
                    Wirklich trennen
                  </button>
                  <button className="ghost" onClick={() => setLeaving(false)}>
                    Abbrechen
                  </button>
                </span>
              ) : (
                <button className="link" onClick={() => setLeaving(true)}>
                  Last.fm trennen
                </button>
              )}
            </p>
          ) : connecting ? (
            <LastfmConnect status={lastfmStatus} onConnected={reloadLastfm} purpose="Last.fm kennt auch, was du unterwegs und über andere Apps hörst." />
          ) : (
            <p>
              Quelle: dieser Server (Jellyfin).{' '}
              <button className="link" onClick={() => setConnecting(true)}>
                Last.fm dazunehmen
              </button>
            </p>
          )}
        </footer>
      )}
      </div>
    </div>
  );
}
