import CardShare from '../../wrapped/CardShare.jsx';
import { drawYearSlide } from '../../statCards.js';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useStorySwipe } from '../../wrapped/useStorySwipe.js';
import { landscape, paintLandscape } from '../../wrapped/landscape.js';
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
function Ranking({ entries, kind, guest }) {
  const artist = kind === 'artist';
  const first = entries[0];
  return (
    <div className="recap-ranking">
      <p className="recap-kicker">{artist ? (guest ? 'Top-Künstler' : 'Dein Top-Künstler') : guest ? 'Top-Titel' : 'Dein Top-Titel'}</p>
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

function YearLandscape({ intro, stopped, reduced }) {
  const ref = useRef(null);
  const layers = useRef(null);
  const elapsed = useRef(0);
  useEffect(() => {
    elapsed.current = 0;
  }, [intro]);
  useEffect(() => {
    layers.current ??= landscape('year');
    const ctx = ref.current.getContext('2d');
    let frame;
    let previous = performance.now();
    const paint = (now) => {
      if (!stopped) elapsed.current += Math.min(100, now - previous);
      previous = now;
      const t = reduced || !intro ? 60 : elapsed.current / 1000;
      paintLandscape(ctx, layers.current, t, intro ? '365' : '');
      if (!stopped && t < 6) frame = requestAnimationFrame(paint);
    };
    paint(previous);
    return () => cancelAnimationFrame(frame);
  }, [intro, stopped, reduced]);
  return <div className="recap-landscape" aria-hidden="true"><canvas ref={ref} width="900" height="1600" /></div>;
}

function Minutes({ value, stopped, reduced }) {
  const ref = useRef(null);
  const elapsed = useRef(stopped ? 1450 : 0);
  useEffect(() => {
    if (reduced || stopped) return undefined;
    let frame;
    let previous = performance.now();
    const count = (now) => {
      elapsed.current += Math.min(100, now - previous);
      previous = now;
      const progress = Math.min(1, elapsed.current / 1450);
      ref.current.textContent = number.format(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(count);
    };
    count(previous);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced, stopped]);
  return <h2 className="recap-giant" aria-label={number.format(value)} style={{ '--digits': number.format(value).length }}>
    <span ref={ref} aria-hidden="true">{number.format(value)}</span>
  </h2>;
}

function YearCard({ stopped, children }) {
  // Beim manuellen Blättern in Pause die neue Karte sofort vollständig zeigen.
  const [still] = useState(stopped);
  return (
    <section className="recap-card" data-still={still}>
      <div className="recap-content" aria-live="polite">{children}</div>
    </section>
  );
}

// Genitiv eines Vornamens: „Maxims“, bei s, x, z am Ende „Max'“
const genitive = (name) => (/[sxzß]$/i.test(name) ? `${name}'` : `${name}s`);

// owner: Name des Freundes, wenn es sein im Chat geschickter Rückblick ist (Gast). Dann stehen die Texte ohne „Dein“, und
// Teilen und Poster entfallen (es ist nicht der eigene).
function RecapView({ recap, onClose, owner = null }) {
  const guest = Boolean(owner);
  const whose = guest ? `${genitive(owner)} Jahr` : 'Dein Jahr';
  const [index, setIndex] = useState(0);
  const [manual] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [paused, setPaused] = useState(manual);
  const [holding, setHolding] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const [sharing, setSharing] = useState(null);
  const stage = useRef(null);
  const stopped = paused || holding || hidden || !!sharing;
  const clock = useRef({ index: 0, left: CARD_MS });
  useEffect(() => {
    const change = () => {
      setHidden(document.hidden);
      if (document.hidden) {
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
      <div className="recap-intro">
        <p className="recap-small">{period}</p>
        <h2>{whose}<br />in Musik.</h2>
      </div>
    ),
  }];
  if (minutes > 0) cards.push({
    key: 'minutes',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">{recap.estimated ? 'Geschätzte Hörzeit' : guest ? 'Hörzeit' : 'Deine Hörzeit'}</p>
        <div className="recap-dial">
          {best && <ListeningRing daily={recap.daily} />}
          <Minutes value={minutes} stopped={stopped} reduced={manual} />
          <p className="recap-name">{minutes === 1 ? 'Minute' : 'Minuten'}</p>
        </div>
        {best ? (
          <div className="recap-peak">
            <p className="recap-line">{activeDays > 1 ? (guest ? 'Rekordtag' : 'Dein Rekordtag') : guest ? 'Hörtag' : 'Dein Hörtag'} · {dayLabel(best.date, date)}</p>
            <p className="recap-small">{best.seconds < 30 ? 'Unter einer Minute' : span(best.seconds)} gehört</p>
            <p className="recap-legend">Ein Strich pro Tag auf Jellyfin. Je länger, desto mehr Musik.</p>
          </div>
        ) : recap.songs > 1 && <p className="recap-small">{number.format(recap.songs)} verschiedene Titel</p>}
      </div>
    ),
  });
  if (tracks.length) cards.push({ key: 'track', node: <Ranking entries={tracks} kind="track" guest={guest} /> });
  if (streak) cards.push({
    key: 'streak',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">{guest ? 'Längste Hörserie' : 'Deine längste Hörserie'}</p>
        <h2 className="recap-giant">{streak.length}</h2>
        <div className="recap-chain" aria-hidden="true">
          {Array.from({ length: Math.min(streak.length, 31) }, (_, i) => <i key={i} />)}
        </div>
        <p className="recap-name">Tage in Folge</p>
        <p className="recap-small">{dayLabel(streak.start, date)} – {dayLabel(streak.end, date)}</p>
      </div>
    ),
  });
  if (artists.length) cards.push({ key: 'artist', node: <Ranking entries={artists} kind="artist" guest={guest} /> });
  if (weekday) cards.push({
    key: 'rhythm',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">{guest ? 'Stärkster Wochentag' : 'Dein stärkster Wochentag'}</p>
        <h2 className="recap-name">{weekday.label}</h2>
        <div className="recap-week" role="img" aria-label={WEEKDAYS.map((day, i) => day + ' ' + span(recap.weekdays[i])).join(', ')}>
          {WEEKDAYS.map((day, i) => (
            <span key={day} className={i === weekday.index ? 'peak' : ''}>
              <i style={{ height: `${85 * recap.weekdays[i] / weekday.seconds}%` }} />{day}
            </span>
          ))}
        </div>
        <p className="recap-line">{weekday.label}s {guest ? `hat ${owner}` : 'hast du'} insgesamt {span(weekday.seconds)} Musik gehört.</p>
        {month && <p className="recap-small">Am meisten lief im {month.label}.</p>}
      </div>
    ),
  });
  if (album) cards.push({
    key: 'album',
    node: (
      <div className="recap-center">
        <p className="recap-kicker">{guest ? 'Top-Album' : 'Dein Top-Album'}</p>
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
        <h2 className="recap-name">{whose} in Musik</h2>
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
              <h3>Top-Titel</h3>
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
              <h3>Verschiedene Titel</h3>
              <p className="recap-summary-big">{number.format(recap.songs)}</p>
            </div>
          )}
        </div>
        {!guest && <YearPoster recap={recap} />}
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
      if (sharing || document.querySelector('.recap-poster[open]') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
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

  // Teilen: diese Karte als Bild, oder (im Chat) der ganze Rückblick zum Abspielen beim Freund (recap)
  const share = () => setSharing({
    canvas: drawYearSlide(card.key, recap, stage.current.querySelector('.recap-pic img')),
    name: `MX Audio Jahr ${period} ${card.key}.png`,
    recap,
  });
  const gestures = useStorySwipe({
    share,
    index, last, reduced: manual, hold: setHolding, step, back: () => step(-1), close: onClose,
  });

  return (
    <Dialog className="recap" label={whose} onClose={onClose} focusSelf>
      {sharing && <CardShare card={sharing} onClose={() => setSharing(null)} />}
      <div ref={stage} className="recap-stage" data-slide={card.key} data-paused={stopped}>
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
          {!guest && <button className="icon-btn" onClick={share} aria-label="Teilen"><Icon name="send" size={19} /></button>}
          <button className="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="close" size={22} /></button>
        </div>
        <div className="recap-tap" {...gestures}>
          <YearLandscape intro={card.key === 'intro'} stopped={stopped} reduced={manual} />
          <YearCard key={card.key} stopped={stopped}>{card.node}</YearCard>
        </div>
        <div className="recap-nav">
          <span aria-live="polite">{index + 1} / {cards.length}</span>
          {index === last && <button className="recap-replay" onClick={() => { setPaused(manual); setIndex(0); }}>Nochmal</button>}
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
          <small>{new Date().getFullYear()} · Rückblick starten</small>
        </span>
        <Icon name="play" size={24} />
      </button>
      {shown && <RecapView recap={shown} onClose={() => setShown(null)} />}
    </>
  );
}

// Ein im Chat geschickter Rückblick eines Freundes (Chat.jsx lädt das hier erst beim Öffnen)
export default function SharedRecap({ recap, owner, onClose }) {
  return <RecapView recap={recap} owner={owner} onClose={onClose} />;
}
