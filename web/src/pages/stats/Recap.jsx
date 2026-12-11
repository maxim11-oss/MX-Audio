import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api.js';
import { Cover } from '../../Cover.jsx';
import Dialog from '../../Dialog.jsx';
import { Icon } from '../../icons.jsx';
import { playsText, span } from '../../format.js';
import Art from '../../Art.jsx';
import { useTint } from '../../tint.js';
import { recordError } from '../../errorLog.js';
import { number, RECAP_RANGE, NONE } from './common.js';
import { useLibraryImages } from './useLibraryImages.js';
import { afterStats } from './remembered.js';
import { recapImage, buildRecap } from './statsMath.js';

function RecapPic({ kind, entry }) {
  if (kind === 'artist') return entry.id ? <Cover id={recapImage(kind, entry)} size={480} className="round" /> : <Art src={entry.image} round />;
  if (kind === 'album') return entry.id ? <Cover id={recapImage(kind, entry)} size={480} /> : <Art src={entry.image} />;
  return entry.item?.AlbumId ? <Cover id={recapImage(kind, entry)} size={480} /> : <Art src={entry.image} />;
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
export function RecapEntry({ lastfm }) {
  const [data, setData] = useState(null);
  const [fm, setFm] = useState(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let alive = true;
    // Der Jahresrückblick (365 Tage, die schwerste Abfrage) wartet auf die Zahlen der Woche, die der erste Bildschirm braucht
    afterStats(400)
      .then(() => alive && api(`/music/stats?range=${RECAP_RANGE}`))
      .then((answer) => answer && alive && setData(answer))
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
  // Stabile Liste: Ein neues Feld je Zeichnen ließ useLibraryImages bei jedem Durchgang neu suchen
  const topArtist = useMemo(() => (recap ? recap.artists.slice(0, 1) : NONE), [recap]);
  const top = useLibraryImages('artists', topArtist);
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
