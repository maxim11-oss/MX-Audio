import { storyExtras } from '../../wrapped/special.js';
import CardShare from '../../wrapped/CardShare.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlayer } from '../../wrapped/usePlayer.js';
import { entryStyle, still } from '../../wrapped/scenes.js';
import { yearInfo, yearScenes } from '../../wrapped/year.js';
import { loadStoryArt } from '../../wrapped/images.js';
import { YearPoster } from './YearPoster.jsx';
import { Cover } from '../../Cover.jsx';
import Dialog from '../../Dialog.jsx';
import { Icon } from '../../icons.jsx';
import { playsText } from '../../format.js';
import { api } from '../../api.js';
import { loadStats } from './retry.js';
import { calm as prefersCalm } from '../../util.js';
import Art from '../../Art.jsx';
import { NONE } from './common.js';
import { useLibraryImages } from './useLibraryImages.js';
import { recapImage, buildRecap } from './statsMath.js';
// Auch direkt aus dem Chat, bevor die Statistik einmal geöffnet wurde.
import '../../wrapped/archivo.css';
import '../../stat-story.css';
import '../../stats-recap.css';

// ── „Dein Jahr“: dieselbe Bühne wie Woche und Monat (wrapped/usePlayer.js), Ablauf in wrapped/scenes.js ──

// Was die Szene zeigt, noch einmal als Text: für Vorleseprogramme und wer die Leinwand nicht sehen kann
function Words({ scene, info }) {
  if (scene.id === 'intro') return <h2>{scene.text(info)}</h2>;
  if (scene.id === 'minutes') {
    return (
      <div className="recap-dial">
        <p>{info.minutesLead}</p>
        <h2>{info.minutesText}</h2>
        <p className="recap-name">{info.unit}</p>
        {info.minutes >= 60 && <p>{info.timeText}</p>}
        {info.songsText && <p>{info.songsText}</p>}
      </div>
    );
  }
  const entries = { track: info.tracks, artist: info.artists }[scene.id];
  if (!entries) return <p>{scene.text(info)}</p>;
  return (
    <div className="recap-ranking">
      <p>{scene.id === 'track' ? info.songLead : info.artistLead}</p>
      {!entries[0].image && <span className="cover-empty">Kein Bild</span>}
      <h2>{entries[0].name}</h2>
      <p>{[entries[0].sub || entries[0].time, entries[0].plays > 0 && playsText(entries[0].plays)].filter(Boolean).join(' · ')}</p>
      {entries.length > 1 && <ol start={2}>{entries.slice(1).map((entry, i) => (
        <li key={i}>{[entry.name, entry.sub, entry.time, entry.plays && playsText(entry.plays)].filter(Boolean).join(', ')}</li>
      ))}</ol>}
    </div>
  );
}

// Bilder und Schrift zum Rückblick. Kommen später noch Bilder dazu (useLibraryImages), werden sie im Lauf ausgetauscht
function useArt(info) {
  const [art, setArt] = useState(null);
  const key = [...info.tracks, ...info.artists, info.album].map((entry) => entry?.image || '').join(' ');
  const latest = useRef(info);
  latest.current = info;
  useEffect(() => {
    let alive = true;
    loadStoryArt(latest.current)
      .then((found) => alive && setArt(found))
      .catch((err) => console.warn('Jahresrückblick:', err));
    return () => {
      alive = false;
    };
  }, [key]);
  return art;
}

// owner: Name des Freundes, wenn es sein im Chat geschickter Rückblick ist (Gast). Dann stehen die Texte ohne „Dein“, und
// Teilen und Poster entfallen (es ist nicht der eigene).
function RecapView({ recap, onClose, owner = null }) {
  const guest = Boolean(owner);
  const [calm] = useState(prefersCalm);
  const [paused, setPaused] = useState(calm);
  const [sharing, setSharing] = useState(null);
  const withArtist = useLibraryImages('artists', recap.artists);
  const withAlbum = useLibraryImages('albums', recap.albums);
  const withTrack = useLibraryImages('tracks', recap.tracks);
  const filled = JSON.stringify([recap.artists.map(withArtist), recap.albums.map(withAlbum), recap.tracks.map(withTrack)]);
  const { info, scenes } = useMemo(() => {
    const [artists, albums, tracks] = JSON.parse(filled);
    const found = yearInfo({ ...recap, artists, albums, tracks }, owner);
    return { info: found, scenes: yearScenes(found) };
  }, [recap, owner, filled]);
  const art = useArt(info);
  const { index, last, scene, go, gestures, format, refs } = usePlayer({
    scenes, info, art, calm, onClose,
    stopped: paused || !!sharing || !art,
    onPause: () => setPaused((p) => !p),
    share: () => share(),
    takesKey: () => !sharing && !document.querySelector('.recap-poster[open]'),
  });
  const poster = useMemo(() => (art ? (orientation) => still(document.createElement('canvas'), scenes.at(-1), info, art, orientation) : null), [scenes, info, art]);
  // Teilen: diese Karte als Bild, oder (im Chat) der ganze Rückblick zum Abspielen beim Freund (recap)
  const share = guest || !art ? () => {} : () => setSharing({
    make: (orientation) => still(document.createElement('canvas'), scene, info, art, orientation),
    name: `MX Audio Jahr ${info.fileTitle} ${scene.name}.png`,
    recap,
    poster,
  });

  return (
    <Dialog className="stat-story recap" label={info.whose} onClose={onClose} focusSelf>
      {sharing && <CardShare card={sharing} format={format} onClose={() => setSharing(null)} />}
      <div ref={refs.stage} className="story-stage recap-stage" data-slide={scene.id}>
        <div className="recap-content" aria-live="polite"><Words scene={scene} info={info} /></div>
        <canvas ref={refs.canvas} className="recap-tap" aria-hidden="true" {...gestures} />
        <canvas ref={refs.ghost} className="story-ghost" aria-hidden="true" />
        <div className="story-top" ref={refs.top}>
          <ol className="story-progress recap-progress" aria-hidden="true">
            {scenes.map((entry, i) => <li key={entry.id} className={i < index ? 'done' : i === index ? 'now' : undefined}>{i === index && <i key={entry.id} ref={refs.bar} />}</li>)}
          </ol>
          <div className="story-row recap-controls">
            <span className="story-gap" />
            {index !== last && (
              <button className="story-icon" onClick={() => setPaused(!paused)} aria-label={paused ? 'Fortsetzen' : 'Pausieren'} title={paused ? 'Fortsetzen' : 'Pausieren'}>
                <Icon name={paused ? 'play' : 'pause'} size={20} />
              </button>
            )}
            {!guest && <button className="story-icon" onClick={share} aria-label="Teilen" title="Teilen"><Icon name="send" size={21} /></button>}
            <button className="story-icon" onClick={onClose} aria-label="Schließen" title="Schließen"><Icon name="close" size={24} /></button>
          </div>
        </div>
        {index === last && (
          <div className="story-foot" ref={refs.foot}>
            {!guest && <YearPoster key={format} make={poster} format={format} />}
            <button className="story-plain recap-replay" onClick={() => { setPaused(calm); go(0); }}>Nochmal</button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

// Letzter Tag des Vorjahres, 12 Uhr (recapDays zählt Kalendertage)
const lastYearEnd = () => new Date(new Date().getFullYear() - 1, 11, 31, 12);

// Die Jahresansicht hat bereits beide Datenquellen geladen. last: das abgeschlossene Vorjahr statt des laufenden Jahres
export function RecapEntry({ data, fm, last = false }) {
  const [shown, setShown] = useState(null);
  const range = last ? 'lastYear' : 'year';
  useEffect(() => { void storyExtras(range); }, [range]);
  const start = async () => {
    const { territory, server, summit, producer, obsession } = await storyExtras(range);
    setShown({ ...recap, territory, server, summit, producer, obsession });
  };
  const recap = useMemo(() => (data && (data.plays > 0 || fm?.artists?.length > 0) ? buildRecap(data, fm, last ? lastYearEnd() : undefined) : null), [data, fm, last]);
  // Stabile Liste: Ein neues Feld je Zeichnen ließ useLibraryImages bei jedem Durchgang neu suchen
  const topArtist = useMemo(() => (recap ? recap.artists.slice(0, 1) : NONE), [recap]);
  const top = useLibraryImages('artists', topArtist);
  const face = topArtist[0] && top(topArtist[0]);
  if (!recap) return null;
  return (
    <>
      <button className="recap-entry recap-year" style={entryStyle('year')} onClick={start}>
        {face && (
          <span className="recap-entry-pic">
            {face.id ? <Cover id={recapImage('artist', face)} size={160} className="round" /> : <Art src={face.image} round />}
          </span>
        )}
        <span className="recap-entry-text">
          <strong>{last ? `Dein Jahr ${lastYearEnd().getFullYear()}` : 'Dein Jahr in Musik'}</strong>
          <small>{last ? 'Das ganze Vorjahr · Rückblick starten' : `${new Date().getFullYear()} · Rückblick starten`}</small>
        </span>
        <Icon name="play" size={24} />
      </button>
      {shown && <RecapView recap={shown} onClose={() => setShown(null)} />}
    </>
  );
}

// Das Vorjahr lädt seine Zahlen selbst: Die Jahresansicht zeigt das laufende Jahr, und das ist im Januar noch fast leer.
// fmOn: Last.fm zählt mit (derselbe Schalter wie im Kopf der Statistik)
export function LastYearEntry({ fmOn }) {
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.all([
      loadStats(() => api('/music/stats?range=lastYear'), () => alive),
      fmOn ? api('/lastfm/overview?days=year&before=1').catch(() => null) : null,
    ])
      // Ältere Vergleichsdienste antworten bei einem unbekannten Zeitraum mit 30 Tagen: dann kein Knopf
      .then(([data, fm]) => alive && String(data?.range) === 'lastYear' && setLoaded({ data, fm: fm && !fm.error ? fm : null }))
      .catch((err) => console.warn('Vorjahr:', err));
    return () => {
      alive = false;
    };
  }, [fmOn]);
  return loaded ? <RecapEntry data={loaded.data} fm={loaded.fm} last /> : null;
}

// Ein im Chat geschickter Rückblick eines Freundes (Chat.jsx lädt das hier erst beim Öffnen)
export default function SharedRecap({ recap, owner, onClose }) {
  return <RecapView recap={recap} owner={owner} onClose={onClose} />;
}
