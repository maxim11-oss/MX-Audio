import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { yearRing } from './recapDays.js';
import { YearPoster } from './YearPoster.jsx';
import { Cover } from '../../Cover.jsx';
import Dialog from '../../Dialog.jsx';
import { Icon } from '../../icons.jsx';
import { playsText, span } from '../../format.js';
import Art from '../../Art.jsx';
import { number, NONE, WEEKDAYS, dayLabel } from './common.js';
import { useLibraryImages } from './useLibraryImages.js';
import { recapImage, buildRecap } from './statsMath.js';

function RecapPic({ kind, entry }) {
  if (kind === 'artist') return entry.id ? <Cover id={recapImage(kind, entry)} size={480} className="round" /> : <Art src={entry.image} round />;
  if (kind === 'album') return entry.id ? <Cover id={recapImage(kind, entry)} size={480} /> : <Art src={entry.image} />;
  return entry.item?.AlbumId ? <Cover id={recapImage(kind, entry)} size={480} /> : <Art src={entry.image} />;
}

// ── „Dein Jahr“ als Geschichte wie Spotify Wrapped ──
// Die Karten laufen von selbst weiter
// (Balken oben); Tippen rechts: weiter, links: zurück, Gedrückthalten: anhalten. Pfeiltasten und Leertaste am PC.
const CARD_MS = 6500;

// In jeder Rangliste bekommt Platz eins das große Cover. Es gibt keine zweite Seite mit denselben Namen.
function Ranking({ entries, kind }) {
  const artist = kind === 'artist';
  const first = entries[0];
  return (
    <div className="recap-ranking">
      <p className="recap-kicker">{artist ? 'Dein Top-Künstler' : 'Dein Top-Song'}</p>
      <div className={`recap-pic${artist ? ' round' : ''}`}>
        <RecapPic kind={kind} entry={first} />
        <b aria-label="Platz 1">01</b>
      </div>
      <h2 className="recap-name" data-long={first.name.length > 24}>{first.name}</h2>
      <p className="recap-line">{!artist && first.artist && <>{first.artist} · </>}{playsText(first.plays)}</p>
      {entries.length > 1 && (
        <ol className="recap-top" start={2}>
          {entries.slice(1).map((entry, i) => (
            <li key={i} style={{ '--rank': i }}>
              <span className="recap-no">0{i + 2}</span>
              <span className={`recap-thumb${artist ? ' round' : ''}`}><RecapPic kind={kind} entry={entry} /></span>
              <span className="recap-top-text" title={[entry.name, entry.artist].filter(Boolean).join(' · ')}>
                <strong>{entry.name}</strong>
                {!artist && <small>{entry.artist}</small>}
              </span>
              <span className="recap-count">{number.format(entry.plays)}×</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const ListeningRing = memo(function ListeningRing({ daily }) {
  const lines = yearRing(daily);
  return (
    <svg className="recap-ring" viewBox="-200 -200 400 400" aria-hidden="true">
      {[false, true].map((active) => (
        <path key={String(active)} opacity={active ? 1 : .22} d={lines.filter((line) => line.active === active)
          .map(({ x1, y1, x2, y2 }) => `M${x1} ${y1}L${x2} ${y2}`).join('')} />
      ))}
    </svg>
  );
});

function Grooves() {
  return (
    <svg className="recap-grooves" viewBox="-200 -200 400 400" aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => (
        <ellipse key={i} rx="185" ry="78" transform={`rotate(${i * 6.43})`} />
      ))}
    </svg>
  );
}

function RecapView({ recap, onClose }) {
  const [index, setIndex] = useState(0);
  const [manual] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [paused, setPaused] = useState(manual);
  const [holding, setHolding] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const stopped = paused || holding || hidden;
  const press = useRef(null);
  const clock = useRef({ index: 0, left: CARD_MS });
  useEffect(() => {
    const change = () => {
      setHidden(document.hidden);
      if (document.hidden) {
        press.current = null;
        setHolding(false);
      }
    };
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  const withArtist = useLibraryImages('artists', recap.artists);
  const withAlbum = useLibraryImages('albums', recap.albums);
  const withTrack = useLibraryImages('tracks', recap.tracks);
  const artists = recap.artists.map(withArtist);
  const album = recap.albums[0] && withAlbum(recap.albums[0]);
  const tracks = recap.tracks.map(withTrack);
  const minutes = Math.round(recap.seconds / 60);
  const { streak, weekday, month } = recap;
  const { period, best, activeDays } = recap;
  const date = { day: 'numeric', month: 'short', year: 'numeric' };
  const cards = [{
    key: 'intro',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">Deine letzten</p>
        <h2 className="recap-giant">365</h2>
        <p className="recap-name">Tage in Musik</p>
        <p className="recap-small">{period}</p>
      </div>
    ),
  }];
  if (minutes > 0) cards.push({
    key: 'minutes',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">{recap.estimated ? 'Geschätzte Hörzeit' : 'Deine Hörzeit'}</p>
        <div className="recap-dial">
          {best && <ListeningRing daily={recap.daily} />}
          <h2 className="recap-giant" style={{ '--digits': number.format(minutes).length }}>{number.format(minutes)}</h2>
          <p className="recap-name">{minutes === 1 ? 'Minute' : 'Minuten'}</p>
        </div>
        {best ? (
          <div className="recap-peak">
            <p className="recap-line">{activeDays > 1 ? 'Dein Rekordtag' : 'Dein Hörtag'} · {dayLabel(best.date, date)}</p>
            <p className="recap-small">{best.seconds < 30 ? 'Unter einer Minute' : span(best.seconds)} gehört</p>
            <p className="recap-legend">Ein Strich pro Tag auf Jellyfin. Je länger, desto mehr Musik.</p>
          </div>
        ) : recap.songs > 1 && <p className="recap-small">{number.format(recap.songs)} verschiedene Songs</p>}
      </div>
    ),
  });
  if (tracks.length) cards.push({ key: 'track', node: <Ranking entries={tracks} kind="track" /> });
  if (streak) cards.push({
    key: 'streak',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">Deine längste Hörserie</p>
        <h2 className="recap-giant">{streak.length}</h2>
        <p className="recap-name">Tage in Folge</p>
        <p className="recap-small">{dayLabel(streak.start, date)} – {dayLabel(streak.end, date)}</p>
      </div>
    ),
  });
  if (artists.length) cards.push({ key: 'artist', node: <Ranking entries={artists} kind="artist" /> });
  if (weekday) cards.push({
    key: 'rhythm',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">Dein stärkster Wochentag</p>
        <h2 className="recap-name">{weekday.label}</h2>
        <div className="recap-week" role="img" aria-label={WEEKDAYS.map((day, i) => day + ' ' + span(recap.weekdays[i])).join(', ')}>
          {WEEKDAYS.map((day, i) => (
            <span key={day} className={i === weekday.index ? 'peak' : ''}>
              <i style={{ height: `${85 * recap.weekdays[i] / weekday.seconds}%` }} />{day}
            </span>
          ))}
        </div>
        <p className="recap-line">{weekday.label}s hast du insgesamt {span(weekday.seconds)} Musik gehört.</p>
        {month && <p className="recap-small">Am meisten lief im {month.label}.</p>}
      </div>
    ),
  });
  if (album) cards.push({
    key: 'album',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">Dein Top-Album</p>
        <div className="recap-pic"><RecapPic kind="album" entry={album} /></div>
        <h2 className="recap-name">{album.name}</h2>
        <p className="recap-line">{album.artist}</p>
        <p className="recap-small">{playsText(album.plays)}</p>
      </div>
    ),
  });
  cards.push({
    key: 'summary',
    node: (
      <div className="recap-summary">
        <h2 className="recap-name">Dein Jahr in Musik</h2>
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
              <h3>{recap.estimated ? 'Minuten (geschätzt)' : 'Minuten'}</h3>
              <p className="recap-summary-big">{number.format(minutes)}</p>
            </div>
          )}
          {recap.genres[0] ? (
            <div>
              <h3>Top-Genre</h3>
              <p className="recap-summary-big">{recap.genres[0][0]}</p>
            </div>
          ) : recap.songs > 0 && (
            <div>
              <h3>Verschiedene Songs</h3>
              <p className="recap-summary-big">{number.format(recap.songs)}</p>
            </div>
          )}
        </div>
        <YearPoster recap={recap} />
      </div>
    ),
  });

  const last = cards.length - 1;
  const step = (by) => {
    if (index + by > last) return;
    setIndex(Math.max(0, index + by));
  };
  // Von selbst weiter, außer auf der letzten Karte oder solange gedrückt gehalten wird
  useEffect(() => {
    if (clock.current.index !== index) clock.current = { index, left: CARD_MS };
    if (stopped || index === last) return undefined;
    const start = performance.now();
    const timer = setTimeout(() => setIndex((now) => Math.min(last, now + 1)), clock.current.left);
    return () => {
      clearTimeout(timer);
      clock.current.left = Math.max(0, clock.current.left - (performance.now() - start));
    };
  }, [index, stopped, last]);
  useEffect(() => {
    const onKey = (e) => {
      if (document.querySelector('.recap-poster[open]') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Home') setIndex(0);
      else if (e.key === 'End') setIndex(last);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === ' ' && e.target?.tagName !== 'BUTTON') {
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
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { at: Date.now(), x: e.clientX, y: e.clientY };
    setHolding(true);
  };
  const up = (e) => {
    if (!e.isPrimary) return;
    const start = press.current;
    press.current = null;
    setHolding(false);
    if (!start) return;
    const dx = e.clientX - start.x;
    if (Math.abs(e.clientY - start.y) > Math.max(8, Math.abs(dx))) return;
    if (Math.abs(dx) > 50) return step(dx < 0 ? 1 : -1);
    if (Date.now() - start.at > 250) return;
    const box = e.currentTarget.getBoundingClientRect();
    step(e.clientX - box.left < box.width * 0.3 ? -1 : 1);
  };

  return (
    <Dialog className="recap" label="Dein Jahr" onClose={onClose} focusSelf>
      <div className="recap-stage" data-slide={card.key} data-paused={stopped}>
        <ol className="recap-progress" aria-hidden="true">
          {cards.map((c, i) => (
            <li key={c.key} className={i < index ? 'done' : i === index ? 'now' : ''}>
              <i style={i === index ? { animationDuration: `${CARD_MS}ms`, animationPlayState: stopped ? 'paused' : 'running' } : undefined} />
            </li>
          ))}
        </ol>
        <div className="recap-controls">
          <span>MX AUDIO <b> / 365</b></span>
          {index !== last && (
            <button className="icon-btn" onClick={() => setPaused(!paused)} aria-label={paused ? 'Fortsetzen' : 'Pausieren'}>
              <Icon name={paused ? 'play' : 'pause'} size={18} />
            </button>
          )}
          <button className="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="close" size={22} /></button>
        </div>
        <div className="recap-tap" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { press.current = null; setHolding(false); }}>
          <section className="recap-card" key={card.key}>
            {card.key !== 'minutes' && <Grooves />}
            <div className="recap-content" aria-live="polite">{card.node}</div>
          </section>
        </div>
        <div className="recap-nav">
          <button className="icon-btn" disabled={!index} aria-label="Zurück" onClick={() => step(-1)}><Icon name="back" size={22} /></button>
          <span aria-live="polite">{index + 1} / {cards.length}</span>
          {index === last
            ? <button className="recap-replay" onClick={() => { setPaused(manual); setIndex(0); }}>Nochmal</button>
            : <button className="icon-btn" aria-label="Weiter" onClick={() => step(1)}><Icon name="back" size={22} /></button>}
        </div>
      </div>
    </Dialog>
  );
}

// Die Jahresansicht hat bereits beide Datenquellen geladen.
export function RecapEntry({ data, fm }) {
  const [shown, setShown] = useState(null);
  const recap = useMemo(() => (data && (data.plays > 0 || fm?.artists?.length > 0) ? buildRecap(data, fm) : null), [data, fm]);
  // Stabile Liste: Ein neues Feld je Zeichnen ließ useLibraryImages bei jedem Durchgang neu suchen
  const topArtist = useMemo(() => (recap ? recap.artists.slice(0, 1) : NONE), [recap]);
  const top = useLibraryImages('artists', topArtist);
  if (!recap) return null;
  const face = recap.artists[0] && top(recap.artists[0]);
  return (
    <>
      <button className="recap-entry recap-year" onClick={() => setShown(recap)}>
        {face && (
          <span className="recap-entry-pic">
            <RecapPic kind="artist" entry={face} />
          </span>
        )}
        <span className="recap-entry-text">
          <strong>Dein Jahr in Musik</strong>
          <small>365 Tage · Rückblick starten</small>
        </span>
        <Icon name="play" size={24} />
      </button>
      {shown && <RecapView recap={shown} onClose={() => setShown(null)} />}
    </>
  );
}
