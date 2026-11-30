import { useEffect, useMemo, useRef, useState } from 'react';
import { api, jf } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { ago, span } from '../format.js';
import Friends from './Friends.jsx';
import Art from '../Art.jsx';
import { LastfmConnect, useLastfm } from './Lastfm.jsx';
import { useUserImage } from '../MyAvatar.jsx';
import { showProfile, useFriends, watchLists } from '../social.js';
import { useTint } from '../tint.js';
import '../stats-recap.css';
import '../stats-clean.css';

// Wie bei Spotify von der Woche bis zum Jahr (server: social/stats.js, Last.fm: server/lastfm.js)
const RANGES = [
  ['7', 'Woche'],
  ['14', '2 Wochen'],
  ['30', 'Monat'],
  ['60', '60 Tage'],
  ['90', '90 Tage'],
  ['365', 'Jahr'],
  ['all', 'Alles'],
];
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const number = new Intl.NumberFormat('de');
const playsText = (n) => `${number.format(n)} ${n === 1 ? 'Wiedergabe' : 'Wiedergaben'}`;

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

const SHORT = { artists: 5, albums: 6, tracks: 8, recent: 5 };
const hoursOf = (seconds) => number.format(Math.round(seconds / 3600));
const dayLabel = (date, options) => new Date(`${date}T12:00:00`).toLocaleDateString('de', options);

// Lückenlose Reihe von Tagen; lange Zeiträume werden zu Wochen zusammengefasst
function timeline(stats) {
  const byDate = new Map(stats.perDay.map((d) => [d.date, d]));
  const first = stats.days ? new Date(Date.now() - (stats.days - 1) * 86400000) : new Date(`${stats.since}T12:00:00`);
  const days = [];
  for (let day = new Date(first.getFullYear(), first.getMonth(), first.getDate(), 12); day <= new Date(); day.setDate(day.getDate() + 1)) {
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    days.push({ date, plays: byDate.get(date)?.plays || 0, seconds: byDate.get(date)?.seconds || 0 });
  }
  if (days.length <= 100) {
    return { unit: 'Tag', bars: days.map((d) => ({ ...d, label: dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'long' }) })) };
  }
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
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
  const { unit, bars } = useMemo(() => timeline(stats), [stats]);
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
              {[...bars].reverse().map((b) => (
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
            <strong>{shown.label}</strong> {span(shown.seconds)} · {number.format(shown.plays)} Wiedergaben
            {!active && <span> (Spitzenwert)</span>}
          </p>
          <div className="bars" onMouseLeave={() => setActive(null)} onPointerDown={scrub} onPointerMove={scrub}>
            <span className="bars-max mono">{span(max)}</span>
            {bars.map((b) => (
              <button
                key={b.date}
                className={b === shown ? 'on' : ''}
                onMouseEnter={() => setActive(b)}
                onFocus={() => setActive(b)}
                onBlur={() => setActive(null)}
                aria-label={`${b.label}: ${span(b.seconds)}, ${b.plays} Wiedergaben`}
              >
                <i style={{ height: `${(b.seconds / max) * 100}%` }} />
              </button>
            ))}
          </div>
          <p className="bars-axis mono">
            <span>{dayLabel(bars[0].date, { day: 'numeric', month: 'short' })}</span>
            <span>{dayLabel(bars[Math.floor(bars.length / 2)].date, { day: 'numeric', month: 'short' })}</span>
            <span>heute</span>
          </p>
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
  const minutes = new Map();
  for (const d of perDay) minutes.set(monday(d.date), (minutes.get(monday(d.date)) || 0) + d.seconds / 60);
  return Array.from({ length: count }, (_, i) => {
    const start = key(count - 1 - i);
    return { start, minutes: Math.round(minutes.get(start) || 0) };
  });
}

// Was nur Last.fm gezählt hat, kommt ohne Bild (bei Titeln gibt Last.fm gar keins). Erst in der eigenen
// Bibliothek nach dem Namen suchen, sonst in öffentlichen Katalogen (dieselbe Suche wie für Discord)
function useLibraryImages(kind, entries) {
  const [found, setFound] = useState({});
  useEffect(() => {
    let alive = true;
    const keep = (name, patch) => alive && setFound((known) => ({ ...known, [name]: patch }));
    const contains = (whole, part) => fold(whole).includes(fold(part));
    const publicCover = (entry, album) =>
      api(`/covers/find?${new URLSearchParams({ artist: entry.artist || '', album: album || '', title: kind === 'tracks' ? entry.name : '' })}`)
        .then((answer) => answer.url && keep(entry.name, { image: answer.url }))
        .catch(() => {});
    for (const entry of entries) {
      if (kind === 'artists' && !entry.id) {
        jf('Artists/AlbumArtists', { searchTerm: entry.name, limit: 3 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name));
            if (hit) keep(entry.name, { id: hit.Id, hasImage: Boolean(hit.ImageTags?.Primary) });
          })
          .catch(() => {});
      } else if (kind === 'tracks' && !entry.item && !entry.image) {
        jf('Items', { searchTerm: entry.name, includeItemTypes: 'Audio', recursive: true, limit: 8 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name) && contains((item.Artists || [item.AlbumArtist]).join(' '), entry.artist));
            if (hit?.AlbumPrimaryImageTag) keep(entry.name, { item: hit });
            else publicCover(entry);
          })
          .catch(() => publicCover(entry));
      } else if (kind === 'albums' && !entry.id && !entry.image) {
        jf('Items', { searchTerm: entry.name, includeItemTypes: 'MusicAlbum', recursive: true, limit: 5 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name) && contains(item.AlbumArtist || '', entry.artist));
            if (hit) keep(entry.name, { id: hit.Id, hasImage: Boolean(hit.ImageTags?.Primary) });
            else publicCover(entry, entry.name);
          })
          .catch(() => publicCover(entry, entry.name));
      }
    }
    return () => {
      alive = false;
    };
  }, [kind, entries]);
  return (entry) => (found[entry.name] ? { ...entry, ...found[entry.name] } : entry);
}

// Von wann bis wann, wie bei Spotify „26. Okt. – 1. Nov.“
function rangeLine(range, since) {
  const short = (date) => date.toLocaleDateString('de', { day: 'numeric', month: 'short' });
  if (range === 'all') return since ? `Seit ${dayLabel(since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Seit Beginn';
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

// Wer einen Titel gehört hat: die ersten zwei als Zeichen, ab drei mit „+n“
function Listeners({ people }) {
  const shown = people.slice(0, 2);
  return (
    <span className="stat-listeners" title={people.map((p) => p.name).join(', ')}>
      {shown.map((person) => (
        <Face key={person.id} person={person} />
      ))}
      {people.length > 2 && <span className="stat-avatar more">+{people.length - 2}</span>}
    </span>
  );
}

// Die Seite hinter einer Kachel, wie Spotifys Streamingstatistik: Zeitraum, ein Satz mit der Gesamtzahl, darunter
// die Rangliste mit großen Bildern. Pfeile zeigen, wie sich der Platz gegenüber dem Zeitraum davor verändert hat
// (nach Last.fm). kind: 'tracks' | 'artists' | 'albums' | 'friends'
function StatPage({ kind, range, period, data, fm, artists, tracks, albums, friends, lastfm, open, onSearch, onClose }) {
  const [before, setBefore] = useState(null);
  useEffect(() => {
    if (!lastfm || range === 'all' || kind === 'friends') return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${range}&before=1`)
      .then((answer) => alive && setBefore(answer))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [kind, range, lastfm]);
  const go = (action) => {
    onClose();
    setTimeout(action, 60);
  };
  const { friends: mine } = useFriends();
  // Die Freundesliste lädt sonst erst auf der Freunde-Seite
  useEffect(() => watchLists(), []);
  const totals = fm?.totals || {};
  const title = { tracks: 'Top-Songs', artists: 'Top-Künstler', albums: 'Top-Alben', friends: 'Top-Songs mit Freunden' }[kind];
  const count = {
    tracks: Math.max(data?.tracks || 0, totals.tracks || 0),
    artists: Math.max(totals.artists || 0, artists.length),
    albums: Math.max(totals.albums || 0, albums.length),
    friends: friends?.group?.tracks || 0,
  }[kind];
  const noun = { tracks: 'Songs', artists: 'Künstler', albums: 'Alben', friends: 'Songs' }[kind];
  // Platz im Zeitraum davor, nach Namen (Künstler) bzw. Name und Künstler
  const keyOf = (entry) => (kind === 'artists' ? fold(entry.name) : `${fold(entry.name)}|${fold(entry.artist || entry.artist?.name || '')}`);
  const previous = new Map();
  if (before) {
    const source = { tracks: before.tracks, artists: before.artists, albums: before.albums }[kind] || [];
    source.forEach((entry, i) => previous.set(kind === 'artists' ? fold(entry.name) : `${fold(entry.name)}|${fold(entry.artist)}`, i));
  }
  const rows = useMemo(() => (kind === 'friends' ? friends?.group?.top || [] : { tracks, artists, albums }[kind].slice(0, 10)), [kind, friends, tracks, artists, albums]);
  const withImage = useLibraryImages(kind, rows);
  return (
    <Dialog className="stat-page" label={title} onClose={onClose}>
      <header className="stat-page-head">
        <button className="icon-btn" onClick={onClose} aria-label="Zurück">
          <Icon name="back" size={24} />
        </button>
        <h1>{title}</h1>
        <span />
      </header>
      {kind === 'friends' && friends?.users?.length > 0 && (
        <ul className="stat-friends">
          {friends.users.map((user) => (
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
        {kind === 'friends' ? (
          <>
            {number.format(count)} Songs – und es werden immer mehr.
          </>
        ) : (
          <>
            Du hast {period} <em>{number.format(count)} {noun}</em> gehört.
          </>
        )}
      </h2>
      <hr />
      <ol className="stat-rank">
        {rows.map((raw, i) => {
          const entry = kind === 'friends' ? raw : withImage(raw);
          const was = previous.size ? previous.get(keyOf(entry)) : undefined;
          const move = was === undefined ? null : was > i ? 'up' : was < i ? 'down' : null;
          let picture;
          let action;
          if (kind === 'friends') {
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
              <button onClick={() => go(action)} title={kind === 'friends' ? undefined : sources(entry)}>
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
                    {playsText(entry.plays)}
                    {kind === 'artists' && entry.seconds ? ` · ${span(entry.seconds)}` : ''}
                  </span>
                </span>
                {kind === 'friends' && <Listeners people={entry.listeners || []} />}
              </button>
            </li>
          );
        })}
      </ol>
      {!rows.length && <p className="widget-note">In diesem Zeitraum gibt es dazu noch nichts.</p>}
    </Dialog>
  );
}

// Was beim Antippen der Minuten-Kachel aufgeht: der Vergleich mit den Wochen davor
function StatSheet({ kind, onClose }) {
  const [weeks, setWeeks] = useState(null);
  useEffect(() => {
    if (kind !== 'minutes') return undefined;
    let alive = true;
    api('/music/stats?range=90')
      .then((data) => alive && setWeeks(weeksOf(data.perDay, 8)))
      .catch(() => alive && setWeeks([]));
    return () => {
      alive = false;
    };
  }, [kind]);
  const go = (action) => {
    onClose();
    setTimeout(action, 60);
  };
  let title;
  let body;
  if (kind === 'minutes') {
    title = 'Gehörte Minuten';
    if (!weeks) body = <p className="widget-note">Wird berechnet …</p>;
    else if (!weeks.length) body = <p className="widget-note">Die Wochen ließen sich gerade nicht laden.</p>;
    else {
      const [now, before] = [weeks.at(-1), weeks.at(-2)];
      const change = before.minutes ? Math.round(((now.minutes - before.minutes) / before.minutes) * 100) : null;
      const max = Math.max(1, ...weeks.map((w) => w.minutes));
      body = (
        <>
          <p className="stat-sheet-lead">
            <strong>{number.format(now.minutes)}</strong> Minuten diese Woche
            {change !== null && (
              <span className={change >= 0 ? 'up' : 'down'}>
                {change >= 0 ? '+' : ''}
                {change} % zur Vorwoche
              </span>
            )}
          </p>
          <ol className="week-bars" aria-label="Minuten je Woche">
            {weeks.map((week, i) => (
              <li key={week.start} className={i === weeks.length - 1 ? 'now' : undefined} title={`Woche ab ${dayLabel(week.start, { day: 'numeric', month: 'long' })}: ${number.format(week.minutes)} Min.`}>
                <span className="week-value">{number.format(week.minutes)}</span>
                <i style={{ height: `${Math.max(2, (week.minutes / max) * 100)}%` }} />
                <small>{i === weeks.length - 1 ? 'Diese' : dayLabel(week.start, { day: 'numeric', month: 'numeric' })}</small>
              </li>
            ))}
          </ol>
          <p className="dim stat-sheet-note">Gezählt wird, was über deinen Server lief (Jellyfin), Montag bis Sonntag.</p>
        </>
      );
    }
  }
  return (
    <Dialog className="picker stat-sheet" label={title} onClose={onClose} closeOnBackdrop>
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

// Namen vergleichbar machen, damit derselbe Künstler aus beiden Quellen zusammenfällt
const fold = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9а-яё$]+/g, ' ')
    .replace(/[$]/g, 's')
    .replace(/^the /, '')
    .trim();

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
const sources = (entry) => (entry.server && entry.lastfm ? `Dieser Server ${entry.server} · Last.fm ${entry.lastfm}` : entry.lastfm ? 'bei Last.fm gezählt' : 'über diesen Server gezählt');

// ── „Dein Jahr“: Rückblick wie Spotify Wrapped, aber aus dem, was die Statistik schon kennt ──
// Der Server liefert nur feste Zeiträume, das Jahr sind darum die letzten 365 Tage (nicht das Kalenderjahr).
// Quellen: /music/stats?range=365 (Jellyfin) und, wenn verbunden, /lastfm/overview?days=365; je Eintrag die höhere Zahl.
const RECAP_RANGE = '365';

// Bild-Kennung für Cover und Farbe: Bibliotheks-ID mit Bild, sonst eine Bild-Adresse (Last.fm, Katalog)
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
  const artists = combine((data.topArtists || []).map((a) => ({ ...a })), (fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays })), (a) => fold(a.name));
  const albums = combine((data.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`);
  const server = (data.topTracks || []).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.[0] || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
  const lastfm = (fm?.tracks || []).map((t) => {
    const same = server.find((s) => fold(s.name) === fold(t.name) && fold(s.item.Artists?.join(' ') || s.artist).includes(fold(t.artist)));
    return { name: t.name, artist: same ? same.artist : t.artist, plays: t.plays };
  });
  const tracks = combine(server, lastfm, (t) => `${fold(t.name)}|${fold(t.artist)}`);

  // Genres stehen nur da, wo Jellyfin sie an den Titeln mitliefert; nach Wiedergaben gewichtet
  const genreCount = new Map();
  for (const { item, plays } of data.topTracks || []) for (const genre of item.Genres || []) genreCount.set(genre, (genreCount.get(genre) || 0) + plays);
  const genres = [...genreCount].sort((a, b) => b[1] - a[1]).slice(0, 3);

  // Aktivster Monat und Wochentag aus der Hörzeit je Tag
  const months = new Map();
  const weekdays = new Array(7).fill(0);
  for (const day of data.perDay || []) {
    months.set(day.date.slice(0, 7), (months.get(day.date.slice(0, 7)) || 0) + day.seconds);
    weekdays[(new Date(`${day.date}T12:00:00`).getDay() + 6) % 7] += day.seconds;
  }
  const bestMonth = [...months].sort((a, b) => b[1] - a[1])[0];
  const bestDay = weekdays.reduce((best, seconds, i) => (seconds > weekdays[best] ? i : best), 0);

  return {
    seconds: data.seconds,
    activeDays: data.activeDays,
    songs: Math.max(data.tracks || 0, fm?.totals?.tracks || 0),
    artistCount: fm?.totals?.artists || artists.length,
    // Der Server nennt höchstens 40 Künstler: dann ist die Zahl nur eine Untergrenze
    artistCountIsMin: !fm?.totals?.artists && artists.length >= 40,
    artists: artists.slice(0, 5),
    albums: albums.slice(0, 1),
    tracks: tracks.slice(0, 5),
    genres,
    month: months.size >= 2 && bestMonth ? { label: new Date(`${bestMonth[0]}-15T12:00:00`).toLocaleDateString('de', { month: 'long', year: 'numeric' }), seconds: bestMonth[1] } : null,
    weekday: data.activeDays >= 2 && weekdays[bestDay] > 0 ? { label: WEEKDAYS_LONG[bestDay], seconds: weekdays[bestDay] } : null,
    since: data.since,
  };
}

const hm = (seconds) => {
  const minutes = Math.round(seconds / 60); // erst auf ganze Minuten, dann aufteilen
  return { h: Math.floor(minutes / 60), m: minutes % 60 };
};

// Eine Karte; die Farbe kommt aus dem Cover ihres Top-Elements (tint.js), sonst bleibt es beim Akzent der App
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
  const [touch, setTouch] = useState(null);
  // Fehlende Bilder (Last.fm-Einträge) in der Bibliothek suchen, wie in der Rangliste
  const topArtists = useMemo(() => recap.artists.slice(0, 3), [recap]);
  const topAlbums = recap.albums;
  const topTracks = recap.tracks;
  const withArtist = useLibraryImages('artists', topArtists);
  const withAlbum = useLibraryImages('albums', topAlbums);
  const withTrack = useLibraryImages('tracks', topTracks);
  const artists = topArtists.map(withArtist);
  const album = topAlbums[0] && withAlbum(topAlbums[0]);
  const tracks = topTracks.map(withTrack);

  const cards = [];
  const time = hm(recap.seconds);
  const startsLater = Boolean(recap.since && recap.since > new Date(Date.now() - 364 * 86400000).toISOString().slice(0, 10));
  cards.push({
    key: 'intro',
    imageId: recapImage('artist', artists[0]),
    node: (
      <>
        <small>Dein Jahr</small>
        <h2 className="recap-hero">Dein Jahr in Musik</h2>
        {startsLater ? (
          <p>Aufgezeichnet seit {dayLabel(recap.since, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        ) : (
          <>
            <p>{rangeLine(RECAP_RANGE)}</p>
            <p className="recap-note">Die letzten 365 Tage, nicht das Kalenderjahr.</p>
          </>
        )}
      </>
    ),
  });
  if (recap.seconds >= 60) {
    cards.push({
      key: 'time',
      imageId: recapImage('artist', artists[0]),
      node: (
        <>
          <small>Hörzeit</small>
          <p className="recap-big">
            {time.h > 0 && (
              <>
                {number.format(time.h)}
                <span> {time.h === 1 ? 'Stunde' : 'Stunden'}</span>{' '}
              </>
            )}
            {(time.m > 0 || time.h === 0) && (
              <>
                {time.m}
                <span> Min.</span>
              </>
            )}
          </p>
          <p>
            Musik, an {number.format(recap.activeDays)} Tagen gehört
            {recap.activeDays > 0 && <>, im Schnitt {number.format(Math.round(recap.seconds / 60 / recap.activeDays))} Minuten pro Tag</>}.
          </p>
          <p className="recap-note">Gezählt, was über deinen Server lief.</p>
        </>
      ),
    });
  }
  if (artists[0]) {
    cards.push({
      key: 'artist',
      imageId: recapImage('artist', artists[0]),
      node: (
        <>
          <small>Top-Künstler</small>
          <div className="recap-pic round">
            <RecapPic kind="artist" entry={artists[0]} />
          </div>
          <h2 className="recap-title">{artists[0].name}</h2>
          <p>{number.format(artists[0].plays)} Wiedergaben{artists[0].seconds && (!artists[0].lastfm || artists[0].server >= artists[0].lastfm) ? ` · ${span(artists[0].seconds)}` : ''}</p>
          {artists.length > 1 && (
            <p className="recap-note">
              Danach: {artists.slice(1).map((a) => a.name).join(', ')}
            </p>
          )}
        </>
      ),
    });
  }
  if (tracks.length) {
    cards.push({
      key: 'tracks',
      imageId: recapImage('track', tracks[0]),
      node: (
        <>
          <small>Top-Songs</small>
          <ol className="recap-list">
            {tracks.map((track, i) => (
              <li key={`${track.artist}-${track.name}`}>
                <span className="recap-no">{i + 1}</span>
                <span className="recap-pic-s">
                  <RecapPic kind="track" entry={track} />
                </span>
                <span className="recap-li-text">
                  <strong>{track.name}</strong>
                  <small>{track.artist}</small>
                </span>
                <span className="recap-li-n">{number.format(track.plays)}×</span>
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
        <>
          <small>Top-Album</small>
          <div className="recap-pic">
            <RecapPic kind="album" entry={album} />
          </div>
          <h2 className="recap-title">{album.name}</h2>
          <p>{[album.artist, `${number.format(album.plays)} Wiedergaben`].filter(Boolean).join(' · ')}</p>
        </>
      ),
    });
  }
  if (recap.genres.length) {
    cards.push({
      key: 'genre',
      imageId: recapImage('track', tracks[0]),
      node: (
        <>
          <small>Top-Genre</small>
          <h2 className="recap-hero">{recap.genres[0][0]}</h2>
          {recap.genres.length > 1 && <p>Danach: {recap.genres.slice(1).map((g) => g[0]).join(', ')}</p>}
          <p className="recap-note">Nach Wiedergaben der meistgehörten Titel.</p>
        </>
      ),
    });
  }
  if (recap.songs > 0 || recap.artistCount > 0) {
    cards.push({
      key: 'counts',
      imageId: recapImage('album', album),
      node: (
        <>
          <small>Vielfalt</small>
          <div className="recap-pair">
            {recap.artistCount > 0 && (
              <p>
                <span className="recap-big">
                  {number.format(recap.artistCount)}
                  {recap.artistCountIsMin && '+'}
                </span>
                verschiedene Künstler
              </p>
            )}
            {recap.songs > 0 && (
              <p>
                <span className="recap-big">{number.format(recap.songs)}</span>
                verschiedene Songs
              </p>
            )}
          </div>
        </>
      ),
    });
  }
  if (recap.month || recap.weekday) {
    cards.push({
      key: 'rhythm',
      imageId: recapImage('artist', artists[1] || artists[0]),
      node: (
        <>
          <small>Dein Rhythmus</small>
          {recap.month && (
            <p>
              Aktivster Monat
              <span className="recap-big">{recap.month.label}</span>
              {span(recap.month.seconds)} Musik
            </p>
          )}
          {recap.weekday && (
            <p>
              Lieblingstag
              <span className="recap-big">{recap.weekday.label}</span>
              {span(recap.weekday.seconds)} Musik
            </p>
          )}
        </>
      ),
    });
  }
  cards.push({
    key: 'end',
    imageId: recapImage('artist', artists[0]),
    node: (
      <>
        <small>Dein Jahr in Kürze</small>
        <dl className="recap-sum">
          {recap.seconds >= 60 && (
            <div>
              <dt>Hörzeit</dt>
              <dd>{span(recap.seconds)}</dd>
            </div>
          )}
          {artists[0] && (
            <div>
              <dt>Top-Künstler</dt>
              <dd>{artists[0].name}</dd>
            </div>
          )}
          {tracks[0] && (
            <div>
              <dt>Top-Song</dt>
              <dd>{tracks[0].name}</dd>
            </div>
          )}
          {album && (
            <div>
              <dt>Top-Album</dt>
              <dd>{album.name}</dd>
            </div>
          )}
          {recap.genres[0] && (
            <div>
              <dt>Top-Genre</dt>
              <dd>{recap.genres[0][0]}</dd>
            </div>
          )}
          {recap.songs > 0 && (
            <div>
              <dt>Songs</dt>
              <dd>{number.format(recap.songs)}</dd>
            </div>
          )}
        </dl>
        <button className="primary" onClick={onClose}>
          Fertig
        </button>
      </>
    ),
  });

  const last = cards.length - 1;
  const step = (by) => setIndex((now) => Math.max(0, Math.min(last, now + by)));
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const card = cards[Math.min(index, last)];

  return (
    <Dialog className="recap" label="Dein Jahr" onClose={onClose}>
      <div
        className="recap-stage"
        onTouchStart={(e) => setTouch(e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touch !== null && Math.abs(e.changedTouches[0].clientX - touch) > 50) step(e.changedTouches[0].clientX < touch ? 1 : -1);
          setTouch(null);
        }}
      >
        <ol className="recap-progress" aria-hidden="true">
          {cards.map((c, i) => (
            <li key={c.key} className={i <= index ? 'on' : ''} />
          ))}
        </ol>
        <button className="icon-btn recap-close" onClick={onClose} aria-label="Schließen">
          <Icon name="back" size={24} />
        </button>
        <RecapCard key={card.key} imageId={card.imageId}>
          <div aria-live="polite">{card.node}</div>
        </RecapCard>
        <nav className="recap-nav" aria-label="Karten">
          <button className="secondary" onClick={() => step(-1)} disabled={index === 0}>
            Zurück
          </button>
          <span className="mono">
            {index + 1} / {cards.length}
          </span>
          <button className="primary" onClick={() => step(1)} disabled={index === last}>
            Weiter
          </button>
        </nav>
      </div>
    </Dialog>
  );
}

// Der Einstieg oben in der Statistik: holt die 365 Tage selbst (unabhängig vom gewählten Zeitraum) und erscheint
// nur, wenn es etwas zu zeigen gibt
function RecapEntry({ lastfm }) {
  const [data, setData] = useState(null);
  const [fm, setFm] = useState(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let alive = true;
    api(`/music/stats?range=${RECAP_RANGE}`)
      .then((answer) => alive && setData(answer))
      .catch(() => {});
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
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [lastfm]);
  const recap = useMemo(() => (data && (data.plays > 0 || fm?.artists?.length > 0) ? buildRecap(data, fm) : null), [data, fm]);
  if (!recap) return null;
  return (
    <>
      <button className="recap-entry" onClick={() => setShown(true)}>
        <small>Rückblick</small>
        <strong>Dein Jahr</strong>
        <span>Die letzten 365 Tage in großen Karten</span>
      </button>
      {shown && <RecapView recap={recap} onClose={() => setShown(false)} />}
    </>
  );
}

// Eine Statistik aus zwei Quellen: Jellyfin weiß, wann und wie lange über diesen Server gehört wurde,
// Last.fm kennt zusätzlich alles, was anderswo lief.
export default function Stats({ open, TrackList, onSearch }) {
  const [range, setRange] = useState('30');
  const [who, setWho] = useState('me');
  const [state, setState] = useState({ data: null, error: null });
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
    setState({ data: null, error: null });
    api(`/music/stats?range=${range}`)
      .then((data) => alive && setState({ data, error: null }))
      .catch((err) => alive && setState({ data: null, error: err.message }));
    return () => {
      alive = false;
    };
  }, [range]);

  useEffect(() => {
    setScrobbles(null);
    if (!useFm) return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${range}`)
      .then((data) => alive && setScrobbles(data))
      .catch((err) => alive && setScrobbles({ error: err.message }));
    return () => {
      alive = false;
    };
  }, [range, useFm]);

  const { data, error } = state;
  const fm = useFm && scrobbles && !scrobbles.error ? scrobbles : null;
  const [sheet, setSheet] = useState(null); // 'minutes' | 'tracks' | 'artists' | 'albums' | 'friends'
  // Für „Top-Songs mit Freunden“: alle Konten auf dem Server im selben Zeitraum
  const [friends, setFriends] = useState(null);
  useEffect(() => {
    let alive = true;
    setFriends(null);
    api(`/music/friends?range=${range}`)
      .then((answer) => alive && setFriends(answer))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [range]);
  const period = { 7: 'in den letzten 7 Tagen', 14: 'in den letzten 14 Tagen', 60: 'in den letzten 60 Tagen', 30: 'in den letzten 30 Tagen', 90: 'in den letzten 90 Tagen', 365: 'im letzten Jahr', all: data?.since ? `seit ${dayLabel(data.since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'insgesamt' }[range];

  const artists = useMemo(() => combine((data?.topArtists || []).map((a) => ({ ...a })), (fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays })), (a) => fold(a.name)).slice(0, 10), [data, fm]);
  const albums = useMemo(
    () => combine((data?.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`).slice(0, 12),
    [data, fm]
  );
  // Titel: was auf dem Server liegt, bleibt abspielbar; nur bei Last.fm Gezähltes steht darunter
  const tracks = useMemo(() => {
    const server = (data?.topTracks || []).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.[0] || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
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
  const maxArtist = Math.max(1, ...artists.map((a) => a.plays));

  const [leaving, setLeaving] = useState(false);
  const disconnect = async () => {
    setLeaving(false);
    await api('/lastfm/disconnect', { method: 'POST' });
    reloadLastfm();
  };

  return (
    <div className="stats">
      <div className="stats-head">
        <div className="tabs" role="group" aria-label="Statistik von">
          <button aria-pressed={who === 'me'} onClick={() => setWho('me')}>
            Ich
          </button>
          <button aria-pressed={who === 'friends'} onClick={() => setWho('friends')}>
            Freunde
          </button>
        </div>
        {lastfmStatus?.connected && who === 'me' && (
          <div className="tabs" role="group" aria-label="Quellen">
            <button aria-pressed={withLastfm} onClick={() => setWithLastfm(!withLastfm)} title={withLastfm ? 'Last.fm zählt mit. Antippen: nur dieser Server' : 'Nur dieser Server. Antippen: Last.fm dazunehmen'}>
              {withLastfm ? 'Last.fm an' : 'Last.fm aus'}
            </button>
          </div>
        )}
        <div className="tabs" role="group" aria-label="Zeitraum" ref={rangeBar}>
          {RANGES.map(([id, label]) => (
            <button key={id} aria-pressed={range === id} onClick={() => setRange(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {who === 'friends' && <Friends range={range} period={period} open={open} />}
      <div hidden={who !== 'me'}>
      <RecapEntry lastfm={useFm} />
      {error && <p className="widget-note">{error}</p>}
      {!data && !error && <p className="widget-note">Statistik wird berechnet …</p>}
      {data && data.plays === 0 && !fm?.artists.length && <p className="widget-note">In diesem Zeitraum wurde keine gehörte Musik aufgezeichnet.</p>}
      {data && (data.plays > 0 || fm?.artists.length > 0) && (
        <>
          <p className="stat-lead">
            <em>{hoursOf(data.seconds)} Stunden</em> Musik {period}.
          </p>
          <p className="stat-sub">
            {number.format(data.plays)} Wiedergaben · {number.format(data.tracks)} verschiedene Titel · an {number.format(data.activeDays)} Tagen
            {fm ? ' · Hörzeit nur über diesen Server, Ranglisten mit Last.fm' : ''}
          </p>
          {scrobbles?.error && <p className="widget-note">Last.fm: {scrobbles.error}</p>}

          {/* Kacheln wie Spotifys Streamingstatistik: Minuten, Top-Künstler, Top-Song, Top-Album. Antippen zeigt
              die Top 5, bei den Minuten den Vergleich mit den Wochen davor */}
          {sheet === 'minutes' && <StatSheet kind={sheet} onClose={() => setSheet(null)} />}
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
              friends={friends}
              lastfm={useFm}
              open={open}
              onSearch={onSearch}
              onClose={() => setSheet(null)}
            />
          )}
          <div className="stat-tiles">
            <button className="stat-tile" onClick={() => setSheet('minutes')}>
              <small>Gehörte Minuten</small>
              <strong className="stat-big">{number.format(Math.round(data.seconds / 60))}</strong>
              <span>{period[0].toUpperCase() + period.slice(1)}, an {number.format(data.activeDays)} Tagen</span>
            </button>
            {tracks[0] && (
              <button className="stat-tile" onClick={() => setSheet('tracks')}>
                <small>Top-Song</small>
                <strong title={tracks[0].name}>{tracks[0].name}</strong>
                {tracks[0].item?.AlbumId && <Cover id={tracks[0].item.AlbumPrimaryImageTag ? tracks[0].item.AlbumId : null} size={360} />}
                <span>
                  {tracks[0].artist} · {playsText(tracks[0].plays)}
                </span>
              </button>
            )}
            {artists[0] && (
              <button className="stat-tile" onClick={() => setSheet('artists')}>
                <small>Top-Künstler</small>
                <strong>{artists[0].name}</strong>
                {artists[0].id && <Cover id={artists[0].hasImage ? artists[0].id : null} size={360} className="round" />}
                <span>{playsText(artists[0].plays)}</span>
              </button>
            )}
            {albums[0] && (
              <button className="stat-tile" onClick={() => setSheet('albums')}>
                <small>Top-Album</small>
                <strong>{albums[0].name}</strong>
                {albums[0].id ? <Cover id={albums[0].hasImage ? albums[0].id : null} size={360} /> : <Art src={albums[0].image} />}
                <span>
                  {albums[0].artist} · {playsText(albums[0].plays)}
                </span>
              </button>
            )}
            {friends?.group?.top?.length > 0 && friends.users.length > 1 && (
              <button className="stat-tile" onClick={() => setSheet('friends')}>
                <small>Top-Songs mit Freunden</small>
                <strong>{friends.group.top[0].name}</strong>
                <Cover id={friends.group.top[0].hasImage ? friends.group.top[0].albumId : null} size={360} />
                <span>
                  {friends.group.top[0].artist} · {playsText(friends.group.top[0].plays)}
                </span>
              </button>
            )}
          </div>

          {data.plays > 0 && <TimeChart stats={data} />}
          {data.plays > 0 && <Heatmap stats={data} />}

          {artists.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Meistgehörte Künstler</h2>
                {artists.length > SHORT.artists && (
                  <button className="ghost" onClick={() => setSheet('artists')}>
                    Alle anzeigen
                  </button>
                )}
              </header>
              <ol className="rank">
                {artists.slice(0, SHORT.artists).map((artist, i) => (
                  <li key={artist.id || artist.name}>
                    <button onClick={() => (artist.id ? open({ type: 'artist', id: artist.id, name: artist.name }) : onSearch(artist.name))} title={sources(artist)}>
                      <span className="mono rank-no">{i + 1}</span>
                      <Cover id={artist.hasImage ? artist.id : null} size={96} className="round" />
                      <span className="rank-name">
                        <strong>{artist.name}</strong>
                        <span className="rank-bar">
                          <i style={{ transform: `scaleX(${artist.plays / maxArtist})` }} />
                        </span>
                      </span>
                      <span className="rank-value">
                        {playsText(artist.plays)}
                        <small>{artist.seconds ? span(artist.seconds) : 'nur Last.fm'}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {albums.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Meistgehörte Alben</h2>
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
                      {album.artist} · {playsText(album.plays)}
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {tracks.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Meistgehörte Titel</h2>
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

      {lastfmStatus && (
        <footer className="stats-sources">
          {lastfmStatus.connected ? (
            <p>
              {withLastfm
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
