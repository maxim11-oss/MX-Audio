import { useEffect, useMemo, useState } from 'react';
import { api, jf } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { ago, span } from '../format.js';
import Friends from './Friends.jsx';
import { Art, LastfmConnect, useLastfm } from './Lastfm.jsx';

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
                style={{ '--level': seconds ? 0.12 + 0.88 * Math.sqrt(seconds / max) : 0 }}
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

// Was beim Antippen einer Kachel aufgeht: die Top 5 oder bei den Minuten der Vergleich mit den Wochen davor
function StatSheet({ kind, period, artists, tracks, albums, open, onSearch, onClose }) {
  const [weeks, setWeeks] = useState(null);
  // Künstler, die nur Last.fm gezählt hat, haben kein Bild: in der Bibliothek nach dem Namen suchen
  const [found, setFound] = useState({});
  useEffect(() => {
    if (kind !== 'artists') return undefined;
    let alive = true;
    for (const artist of artists.slice(0, 5).filter((a) => !a.id)) {
      jf('Artists/AlbumArtists', { searchTerm: artist.name, limit: 3 })
        .then((data) => {
          const hit = data.Items.find((item) => fold(item.Name) === fold(artist.name));
          if (alive && hit) setFound((known) => ({ ...known, [artist.name]: { id: hit.Id, hasImage: Boolean(hit.ImageTags?.Primary) } }));
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [kind, artists]);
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
  } else {
    const lists = { artists, tracks, albums };
    title = { artists: 'Top-Künstler', tracks: 'Top-Songs', albums: 'Top-Alben' }[kind];
    const top = lists[kind].slice(0, 5).map((entry) => (kind === 'artists' && !entry.id && found[entry.name] ? { ...entry, ...found[entry.name] } : entry));
    body = (
      <ol className="stat-top">
        {top.map((entry, i) => {
          const picture =
            kind === 'artists' ? (
              entry.id ? <Cover id={entry.hasImage ? entry.id : null} size={120} className="round" /> : <Art src={entry.image} round />
            ) : kind === 'albums' ? (
              entry.id ? <Cover id={entry.hasImage ? entry.id : null} size={120} /> : <Art src={entry.image} />
            ) : entry.item?.AlbumId ? (
              <Cover id={entry.item.AlbumPrimaryImageTag ? entry.item.AlbumId : null} size={120} />
            ) : (
              <Art src={entry.image} />
            );
          const action =
            kind === 'artists'
              ? () => (entry.id ? open({ type: 'artist', id: entry.id, name: entry.name }) : onSearch(entry.name))
              : kind === 'albums'
                ? () => (entry.id ? open({ type: 'album', id: entry.id }) : onSearch(entry.name))
                : () => (entry.item?.AlbumId ? open({ type: 'album', id: entry.item.AlbumId }) : onSearch(entry.name));
          return (
            <li key={`${entry.artist || ''}-${entry.name}`}>
              <button onClick={() => go(action)} title={sources(entry)}>
                <span className="stat-top-no">{i + 1}</span>
                {picture}
                <span className="stat-top-name">
                  <strong>{entry.name}</strong>
                  {entry.artist && <small>{entry.artist}</small>}
                </span>
                <span className="stat-top-plays">{number.format(entry.plays)}×</span>
              </button>
            </li>
          );
        })}
      </ol>
    );
  }
  return (
    <Dialog className="picker stat-sheet" label={title} onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        <h2>{title}</h2>
        {kind !== 'minutes' && <p className="dim">{period[0].toUpperCase() + period.slice(1)}</p>}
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

// Eine Statistik aus zwei Quellen: Jellyfin weiß, wann und wie lange über diesen Server gehört wurde,
// Last.fm kennt zusätzlich alles, was anderswo lief.
export default function Stats({ open, TrackList, onSearch }) {
  const [range, setRange] = useState('30');
  const [who, setWho] = useState('me');
  const [state, setState] = useState({ data: null, error: null });
  const { status: lastfmStatus, reload: reloadLastfm } = useLastfm();
  const [scrobbles, setScrobbles] = useState(null);
  const [connecting, setConnecting] = useState(false);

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
    if (!lastfmStatus?.connected) return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${range}`)
      .then((data) => alive && setScrobbles(data))
      .catch((err) => alive && setScrobbles({ error: err.message }));
    return () => {
      alive = false;
    };
  }, [range, lastfmStatus?.connected]);

  const { data, error } = state;
  const fm = scrobbles && !scrobbles.error ? scrobbles : null;
  const [sheet, setSheet] = useState(null); // 'minutes' | 'tracks' | 'artists' | 'albums'
  const period = { 7: 'in den letzten 7 Tagen', 14: 'in den letzten 14 Tagen', 60: 'in den letzten 60 Tagen', 30: 'in den letzten 30 Tagen', 90: 'in den letzten 90 Tagen', 365: 'im letzten Jahr', all: data?.since ? `seit ${dayLabel(data.since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'insgesamt' }[range];

  const artists = useMemo(() => combine((data?.topArtists || []).map((a) => ({ ...a })), (fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays })), (a) => fold(a.name)).slice(0, 10), [data, fm]);
  const albums = useMemo(
    () => combine((data?.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`).slice(0, 12),
    [data, fm]
  );
  // Titel: was auf dem Server liegt, bleibt abspielbar; nur bei Last.fm Gezähltes steht darunter
  const tracks = useMemo(() => {
    const server = (data?.topTracks || []).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.[0] || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
    return combine(server, (fm?.tracks || []).map((t) => ({ name: t.name, artist: t.artist, plays: t.plays })), (t) => `${fold(t.name)}|${fold(t.artist)}`).slice(0, 12);
  }, [data, fm]);
  const playable = tracks.filter((t) => t.item);
  const elsewhere = tracks.filter((t) => !t.item);
  const plays = useMemo(() => Object.fromEntries(playable.map((t) => [t.item.Id, t.plays])), [playable]);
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
        <div className="tabs" role="group" aria-label="Zeitraum">
          {RANGES.map(([id, label]) => (
            <button key={id} aria-pressed={range === id} onClick={() => setRange(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {who === 'friends' && <Friends range={range} period={period} open={open} />}
      <div hidden={who !== 'me'}>
      {error && <p className="widget-note">{error}</p>}
      {!data && !error && <p className="widget-note">Statistik wird berechnet …</p>}
      {data && data.plays === 0 && !fm?.artists.length && <p className="widget-note">In diesem Zeitraum wurde keine gehörte Musik aufgezeichnet.</p>}
      {data && (data.plays > 0 || fm?.artists.length > 0) && (
        <>
          <p className="stat-lead">
            <em>{hoursOf(data.seconds)} Stunden</em> Musik {period}.
          </p>
          <p className="stat-sub">
            {number.format(data.plays)} Wiedergaben über diesen Server · {number.format(data.tracks)} verschiedene Titel · an {number.format(data.activeDays)} Tagen gehört
            {fm && ` · ${number.format(fm.scrobbles)} Scrobbles bei Last.fm insgesamt`}
          </p>
          {scrobbles?.error && <p className="widget-note">Last.fm: {scrobbles.error}</p>}

          {/* Kacheln wie Spotifys Streamingstatistik: Minuten, Top-Künstler, Top-Song, Top-Album. Antippen zeigt
              die Top 5, bei den Minuten den Vergleich mit den Wochen davor */}
          {sheet && <StatSheet kind={sheet} period={period} artists={artists} tracks={tracks} albums={albums} open={open} onSearch={onSearch} onClose={() => setSheet(null)} />}
          <div className="stat-tiles">
            <button className="stat-tile" onClick={() => setSheet('minutes')}>
              <small>Gehörte Minuten</small>
              <strong className="stat-big">{number.format(Math.round(data.seconds / 60))}</strong>
              <span>{period[0].toUpperCase() + period.slice(1)}, an {number.format(data.activeDays)} Tagen</span>
            </button>
            {tracks[0] && (
              <button className="stat-tile" onClick={() => setSheet('tracks')}>
                <small>Top-Song</small>
                <strong>{tracks[0].name}</strong>
                {tracks[0].item?.AlbumId && <Cover id={tracks[0].item.AlbumPrimaryImageTag ? tracks[0].item.AlbumId : null} size={360} />}
                <span>
                  {tracks[0].artist} · {number.format(tracks[0].plays)}×
                </span>
              </button>
            )}
            {artists[0] && (
              <button className="stat-tile" onClick={() => setSheet('artists')}>
                <small>Top-Künstler</small>
                <strong>{artists[0].name}</strong>
                {artists[0].id && <Cover id={artists[0].hasImage ? artists[0].id : null} size={360} className="round" />}
                <span>{number.format(artists[0].plays)} Wiedergaben</span>
              </button>
            )}
            {albums[0] && (
              <button className="stat-tile" onClick={() => setSheet('albums')}>
                <small>Top-Album</small>
                <strong>{albums[0].name}</strong>
                {albums[0].id ? <Cover id={albums[0].hasImage ? albums[0].id : null} size={360} /> : <Art src={albums[0].image} />}
                <span>
                  {albums[0].artist} · {number.format(albums[0].plays)}×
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
              </header>
              <ol className="rank">
                {artists.map((artist, i) => (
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
                        {number.format(artist.plays)} Wiedergaben
                        <small>{artist.seconds ? span(artist.seconds) : 'bei Last.fm'}</small>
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
              </header>
              <div className="grid stat-albums">
                {albums.map((album) => (
                  <button key={album.id || `${album.artist}-${album.name}`} className="card" onClick={() => (album.id ? open({ type: 'album', id: album.id }) : onSearch(album.name))} title={sources(album)}>
                    {album.id ? <Cover id={album.hasImage ? album.id : null} size={360} /> : <Art src={album.image} />}
                    <strong>{album.name}</strong>
                    <small>
                      {album.artist} · {number.format(album.plays)}×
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
              </header>
              {playable.length > 0 && <TrackList items={playable.map((t) => t.item)} showAlbum showPlays plays={plays} />}
              {elsewhere.length > 0 && (
                <ol className="plain-tracks">
                  {elsewhere.map((track) => (
                    <li key={`${track.artist}-${track.name}`}>
                      <button onClick={() => onSearch(track.name)} title="Bei Last.fm gezählt. In der Bibliothek suchen">
                        <span className="mono rank-no" />
                        <span className="track-title">
                          <strong>{track.name}</strong>
                          <small>{track.artist}</small>
                        </span>
                        <span className="mono">{number.format(track.plays)}×</span>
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
                {fm.recent.map((track, i) => (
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
              Quellen: dieser Server (Jellyfin) und Last.fm als {lastfmStatus.username}. Je Eintrag gilt die höhere der beiden Zahlen.{' '}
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
