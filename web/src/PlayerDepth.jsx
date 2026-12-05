import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cover, jf } from './api.js';
import { Cover } from './Cover.jsx';
import { Icon } from './icons.jsx';
import { useActiveLine, useLyricsData } from './lyricsData.js';
import { usePlayer, usePlayerActions } from './player.jsx';
import { useArtist } from './useArtist.js';
import { calm } from './util.js';

// Unter den Bedienelementen des großen Players am Handy, wie bei Spotify: Karten zu Songtext, Künstler, Credits
// und Warteschlange. Styles: player-depth.css


// Eintrag des Titels aus Jellyfin samt Mitwirkenden (Komponist, Produzent)
function useTrackItem(track) {
  const [item, setItem] = useState(null);
  const id = track.spotify || track.local ? null : track.id;
  useEffect(() => {
    let alive = true;
    setItem(null);
    if (!id) return undefined;
    jf(`Items/${id}`, { fields: 'People' })
      .then((data) => alive && setItem(data))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id]);
  return item;
}

// Eine Zeile der Karte, gemerkt: Beim Weiterrücken entstehen nur die beiden neu, die sich ändern
const CardLine = memo(function CardLine({ line, past, current, seek }) {
  return (
    <button className={past ? 'past' : undefined} aria-current={current ? 'true' : undefined} onClick={() => seek(line.at)}>
      {line.text}
    </button>
  );
});

// Mitlaufender Songtext in der Karte, mit derselben Bewegung wie oben im Player: Die Zeilen gleiten nach oben, die
// laufende wird groß und hell. Geschoben wird mit transform (nicht gescrollt), damit das Wischen über der Karte den
// Player scrollt und nicht den Text.
function LyricsFlow({ lines, active, seek }) {
  const list = useRef(null);
  const placed = useRef(false);
  // Leere Zeilen (Zwischenspiel) stehen in der Karte nicht; dann bleibt die Stelle an der letzten Zeile mit Text
  const shown = lines.map((line, i) => ({ line, i })).filter(({ line }) => line.text?.trim());
  let at = -1;
  for (let n = 0; n < shown.length && shown[n].i <= active; n++) at = n;
  const singing = shown[at]?.i === active;
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return undefined;
    const place = () => {
      // Die vorige Zeile bleibt oben gerade noch im Auslauf zu sehen
      const line = node.children[Math.max(at, 0)];
      const before = at > 0 ? Math.min(node.children[at - 1].offsetHeight, 30) : 0;
      node.style.transform = `translate3d(0, ${-Math.max(0, (line?.offsetTop || 0) - before)}px, 0)`;
    };
    // Beim ersten Mal ohne Bewegung an die Stelle, danach gleitend (Klasse flowing, player-depth.css)
    place();
    if (!placed.current) {
      placed.current = true;
      node.getBoundingClientRect();
      node.classList.add('flowing');
    }
    const watch = new ResizeObserver(place);
    watch.observe(node.parentElement);
    return () => watch.disconnect();
  }, [at]);
  return (
    <div className="np-card-flow">
      <div className="np-card-lines" ref={list}>
        {shown.map(({ line, i }, n) => (
          <CardLine key={i} line={line} past={n < at || (n === at && !singing)} current={n === at && singing} seek={seek} />
        ))}
      </div>
    </div>
  );
}

// Der Songtext als Karte unter den Knöpfen; ohne Zeitangaben stehen die ersten Zeilen still da
function LyricsCard({ track, onMore }) {
  const state = useLyricsData(track);
  const active = useActiveLine(state);
  const { seek } = usePlayerActions();
  if (state.status !== 'ready') return null;
  const still = state.lines.filter((line) => line.text?.trim()).slice(0, 6);
  if (!still.length) return null;
  return (
    <section className="np-card np-card-lyrics" aria-label="Songtext">
      <h2>Songtext</h2>
      {state.synced ? (
        <LyricsFlow lines={state.lines} active={active} seek={seek} />
      ) : (
        <div className="np-card-lines">
          {still.map((line, i) => (
            <p key={i}>{line.text}</p>
          ))}
        </div>
      )}
      <button className="np-card-more" onClick={onMore}>
        Mehr anzeigen
      </button>
    </section>
  );
}

function ArtistCard({ track, go }) {
  const artist = useArtist(track.spotify ? null : track.artistId);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  // Das Bild erscheint erst, wenn es wirklich geladen ist; bis dahin (und wenn es fehlt) steht die Karte ohne Bild
  // mit Überschrift und Namen da. Vorher blieb die Karte manchmal eine leere Fläche.
  const [shot, setShot] = useState(null);
  const artistId = artist?.id;
  const wantsImage = Boolean(artist?.hasImage);
  useEffect(() => {
    setShot(null);
    if (!artistId || !wantsImage) return undefined;
    let alive = true;
    const src = cover(artistId, 640);
    const image = new Image();
    image.onload = () => alive && setShot(src);
    image.src = src;
    return () => {
      alive = false;
    };
  }, [artistId, wantsImage]);
  const text = useRef(null);
  // "Mehr" nur anbieten, wenn der Text mehr als die drei Zeilen füllt
  useLayoutEffect(() => {
    const node = text.current;
    if (node && !open) setLong(node.scrollHeight > node.clientHeight + 1);
  }, [artist, open]);
  if (!artist) return null;
  const target = { type: 'artist', id: artist.id, name: artist.name };
  return (
    <section className="np-card np-card-artist" aria-label="Über den Künstler">
      <div className={shot ? 'np-artist-head' : 'np-artist-head plain'} style={shot ? { backgroundImage: `url("${shot}")` } : undefined}>
        <h2>Über den Künstler</h2>
        <button className="np-artist-name" onClick={() => go(target)}>
          {artist.name}
        </button>
      </div>
      {artist.about && (
        <div className="np-artist-body">
          <p ref={text} className={open ? 'open' : undefined}>
            {artist.about}
          </p>
          {(long || open) && (
            <button className="np-card-more" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
              {open ? 'Weniger' : 'Mehr'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const ROLES = [
  ['Composer', 'Komponist'],
  ['Lyricist', 'Texter'],
  ['Writer', 'Autor'],
  ['Producer', 'Produzent'],
  ['Arranger', 'Arrangeur'],
  ['Mixer', 'Mix'],
  ['Engineer', 'Technik'],
];

function CreditsCard({ track, source }) {
  const item = useTrackItem(track);
  const rows = [];
  const artists = track.artist.split(', ').filter(Boolean);
  if (artists.length) rows.push([artists.length > 1 ? 'Interpreten' : 'Interpret', artists.join(', ')]);
  for (const [type, label] of ROLES) {
    const names = [...new Set((item?.People || []).filter((person) => person.Type === type).map((person) => person.Name))];
    if (names.length) rows.push([label, names.join(', ')]);
  }
  if (source) rows.push(['Datei', source]);
  if (!rows.length) return null;
  return (
    <section className="np-card np-card-credits" aria-label="Credits">
      <h2>Credits</h2>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function NextCard({ onQueue }) {
  const p = usePlayer();
  const next = p.queue.slice(p.index + 1, p.index + 4);
  if (!next.length) return null;
  return (
    <section className="np-card np-card-next" aria-label="Als Nächstes">
      <h2>Als Nächstes</h2>
      <ol>
        {next.map((t, i) => (
          <li key={`${t.id}-${i}`}>
            <button className="np-next-row" onClick={() => p.jumpTo(p.index + 1 + i)}>
              <Cover id={t.imageId} size={80} />
              <span>
                <strong>{t.name}</strong>
                <small>{t.artist}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <button className="np-card-more" onClick={onQueue}>
        Warteschlange öffnen
      </button>
    </section>
  );
}

export default function PlayerDepth({ track, source, show, go }) {
  return (
    <div className="np-depth">
      <LyricsCard track={track} key={`l-${track.id}`} onMore={() => show('lyrics')} />
      <ArtistCard track={track} key={`a-${track.id}`} go={go} />
      <CreditsCard track={track} key={`c-${track.id}`} source={source} />
      <NextCard onQueue={() => show('queue')} />
    </div>
  );
}

// Schmale Kopfzeile, die erscheint, sobald die Bedienelemente aus dem Bild gescrollt sind: Titel, Künstler,
// Abspielen/Pause. Antippen scrollt zurück nach oben.
export function PlayerMiniBar({ track, past, scroller }) {
  const p = usePlayer();
  return (
    <div className={past ? 'np-mini shown' : 'np-mini'} aria-hidden={!past} inert={!past}>
      <button
        className="np-mini-text"
        onClick={() => scroller.current?.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' })}
        aria-label="Nach oben zu den Bedienelementen"
      >
        <strong>{track.name}</strong>
        <small>{track.artist}</small>
      </button>
      <button className="icon-btn np-mini-play" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Abspielen'}>
        <Icon name={p.playing ? 'pause' : 'play'} size={22} />
      </button>
    </div>
  );
}
